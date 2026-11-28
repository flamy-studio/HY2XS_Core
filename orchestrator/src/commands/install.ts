import type { InstallContext, InstallOptions } from "../types/context";
import { fileExists, readText, writeTextAtomic } from "../lib/fs";
import { runMutatingVisible } from "../lib/process";
import { resetFailedUnit } from "../lib/systemd";
import { info, setOperationContext, step, stepDone } from "../lib/log";
import { readPackageValue } from "../lib/packageMeta";
import { REPAIR_HINT, buildInstallStateRecord } from "../lib/installState";
import { persistInstallState } from "../lib/installStateWriter";
import {
  persistFailureState,
  runRollbackStages,
  type RollbackStage,
} from "../lib/rollback";
import { parseRuntimeEnv, renderRuntimeEnv } from "../config/env";
import {
  ORCHESTRATOR_INSTALL_DIR,
  ORCHESTRATOR_INSTALL_PATH,
  ORCHESTRATOR_SYMLINK_PATH,
  RUNTIME_PACKAGE_DIR,
} from "../config/profile";
import { preflight } from "../steps/preflight";
import { bootstrapRuntime } from "../steps/bootstrap";
import { installDeps } from "../steps/deps";
import { prepareFilesystem } from "../steps/filesystem";
import { deployUi } from "../steps/ui";
import { installHysteria } from "../steps/hysteria";
import { generateConfig } from "../steps/config";
import { deploySystemd } from "../steps/systemd";
import {
  FirewallGuardFiredError,
  applyFirewall,
  cleanupFirewallRollback,
  disarmFirewallRollback,
  operationKeyFor,
  rollbackFirewallNow,
} from "../steps/firewall";
import { ensureBootstrapAdminSecret, writePostInstallEnv } from "../steps/env";
import { smoke } from "../steps/smoke";
import { diagnosticsCollect } from "./diagnostics";

type InstallPhase =
  | "installing"
  | "preflight_ok"
  | "bootstrap_installed"
  | "deps_ok"
  | "filesystem_ready"
  | "runtime_env_written"
  | "ui_deployed"
  | "hysteria_installed"
  | "config_generated"
  | "units_deployed"
  | "firewall_applied"
  | "postinstall_env_written"
  | "bootstrap_secret_written"
  | "services_started"
  | "smoke_running"
  | "smoke_ok"
  | "smoke_failed"
  // Автоматический откат firewall сработал раньше, чем операция успела снять
  // guard. Отдельная фаза, потому что оператору важно другое действие: сервер
  // работает на ПРЕЖНЕМ firewall, и повторять установку нужно, разобравшись,
  // почему проход не уложился в окно guard'а.
  | "firewall_guard_fired"
  | "failed"
  | "installed";

/**
 * Что текущая операция МОГЛА изменить на сервере.
 *
 * Формулировка важна. Флаг «шаг успешно завершился» отвечает не на тот вопрос:
 * `apt-get install` умеет распаковать половину пакетов и упасть, и хост уже
 * изменён, хотя шаг не закончился. Поэтому каждый флаг взводится ПЕРЕД
 * мутирующим вызовом, а не после него, и читается как «сюда мы уже могли
 * влезть».
 *
 * Rollback обязан опираться на это, а не на текст ошибки: остановить чужой
 * работающий сервис только потому, что в сообщении встретилось слово
 * "firewall", — недопустимо.
 */
type OperationOwnership = {
  /**
   * К /var/lib/hy2xs уже могли прикоснуться: сам по себе созданный
   * install-state.json делает хост изменённым.
   *
   * Флаг называется touched, а не written, по той же причине, что и остальные.
   * Запись маркера — это три операции (`mkdir`, `write`, `chown`), и отказ
   * последней оставляет файл на диске. Пока флаг взводился ПОСЛЕ успешной
   * записи, такой отказ давал классификацию `fatal_pre_apply` — «на сервере
   * ничего не изменено», — хотя /var/lib/hy2xs/install-state.json уже
   * существовал и следующая чистая установка опознавала его как чужую.
   */
  stateTouched: boolean;
  /**
   * Раскладка самого оркестратора и runtime-пакета (/usr/local/lib/hy2xs,
   * symlink в /usr/local/bin). Раньше эти пути создавал install.sh, и они
   * оставались вне учёта владения целиком.
   */
  bootstrapTouched: boolean;
  depsTouched: boolean;
  filesystemTouched: boolean;
  uiTouched: boolean;
  hysteriaTouched: boolean;
  configTouched: boolean;
  unitsTouched: boolean;
  firewallTouched: boolean;
  postInstallTouched: boolean;
  bootstrapSecretTouched: boolean;
  servicesStarted: boolean;
};

