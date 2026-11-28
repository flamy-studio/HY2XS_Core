import type { ReconfigureContext, ReconfigureOptions } from "../types/context";
import { fileExists, readText, writeTextAtomic } from "../lib/fs";
import { info, setOperationContext, step, stepDone } from "../lib/log";
import {
  INSTALL_STATE_PATH,
  REPAIR_HINT,
  assertCurrentGeneration,
  buildInstallStateRecord,
  type InstallStateRecord
} from "../lib/installState";
import { persistInstallState } from "../lib/installStateWriter";
import { persistFailureState, runRollbackStages, type RollbackStage } from "../lib/rollback";
import { parseRuntimeEnv, renderRuntimeEnv } from "../config/env";
import { preflight } from "../steps/preflight";
import { generateConfig } from "../steps/config";
import { deploySystemd } from "../steps/systemd";
import {
  FirewallGuardFiredError,
  applyFirewall,
  cleanupFirewallRollback,
  disarmFirewallRollback,
  operationKeyFor,
  rollbackFirewallNow
} from "../steps/firewall";
import {
  BACKUP_ROOT,
  backupDir,
  backupFilePath,
  backupManifestPath,
  buildManifest,
  parseManifest,
  renderManifest,
  storedNameFor,
  type BackupManifest
} from "../lib/backupManifest";
import { ensureBootstrapAdminSecret, writePostInstallEnv } from "../steps/env";
import { smoke } from "../steps/smoke";
import { runMutatingVisible } from "../lib/process";
import { readInstalledHysteriaVersion, readPackageValue } from "../lib/packageMeta";
import { diagnosticsCollect } from "./diagnostics";

type ReconfigurePhase =
  | "reconfiguring"
  | "repairing"
  | "config_generated"
  | "units_deployed"
  | "firewall_applied"
  | "runtime_env_written"
  | "smoke_ok"
  | "reconfigure_failed"
  | "firewall_connectivity_failure"
  | "firewall_guard_fired"
  | "smoke_failed"
  | "installed";

/**
 * К чему текущий проход reconfigure/repair уже мог прикоснуться.
 *
 * Та же формулировка и та же причина, что и в install: флаг взводится ПЕРЕД
 * шагом, потому что шаг умеет изменить систему и упасть.
 *
 * Раньше записанная фаза отказа выбиралась регулярным выражением по тексту
 * ошибки (`/firewall|nft|ssh port check failed/i`). Это ровно тот приём,
 * который убрали из install: сообщение о недоступном DNS, в котором случайно
 * встретилось слово nft, объявляло бы отказ проблемой firewall, а падение
 * `nft -c` на этапе smoke — наоборот, отказом smoke. install-state — то, что
 * оператор читает первым; в нём должно стоять, где на самом деле остановились.
 */
type ReconfigureOwnership = {
  configTouched: boolean;
  unitsTouched: boolean;
  firewallTouched: boolean;
  envTouched: boolean;
  servicesRestarted: boolean;
};

function newReconfigureOwnership(): ReconfigureOwnership {
  return {
    configTouched: false,
    unitsTouched: false,
    firewallTouched: false,
    envTouched: false,
    servicesRestarted: false
  };
}

/**
 * Порядок веток — от самой поздней стадии к самой ранней.
 *
 * Сработавший автоматический откат firewall классифицируется по ТИПУ ошибки, а
 * не по её тексту: по владению он неотличим от обычного отказа smoke, но чинить
 * надо другое — сервер уже вернулся на прежний firewall.
 */
export function classifyReconfigureFailure(
  ownership: ReconfigureOwnership,
  error?: unknown
): ReconfigurePhase {
  if (error instanceof FirewallGuardFiredError) {
    return "firewall_guard_fired";
  }
  if (ownership.servicesRestarted) {
    return "smoke_failed";
  }
  if (ownership.firewallTouched) {
    return "firewall_connectivity_failure";
  }
  return "reconfigure_failed";
}

/**
 * Ключ операции. Санитизация живёт в steps/firewall.ts одной функцией: ключ
 * служит именем каталога резервной копии, именем каталога в /run, именем
 * systemd-юнита и полем `op_id` в маркере установки. Пока копий формулы было
 * две, они успели разойтись — install писал в маркер сырой ISO-timestamp.
 */
function operationKey(context: ReconfigureContext): string {
  return operationKeyFor(context.installDate);
}

function ownedPaths(context: ReconfigureContext): string[] {
  return [
    context.options.runtimeConfigPath,
    "/etc/hysteria/config.yaml",
    "/etc/hysteria/post-install.env",
    context.config.bootstrapAdminSecretPath,
    "/etc/systemd/system/hy2xs-admin.service",
    "/etc/systemd/system/hysteria-server.service",
    "/etc/nftables.conf",
    "/etc/nftables.d/hy2xs.nft",
    context.config.installDir
  ];
}

async function markPhase(context: ReconfigureContext, phase: ReconfigurePhase, lastError = ""): Promise<void> {
  const record = buildInstallStateRecord({
    productVersion: context.packageVersion,
    buildId: context.packageBuildId,
    opId: operationKey(context),
    startedAt: context.installDate,
    phase,
    installed: phase === "installed",
    ownedPaths: ownedPaths(context),
    lastError,
    repairHint: phase === "installed" ? undefined : REPAIR_HINT
  });

  // Запись идёт тем же путём, что и в install: у маркера установки ровно один
  // владелец записи, и гарантии у него не зависят от того, какая команда его
  // обновляет. Каталог при этом обеспечивается здесь так же, как при установке:
  // repair обязан работать и на хосте, где /var/lib/hy2xs потеряли вручную.
  await persistInstallState(record);
}

/**
 * Файлы, которые reconfigure/repair обязаны сохранить до первой мутации.
 *
 * Порядок групп задаёт и порядок восстановления: конфиг Hysteria, юниты,
 * env-артефакты, файлы nftables.
 */
const BACKUP_GROUPS = [
  { stage: "restore hysteria config", paths: ["/etc/hysteria/config.yaml"] },
  {
    stage: "restore systemd units",
    paths: ["/etc/systemd/system/hy2xs-admin.service", "/etc/systemd/system/hysteria-server.service"]
  },
  { stage: "restore runtime env", paths: ["/etc/hy2xs/hy2xs.env", "/etc/hysteria/post-install.env"] },
  { stage: "restore nftables files", paths: ["/etc/nftables.conf", "/etc/nftables.d/hy2xs.nft"] }
] as const;

const BACKED_UP_PATHS = BACKUP_GROUPS.flatMap((group) => group.paths);

/**
 * Снимает полную резервную копию текущей операции и ДОКАЗЫВАЕТ, что снял.
 *
 * Копия привязана к op-id: каталог /etc/hy2xs/backups/<op-id>/ и манифест в
 * нём. Раньше копии всех операций лежали одним общим набором `*.bak`, и при
 * неудачном копировании в операции B откат B восстанавливал файлы, сохранённые
 * операцией A, — то есть возвращал сервер в более старое состояние и выглядел
 * при этом успешным.
 *
 * Любая ошибка здесь — отказ ДО первой мутации: у reconfigure ещё ничего не
 * изменено, и остановиться дешевле, чем начать менять систему без копии.
 */
async function backupCurrentState(context: ReconfigureContext): Promise<void> {
  const opId = operationKey(context);
  const dir = backupDir(opId);

  await runMutatingVisible`install -d -m 0700 -o root -g root ${dir}`;
  await runMutatingVisible`install -d -m 0700 -o root -g root ${dir}/files`;

  const files: { path: string; present: boolean }[] = [];

  for (const path of BACKED_UP_PATHS) {
    const present = await fileExists(path);
    files.push({ path, present });
    if (!present) {
      continue;
    }

    const target = backupFilePath(opId, storedNameFor(path));
    await runMutatingVisible`cp -a ${path} ${target}`;
    if (!(await fileExists(target))) {
      throw new Error(
        `резервная копия ${path} не создана: ${target} отсутствует. ` +
          "Reconfigure остановлен до первой мутации: без полной копии откат недостоверен."
      );
    }
  }

  const manifest = buildManifest(opId, context.installDate, files);
  await writeTextAtomic(backupManifestPath(opId), renderManifest(manifest), {
    mode: 0o600,
    owner: "root",
    group: "root"
  });

  info(`backup of the current state is complete: ${dir}`);
}

async function readBackupManifest(opId: string): Promise<BackupManifest> {
  const path = backupManifestPath(opId);
  if (!(await fileExists(path))) {
    throw new Error(`манифест резервной копии не найден: ${path}`);
  }
  return parseManifest(await readText(path), opId);
}