type FailureKind =
  | "fatal_pre_apply"
  | "fatal_post_apply"
  | "firewall_connectivity_failure"
  | "firewall_guard_fired"
  | "service_start_failure"
  | "smoke_readiness_timeout"
  | "postinstall_validation_failure";

function newOwnership(): OperationOwnership {
  return {
    stateTouched: false,
    bootstrapTouched: false,
    depsTouched: false,
    filesystemTouched: false,
    uiTouched: false,
    hysteriaTouched: false,
    configTouched: false,
    unitsTouched: false,
    firewallTouched: false,
    postInstallTouched: false,
    bootstrapSecretTouched: false,
    servicesStarted: false,
  };
}

function installOwnedPaths(context: InstallContext): string[] {
  return [
    context.options.runtimeConfigPath,
    "/etc/hysteria/config.yaml",
    "/etc/hysteria/post-install.env",
    context.config.bootstrapAdminSecretPath,
    "/etc/systemd/system/hy2xs-admin.service",
    "/etc/systemd/system/hysteria-server.service",
    "/etc/nftables.conf",
    "/etc/nftables.d/hy2xs.nft",
    context.config.installDir,
    // Bootstrap-пути принадлежат установке так же, как всё остальное. Пока их
    // раскладывал install.sh, они не попадали ни в owned_paths, ни в rollback,
    // и purge приходилось держать шире, чем маркер установки.
    ORCHESTRATOR_INSTALL_DIR,
    ORCHESTRATOR_INSTALL_PATH,
    ORCHESTRATOR_SYMLINK_PATH,
    RUNTIME_PACKAGE_DIR,
  ];
}

async function writeInstallState(
  context: InstallContext,
  phase: InstallPhase,
  lastError: string,
): Promise<void> {
  const record = buildInstallStateRecord({
    productVersion: context.packageVersion,
    buildId: context.packageBuildId,
    // Тот же ключ, что и у каталога отката /run/hy2xs/rollback/<op-id> и у
    // юнита guard'а. Раньше здесь стоял сырой ISO-timestamp с двоеточиями,
    // поэтому путь, который runbook предлагает открыть по op_id из маркера,
    // на сервере не существовал.
    opId: operationKeyFor(context.installDate),
    startedAt: context.installDate,
    phase,
    installed: phase === "installed",
    ownedPaths: installOwnedPaths(context),
    lastError,
    repairHint: phase === "installed" ? undefined : REPAIR_HINT,
  });

  await persistInstallState(record);
}

async function advanceInstallState(
  context: InstallContext,
  ownership: OperationOwnership,
  phase: InstallPhase,
  lastError = "",
): Promise<void> {
  // Флаг взводится ПЕРЕД записью, а не после неё: см. комментарий к
  // stateTouched. Частично выполненная запись маркера — это уже изменение
  // хоста, и классификация обязана исходить из «сюда мы могли влезть».
  ownership.stateTouched = true;
  await writeInstallState(context, phase, lastError);
}

/**
 * Классификация опирается на то, к чему операция уже могла прикоснуться.
 * `fatal_pre_apply` по определению означает «на сервере ничего не изменено»,
 * поэтому в него нельзя попасть после ЛЮБОГО взведённого флага — включая
 * `stateTouched`: записанный /var/lib/hy2xs/install-state.json это уже
 * изменение хоста, которое переживёт неудачную установку.
 *
 * Порядок веток — от самой поздней стадии к самой ранней: она точнее
 * описывает, что именно чинить.
 *
 * Единственное исключение из «классификация по владению» — сработавший
 * автоматический откат firewall, и оно опирается на ТИП ошибки, а не на её
 * текст. Разница принципиальная: разбор сообщения регулярным выражением уже
 * убирали и из install, и из reconfigure, потому что слово «firewall» в
 * сообщении о недоступном DNS уводило классификацию не туда. Тип же
 * производится ровно одним местом — проверкой маркера `auto-rollback-fired`.
 *
 * По владению этот отказ неотличим от обычного: флаги те же, фаза `smoke_ok`.
 * Но чинить нужно другое — сервер уже работает на прежнем firewall, — поэтому
 * и называться он обязан иначе.
 */