/**
 * Стадии восстановления состояния до текущей операции.
 *
 * Каждая стадия независима и НЕ глушит собственные ошибки. Раньше здесь были
 * `cp ... || true`, `nft -f ... || true`, `daemon-reload || true` и
 * `restart ... || true`, поэтому высокоуровневая стадия «restore
 * configuration» физически не могла попасть в список отказавших: откат всегда
 * отчитывался успешным, что бы ни произошло.
 *
 * Непрерывность обеспечивает стадийный раннер, а не подавление ошибок.
 *
 * Независимость доведена до ОТДЕЛЬНОГО ФАЙЛА. Раньше стадия соответствовала
 * группе, и группа «restore systemd units» восстанавливала два юнита одним
 * телом: отказ `cp` для hy2xs-admin.service отменял восстановление
 * hysteria-server.service. Внешне это выглядело честно — стадия честно попадала
 * в список отказавших, — но принцип «восстановить максимум» на уровне файлов не
 * выполнялся. Группы остались как порядок восстановления и как префикс имени.
 */
function restoreStages(manifest: BackupManifest, opId: string): RollbackStage[] {
  const byPath = new Map(manifest.entries.map((entry) => [entry.path, entry]));
  const stages: RollbackStage[] = [];

  for (const group of BACKUP_GROUPS) {
    for (const path of group.paths) {
      stages.push({
        name: `${group.stage}: ${path}`,
        run: async () => {
          const entry = byPath.get(path);
          if (!entry) {
            throw new Error(`манифест резервной копии не описывает ${path}`);
          }
          if (!entry.present) {
            // Файла не существовало до операции: восстановление — удаление.
            await runMutatingVisible`rm -f ${path}`;
            return;
          }
          await runMutatingVisible`cp -a ${backupFilePath(opId, entry.stored as string)} ${path}`;
        }
      });
    }
  }

  const entrypoint = byPath.get("/etc/nftables.conf");
  stages.push({
    name: "apply restored ruleset",
    run: async () => {
      if (entrypoint?.present) {
        await runMutatingVisible`nft -f /etc/nftables.conf`;
        return;
      }
      await runMutatingVisible`nft flush ruleset`;
    }
  });

  stages.push({
    name: "reload systemd units",
    run: async () => {
      await runMutatingVisible`systemctl daemon-reload`;
    }
  });

  stages.push({
    name: "restart services",
    run: async () => {
      await runMutatingVisible`systemctl restart hysteria-server hy2xs-admin`;
    }
  });

  return stages;
}

async function rollbackCurrentState(context: ReconfigureContext): Promise<string[]> {
  const opId = operationKey(context);
  const manifest = await readBackupManifest(opId);
  return await runRollbackStages(restoreStages(manifest, opId));
}

/**
 * Убирает копии предыдущих операций после долговечной фиксации успеха.
 *
 * Копия текущей операции остаётся: это состояние «до последнего успешного
 * reconfigure», ровно та же семантика, что была у прежнего единственного
 * набора `*.bak`, но теперь без смешения операций. Рост каталога при этом
 * ограничен — лишние каталоги удаляются.
 */
async function pruneOldBackups(context: ReconfigureContext): Promise<void> {
  const opId = operationKey(context);
  await runMutatingVisible`find ${BACKUP_ROOT} -mindepth 1 -maxdepth 1 -type d ! -name ${opId} -exec rm -rf {} +`;
  // Наследие общего каталога: одиночные *.bak и *.existed от прежней схемы.
  await runMutatingVisible`find ${BACKUP_ROOT} -mindepth 1 -maxdepth 1 -type f -name '*.bak' -delete`;
  await runMutatingVisible`find ${BACKUP_ROOT} -mindepth 1 -maxdepth 1 -type f -name '*.existed' -delete`;
}

async function readInstallState(): Promise<InstallStateRecord | null> {
  if (!(await fileExists(INSTALL_STATE_PATH))) {
    return null;
  }
  try {
    return JSON.parse(await readText(INSTALL_STATE_PATH)) as InstallStateRecord;
  } catch {
    return null;
  }
}

/**
 * reconfigure/repair работают только поверх установки ТЕКУЩЕГО поколения.
 *
 * Наличие `installed: true` ничего не доказывает: такой же маркер мог остаться
 * от 0.x. Поэтому сначала проверяется поколение, и только потом — полнота.
 */