export function classifyFailure(
  ownership: OperationOwnership,
  phase: InstallPhase,
  error?: unknown,
): FailureKind {
  if (error instanceof FirewallGuardFiredError) {
    return "firewall_guard_fired";
  }
  if (ownership.servicesStarted) {
    return phase === "smoke_running" || phase === "smoke_failed"
      ? "smoke_readiness_timeout"
      : "service_start_failure";
  }
  if (ownership.postInstallTouched || ownership.bootstrapSecretTouched) {
    return "postinstall_validation_failure";
  }
  if (ownership.firewallTouched) {
    return "firewall_connectivity_failure";
  }
  if (
    ownership.unitsTouched ||
    ownership.configTouched ||
    ownership.hysteriaTouched ||
    ownership.uiTouched ||
    ownership.filesystemTouched ||
    ownership.depsTouched ||
    ownership.bootstrapTouched ||
    ownership.stateTouched
  ) {
    return "fatal_post_apply";
  }
  return "fatal_pre_apply";
}

/**
 * Инвариант: сервисы останавливаются и выключаются ТОЛЬКО если их развернула
 * текущая операция. Иначе неудачный запуск установщика на чужом сервере
 * положил бы работающий сервис.
 *
 * Второй инвариант — стадии независимы. Снятие firewall и остановка сервисов
 * чинят разные половины неудачной установки, и отказ первой не имеет права
 * отменить вторую: `rollbackFirewallNow` выполняет `systemctl`, `cp` и
 * `rm -rf`, то есть умеет упасть сам, а без остановки сервисов на хосте
 * остаётся включённый в автозапуск hysteria-server от неудавшейся установки.
 */
async function rollbackFailedInstall(
  context: InstallContext,
  ownership: OperationOwnership,
  failureKind: FailureKind,
): Promise<void> {
  if (failureKind === "fatal_pre_apply") {
    info(
      "pre-apply failure: nothing was applied, system rollback is not required",
    );
    return;
  }

  // Bootstrap-пути (/usr/local/lib/hy2xs, symlink, runtime-пакет) намеренно не
  // удаляются: именно ими и работает `repair --allow-partial-state`, ради
  // которого install-state сохраняется с repair_hint. Снести оркестратор при
  // откате означало бы лишить оператора инструмента починки. Полная зачистка —
  // это осознанное отдельное действие, tools/legacy/purge-v0.sh.
  const stages: RollbackStage[] = [];

  if (ownership.firewallTouched) {
    stages.push({
      name: "firewall",
      run: async () => {
        await rollbackFirewallNow(context);
      },
    });
  }

  if (ownership.unitsTouched) {
    // Без `|| true`, и это осознанно.
    //
    // Раньше каждая из этих команд глушила собственный код возврата, поэтому
    // стадия физически не могла сообщить runRollbackStages, что systemctl
    // ничего не сделал. Обещание «отказавшие стадии перечисляются» для них не
    // выполнялось никогда.
    //
    // Непрерывность отката теперь обеспечивает стадийный раннер, а не
    // подавление ошибок в каждой команде: отказ остановки не мешает
    // выполниться disable, отказ disable — выполниться reset-failed.
    stages.push(
      {
        name: "stop services",
        run: async () => {
          await runMutatingVisible`systemctl stop hysteria-server hy2xs-admin`;
        },
      },
      {
        name: "disable services",
        run: async () => {
          await runMutatingVisible`systemctl disable hysteria-server hy2xs-admin`;
        },
      },
      {
        name: "reset failed hysteria-server",
        run: async () => {
          await resetFailedUnit("hysteria-server");
        },
      },
      {
        name: "reset failed hy2xs-admin",
        run: async () => {
          await resetFailedUnit("hy2xs-admin");
        },
      },
    );
  } else {
    info(
      "rollback: systemd units were not deployed by this operation, leaving services untouched",
    );
  }

  await runRollbackStages(stages);
}

export async function install(options: InstallOptions): Promise<void> {
  setOperationContext(`install-${Date.now().toString(36)}`);
  const hasSourceConfig = options.sourceConfigPath
    ? await fileExists(options.sourceConfigPath)
    : false;
  if (options.sourceConfigPath && !hasSourceConfig) {
    throw new Error(`config source not found: ${options.sourceConfigPath}`);
  }
  const sourceConfigPath = hasSourceConfig
    ? options.sourceConfigPath
    : `${options.packageDir}/config/hy2xs.env`;
  const sourceConfigRaw = await readText(sourceConfigPath);
  const config = parseRuntimeEnv(sourceConfigRaw);

  const context: InstallContext = {
    mode: "install",
    options,
    config,
    packageVersion: await readPackageValue(
      options.packageDir,
      "package.version",
      "unknown",
    ),
    packageBuildId: await readPackageValue(
      options.packageDir,
      "package.build_id",
      "unknown",
    ),
    installDate: new Date().toISOString(),
    hysteriaVersion: "unknown",
    hysteriaResolution: await readPackageValue(
      options.packageDir,
      "hysteria.resolution",
      "unknown",
    ),
    hysteriaTargetVersion: await readPackageValue(
      options.packageDir,
      "hysteria.version",
      "",
    ),
    hysteriaArtifactUrl: await readPackageValue(
      options.packageDir,
      "hysteria.url",
      "",
    ),
    hysteriaArtifactSha256: await readPackageValue(
      options.packageDir,
      "hysteria.sha256",
      "",
    ),
  };

  if (
    !context.hysteriaTargetVersion ||
    !context.hysteriaArtifactUrl ||
    !context.hysteriaArtifactSha256
  ) {
    throw new Error(
      "missing Hysteria lock metadata in package: hysteria.version/hysteria.url/hysteria.sha256",
    );
  }

  const ownership = newOwnership();
  let phase: InstallPhase = "installing";

  try {
    // PHASE 1 начинается только после успешного preflight: до него install
    // не пишет ни одного persistent path, включая install-state.
    //
    // Контракт чистого хоста проверяется здесь — последний раз за операцию.
    // Всё, что дальше, уже создаёт наши собственные пути, и повторная проверка
    // опознала бы их как чужую установку.
    step("preflight");
    await preflight(context, {
      requireCapabilities: false,
      checkCleanHost: true,
    });
    stepDone("preflight");

    await advanceInstallState(context, ownership, "preflight_ok");
    phase = "preflight_ok";
    step("orchestrator bootstrap");
    ownership.bootstrapTouched = true;
    context.options.packageDir = await bootstrapRuntime(context);
    stepDone("orchestrator bootstrap");
    await advanceInstallState(context, ownership, "bootstrap_installed");
    phase = "bootstrap_installed";
    step("system dependencies");
    ownership.depsTouched = true;
    await installDeps(context);
    stepDone("system dependencies");
    step("preflight capabilities");
    await preflight(context, {
      requireCapabilities: true,
      checkCleanHost: false,
    });
    stepDone("preflight capabilities");
    await advanceInstallState(context, ownership, "deps_ok");
    phase = "deps_ok";
    step("filesystem");
    ownership.filesystemTouched = true;
    await prepareFilesystem(context);
    stepDone("filesystem");
    await advanceInstallState(context, ownership, "filesystem_ready");
    phase = "filesystem_ready";
    step("write runtime env");
    await runMutatingVisible`mkdir -p /etc/hy2xs`;
    await writeTextAtomic(options.runtimeConfigPath, renderRuntimeEnv(config), {
      mode: 0o600,
      owner: "root",
      group: "root",
    });
    stepDone("write runtime env");
    await advanceInstallState(context, ownership, "runtime_env_written");
    phase = "runtime_env_written";
    step("bundled UI");
    ownership.uiTouched = true;
    await deployUi(context);
    stepDone("bundled UI");
    await advanceInstallState(context, ownership, "ui_deployed");
    phase = "ui_deployed";
    step("Hysteria2 upstream install");
    ownership.hysteriaTouched = true;
    await installHysteria(context);
    stepDone("Hysteria2 upstream install");
    await advanceInstallState(context, ownership, "hysteria_installed");
    phase = "hysteria_installed";
    step("config generation");
    ownership.configTouched = true;
    await generateConfig(context);
    stepDone("config generation");
    await advanceInstallState(context, ownership, "config_generated");
    phase = "config_generated";
    step("systemd units");
    ownership.unitsTouched = true;
    await deploySystemd(context);
    stepDone("systemd units");
    await advanceInstallState(context, ownership, "units_deployed");
    phase = "units_deployed";
    step("firewall");
    ownership.firewallTouched = true;
    await applyFirewall(context);
    stepDone("firewall");
    await advanceInstallState(context, ownership, "firewall_applied");
    phase = "firewall_applied";
    step("post-install env");
    ownership.postInstallTouched = true;
    await writePostInstallEnv(context);
    stepDone("post-install env");
    await advanceInstallState(context, ownership, "postinstall_env_written");
    phase = "postinstall_env_written";
    step("bootstrap admin secret");
    ownership.bootstrapSecretTouched = true;
    await ensureBootstrapAdminSecret(context);
    stepDone("bootstrap admin secret");
    await advanceInstallState(context, ownership, "bootstrap_secret_written");
    phase = "bootstrap_secret_written";
    step("smoke checks");
    ownership.servicesStarted = true;
    await advanceInstallState(context, ownership, "services_started");
    phase = "services_started";
    await advanceInstallState(context, ownership, "smoke_running");
    phase = "smoke_running";
    await smoke(context);
    stepDone("smoke checks");
    await advanceInstallState(context, ownership, "smoke_ok");
    phase = "smoke_ok";

    // Порядок фиксации успеха.
    //
    // Раньше здесь стоял один вызов, который снимал таймер автоотката И удалял
    // резервные копии firewall, — и стоял он ДО долговечной записи
    // `phase: installed`. Отказ этой записи (ENOSPC, EIO, read-only ФС)
    // приводил в обработчик ошибки, обязательный откат запускался и сообщал
    // «no HY2XS rollback markers found»: единственные данные для отката были
    // уничтожены секундой раньше.
    //
    // Теперь между снятием таймера и удалением копий стоит сама фиксация
    // успеха, и до неё откат остаётся выполнимым.
    step("disarm firewall rollback timer");
    await disarmFirewallRollback(context);
    stepDone("disarm firewall rollback timer");
    step("mark install successful");
    await advanceInstallState(context, ownership, "installed");
    stepDone("mark install successful");

    // Установка уже зафиксирована. Неудача уборки — мусор в /run, а не причина
    // объявить успешную установку неуспешной.
    try {
      await cleanupFirewallRollback(context);
    } catch (cleanupError) {
      const cleanupMessage =
        cleanupError instanceof Error
          ? cleanupError.message
          : String(cleanupError);
      info(
        `firewall rollback data cleanup failed after a successful install: ${cleanupMessage}`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failureKind = classifyFailure(ownership, phase, error);

    if (failureKind === "fatal_pre_apply") {
      // Хост не изменён: не пишем install-state и не собираем bundle в
      // /var/log/hy2xs — сбор диагностики сам создал бы каталоги.
      info(`install refused before applying anything: ${failureKind}`);
      throw error;
    }

    // Запись состояния отказа — best effort, откат — обязателен.
    //
    // На заполненном диске или read-only ФС падает и она: `mkdir`, запись файла
    // и `chown` в /var/lib/hy2xs. Пока она стояла обычным await, её собственный
    // отказ уносил управление из обработчика наружу, и до rollbackFailedInstall
    // дело не доходило вовсе — то есть применённый firewall и развёрнутые
    // сервисы оставались на сервере ровно в том сценарии, ради которого откат и
    // существует. Это тот же класс, что и с диагностикой ниже.
    const failurePhase: InstallPhase =
      failureKind === "smoke_readiness_timeout"
        ? "smoke_failed"
        : failureKind === "firewall_guard_fired"
          ? "firewall_guard_fired"
          : "failed";

    await persistFailureState(() =>
      advanceInstallState(
        context,
        ownership,
        failurePhase,
        `${failureKind}: ${message}`,
      ),
    );

    // Диагностика — best effort, откат — обязателен.
    //
    // diagnosticsCollect создаёт каталог, копирует файлы и упаковывает tar:
    // при заполненном диске, битой ФС или недоступном journalctl она падает
    // сама. Пока она стояла перед откатом обычным await, её собственный отказ
    // отменял откат целиком — то есть худший сценарий отказа установки
    // гарантированно лишался единственного механизма восстановления.
    try {
      await diagnosticsCollect(options);
    } catch (diagnosticsError) {
      const diagnosticsMessage =
        diagnosticsError instanceof Error
          ? diagnosticsError.message
          : String(diagnosticsError);
      info(
        `diagnostics collection failed, continuing with rollback: ${diagnosticsMessage}`,
      );
    }

    await rollbackFailedInstall(context, ownership, failureKind);
    throw error;
  }
}