async function ensureInstallStateForOperation(options: ReconfigureOptions): Promise<void> {
  const state = await readInstallState();
  if (!state) {
    throw new Error(
      `install state marker is missing: ${INSTALL_STATE_PATH}. ` +
        "HY2XS v1 требует чистой установки; см. docs/operations/14-legacy-cleanup.md"
    );
  }

  assertCurrentGeneration(state);

  if (state.installed) {
    return;
  }
  if (options.allowPartialState) {
    info(`repair mode: proceeding with partial install state (phase=${state.phase ?? "unknown"})`);
    return;
  }
  throw new Error(
    `install state marker does not indicate successful installation (phase=${state.phase ?? "unknown"}): ` +
      `${INSTALL_STATE_PATH}. Для незавершённой установки используйте: repair --allow-partial-state`
  );
}

async function warnBootstrapDrift(nextConfigRaw: string): Promise<void> {
  if (!(await fileExists("/etc/hy2xs/hy2xs.env"))) {
    return;
  }

  const prev = parseRuntimeEnv(await readText("/etc/hy2xs/hy2xs.env"));
  const next = parseRuntimeEnv(nextConfigRaw);
  if (prev.adminInitialPassword !== next.adminInitialPassword || prev.adminConPass !== next.adminConPass) {
    info("warning: Admin bootstrap fields are install-only and will not rotate existing credentials.");
    info("warning: Use a dedicated password rotation flow in application/account layer.");
  }
}

export async function reconfigure(options: ReconfigureOptions): Promise<void> {
  setOperationContext(`reconfigure-${Date.now().toString(36)}`);
  const configRaw = await readText(options.sourceConfigPath);
  const config = parseRuntimeEnv(configRaw);

  const context: ReconfigureContext = {
    mode: "reconfigure",
    options,
    config,
    packageVersion: await readPackageValue(options.packageDir, "package.version", "unknown"),
    packageBuildId: await readPackageValue(options.packageDir, "package.build_id", "unknown"),
    installDate: new Date().toISOString(),
    hysteriaVersion: await readInstalledHysteriaVersion(),
    hysteriaResolution: await readPackageValue(options.packageDir, "hysteria.resolution", "unknown")
  };

  // Поколение проверяется до всего остального: если маркер чужой, дальнейшие
  // проверки конфигурации не имеют смысла.
  step("install state marker");
  await ensureInstallStateForOperation(options);
  stepDone("install state marker");
  step("preflight");
  await preflight(context);
  stepDone("preflight");
  await warnBootstrapDrift(configRaw);

  if (options.dryRun) {
    info("reconfigure dry-run: validated config and execution graph");
    info(`config source: ${options.sourceConfigPath}`);
    info(`runtime file: ${options.runtimeConfigPath}`);
    info(`ui bind: ${config.uiBindHost}:${config.uiPort}`);
    info(`hysteria bind: ${config.hysteriaBindHost}:${config.hysteriaPort}`);
    info(`public endpoint: ${config.publicHost}:${config.publicPort}`);
    return;
  }

  step("backup");
  await backupCurrentState(context);
  stepDone("backup");

  const ownership = newReconfigureOwnership();

  try {
    await markPhase(context, options.allowPartialState ? "repairing" : "reconfiguring");
    step("config generation");
    ownership.configTouched = true;
    await generateConfig(context);
    stepDone("config generation");
    await markPhase(context, "config_generated");
    step("systemd units");
    ownership.unitsTouched = true;
    await deploySystemd(context);
    stepDone("systemd units");
    await markPhase(context, "units_deployed");
    step("firewall");
    ownership.firewallTouched = true;
    await applyFirewall(context);
    stepDone("firewall");
    await markPhase(context, "firewall_applied");
    step("write env artifacts");
    ownership.envTouched = true;
    await writeTextAtomic(options.runtimeConfigPath, renderRuntimeEnv(config), {
      mode: 0o600,
      owner: "root",
      group: "root"
    });
    await ensureBootstrapAdminSecret(context);
    await writePostInstallEnv(context);
    stepDone("write env artifacts");
    await markPhase(context, "runtime_env_written");
    step("smoke checks");
    ownership.servicesRestarted = true;
    await smoke(context);
    stepDone("smoke checks");
    await markPhase(context, "smoke_ok");

    // Порядок фиксации успеха — тот же, что и в install: снять таймер
    // автоотката, ЗАФИКСИРОВАТЬ успех долговечно и только потом удалять данные
    // для отката. Раньше единственный вызов снимал таймер и удалял резервные
    // копии firewall до записи `installed`, поэтому отказ этой записи приводил
    // в обработчик ошибки, где откатывать было уже нечем.
    step("disarm firewall rollback timer");
    await disarmFirewallRollback(context);
    stepDone("disarm firewall rollback timer");
    await markPhase(context, "installed");

    const finalState = await readInstallState();
    if (!finalState?.installed || finalState.phase !== "installed") {
      throw new Error("deterministic state violation: reconfigure/repair finished without installed phase");
    }

    // Операция зафиксирована. Уборка — best effort: невозможность удалить
    // временные данные не делает успешный reconfigure неуспешным.
    for (const [what, cleanup] of [
      ["firewall rollback data", () => cleanupFirewallRollback(context)],
      ["previous state backups", () => pruneOldBackups(context)]
    ] as const) {
      try {
        await cleanup();
      } catch (cleanupError) {
        const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
        info(`cleanup of ${what} failed after a successful reconfigure: ${cleanupMessage}`);
      }
    }
  } catch (error) {
    info("reconfigure failed, rollback in progress");
    const message = error instanceof Error ? error.message : String(error);

    // Запись состояния отказа — best effort, откат — обязателен.
    //
    // markPhase пишет в /var/lib/hy2xs и падает ровно там, где откат нужнее
    // всего: заполненный диск, read-only ФС, ошибка ввода-вывода. Пока она
    // стояла обычным await, её отказ уносил управление наружу мимо обоих
    // восстановлений — и снятия firewall, и возврата конфигов из
    // /etc/hy2xs/backups.
    await persistFailureState(() =>
      markPhase(context, classifyReconfigureFailure(ownership, error), message)
    );

    // Диагностика — best effort, откат — обязателен.
    //
    // diagnosticsCollect создаёт каталог, копирует файлы и упаковывает tar:
    // на заполненном диске она падает сама. Пока она стояла перед откатом
    // обычным await, её отказ отменял и rollbackFirewallNow, и восстановление
    // конфигов из /etc/hy2xs/backups — то есть сервер оставался с применённым
    // сломанным firewall и без единственного механизма возврата.
    try {
      await diagnosticsCollect(options);
    } catch (diagnosticsError) {
      const diagnosticsMessage =
        diagnosticsError instanceof Error ? diagnosticsError.message : String(diagnosticsError);
      info(`diagnostics collection failed, continuing with rollback: ${diagnosticsMessage}`);
    }

    // Стадии отката независимы. Снятие firewall и возврат конфигов чинят разные
    // половины неудачного прохода, и обе выполняются через `systemctl`, `cp` и
    // `nft`, то есть каждая умеет упасть сама. Пока они стояли цепочкой
    // `await`, отказ первой отменял вторую: сервер оставался и с применённым
    // сломанным firewall, и со сломанными конфигами одновременно.
    const stages: RollbackStage[] = [];

    if (ownership.firewallTouched) {
      stages.push({
        name: "firewall",
        run: async () => {
          await rollbackFirewallNow(context);
        }
      });
    }

    stages.push({
      name: "restore configuration",
      run: async () => {
        // rollbackCurrentState сама разбита на независимые стадии и возвращает
        // список отказавших. Здесь он превращается в отказ внешней стадии,
        // чтобы итоговая сводка отката не объявила восстановление успешным.
        const restoreFailures = await rollbackCurrentState(context);
        if (restoreFailures.length > 0) {
          throw new Error(
            `восстановление состояния выполнено не полностью: ${restoreFailures.join("; ")}. ` +
              `Данные для ручного восстановления сохранены в ${backupDir(operationKey(context))}`
          );
        }
      }
    });

    await runRollbackStages(stages);
    throw error;
  }
}

/**
 * repair — это тот же apply-проход, но с явным разрешением работать поверх
 * незавершённой установки. Разрешение приходит флагом `--allow-partial-state`,
 * а не подразумевается: молчаливое согласие на произвольный partial marker и
 * было тем, что позволяло чинить «установку» чужого поколения.
 */
export async function repair(options: ReconfigureOptions): Promise<void> {
  const effective: ReconfigureOptions = {
    ...options,
    dryRun: false,
    apply: true,
    allowPartialState: options.allowPartialState ?? false,
    skipSmoke: options.skipSmoke ?? false,
    skipServiceStart: options.skipServiceStart ?? false
  };
  await reconfigure(effective);
}
