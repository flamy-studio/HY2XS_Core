import { install } from "./commands/install";
import { preflightInstall } from "./commands/preflight-install";
import { reconfigure, repair } from "./commands/reconfigure";
import { doctor } from "./commands/doctor";
import { status } from "./commands/status";
import { diagnosticsCollect } from "./commands/diagnostics";
import { redactConfig, type RedactConfigFormat } from "./commands/redact-config";
import {
  assertNoOperationInProgress,
  describeOperationInProgress,
  withOperationLock
} from "./lib/operationLock";
import { assertNoPendingRollbackGuard } from "./steps/firewall";
import type { InstallOptions, ReconfigureOptions } from "./types/context";

function usage(): never {
  console.error("Usage:");
  console.error("  hy2xs-orchestrator preflight-install --package-dir <path> [--config <path>]");
  console.error("  hy2xs-orchestrator install --package-dir <path> [--config <path>] [--skip-firewall] [--skip-service-start] [--skip-smoke] [--non-interactive]");
  console.error("  hy2xs-orchestrator reconfigure --package-dir <path> [--config <path>] [--dry-run|--apply] [--skip-firewall] [--skip-service-start] [--skip-smoke]");
  console.error("  hy2xs-orchestrator repair --package-dir <path> [--config <path>] [--allow-partial-state] [--skip-firewall] [--skip-service-start] [--skip-smoke]");
  console.error("  hy2xs-orchestrator doctor --package-dir <path> [--config <path>] [--skip-firewall] [--skip-smoke]");
  console.error("  note: doctor never restarts services — it diagnoses the running installation");
  console.error("  hy2xs-orchestrator status --package-dir <path> [--config <path>] [--skip-firewall] [--skip-service-start] [--skip-smoke]");
  console.error("  hy2xs-orchestrator diagnostics collect --package-dir <path> [--config <path>] [--skip-firewall] [--skip-service-start] [--skip-smoke]");
  console.error("  hy2xs-orchestrator redact-config --config <path> [--in-place | --out <path>] [--format auto|env|yaml]");
  console.error("  note: --skip-start is deprecated alias for --skip-service-start --skip-smoke");
  console.error("  note: install/reconfigure/repair/doctor are serialized by /run/lock/hy2xs-orchestrator.lock");
  process.exit(2);
}

function parseRedactConfigOptions(args: string[]): {
  configPath: string;
  outPath: string;
  inPlace: boolean;
  format: RedactConfigFormat;
} {
  let configPath = "";
  let outPath = "";
  let inPlace = false;
  let format: RedactConfigFormat = "auto";

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--config":
        configPath = takeValue(args, i, arg);
        i += 1;
        break;
      case "--out":
        outPath = takeValue(args, i, arg);
        i += 1;
        break;
      case "--in-place":
        inPlace = true;
        break;
      case "--format": {
        const value = takeValue(args, i, arg);
        if (value !== "auto" && value !== "env" && value !== "yaml") {
          console.error(`invalid --format value: ${value}`);
          usage();
        }
        format = value;
        i += 1;
        break;
      }
      default:
        console.error(`Unknown argument: ${arg}`);
        usage();
    }
  }

  if (!configPath) {
    console.error("Missing --config");
    usage();
  }

  if (inPlace === (outPath !== "")) {
    console.error("Specify exactly one of --in-place or --out <path>");
    usage();
  }

  return { configPath, outPath, inPlace, format };
}

function takeValue(args: string[], index: number, flag: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`Missing value for ${flag}`);
    usage();
  }
  return value;
}

function parseInstallOptions(args: string[]): InstallOptions {
  const options: InstallOptions = {
    packageDir: "",
    sourceConfigPath: "",
    runtimeConfigPath: "/etc/hy2xs/hy2xs.env",
    nonInteractive: false,
    skipFirewall: false,
    skipServiceStart: false,
    skipSmoke: false
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--package-dir":
        options.packageDir = takeValue(args, i, arg);
        i += 1;
        break;
      case "--non-interactive":
        options.nonInteractive = true;
        break;
      case "--skip-firewall":
        options.skipFirewall = true;
        break;
      case "--skip-service-start":
        options.skipServiceStart = true;
        break;
      case "--skip-smoke":
        options.skipSmoke = true;
        break;
      case "--skip-start":
        console.error("warning: --skip-start is deprecated; use --skip-service-start and/or --skip-smoke");
        options.skipServiceStart = true;
        options.skipSmoke = true;
        break;
      case "--config":
        options.sourceConfigPath = takeValue(args, i, arg);
        i += 1;
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        usage();
    }
  }

  if (!options.packageDir) {
    console.error("Missing --package-dir");
    usage();
  }

  if (options.skipSmoke && process.env.HY2XS_BREAK_GLASS !== "1") {
    console.error("--skip-smoke is break-glass only. Set HY2XS_BREAK_GLASS=1 to continue.");
    usage();
  }

  return options;
}

function parseReconfigureOptions(args: string[]): ReconfigureOptions {
  const options: ReconfigureOptions = {
    packageDir: "",
    sourceConfigPath: "/etc/hy2xs/hy2xs.env",
    runtimeConfigPath: "/etc/hy2xs/hy2xs.env",
    nonInteractive: false,
    dryRun: false,
    apply: false,
    allowPartialState: false,
    skipFirewall: false,
    skipServiceStart: false,
    skipSmoke: false
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--package-dir":
        options.packageDir = takeValue(args, i, arg);
        i += 1;
        break;
      case "--config":
        options.sourceConfigPath = takeValue(args, i, arg);
        i += 1;
        break;
      case "--allow-partial-state":
        options.allowPartialState = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--apply":
        options.apply = true;
        break;
      case "--skip-firewall":
        options.skipFirewall = true;
        break;
      case "--skip-service-start":
        options.skipServiceStart = true;
        break;
      case "--skip-smoke":
        options.skipSmoke = true;
        break;
      case "--skip-start":
        console.error("warning: --skip-start is deprecated; use --skip-service-start and/or --skip-smoke");
        options.skipServiceStart = true;
        options.skipSmoke = true;
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        usage();
    }
  }

  if (!options.packageDir) {
    console.error("Missing --package-dir");
    usage();
  }

  if (options.dryRun === options.apply) {
    console.error("Specify exactly one of --dry-run or --apply");
    usage();
  }

  if (options.skipSmoke && process.env.HY2XS_BREAK_GLASS !== "1") {
    console.error("--skip-smoke is break-glass only. Set HY2XS_BREAK_GLASS=1 to continue.");
    usage();
  }

  return options;
}

function parseCommonOptions(args: string[]): InstallOptions {
  return parseInstallOptions(args);
}

/**
 * PHASE 0 не принимает ничего, что могло бы повлиять на мутацию: только
 * расположение пакета и источник конфигурации.
 */
function parsePreflightInstallOptions(args: string[]): InstallOptions {
  const options: InstallOptions = {
    packageDir: "",
    sourceConfigPath: "",
    runtimeConfigPath: "/etc/hy2xs/hy2xs.env",
    nonInteractive: true,
    skipFirewall: false,
    skipServiceStart: false,
    skipSmoke: false
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--package-dir":
        options.packageDir = takeValue(args, i, arg);
        i += 1;
        break;
      case "--config":
        options.sourceConfigPath = takeValue(args, i, arg);
        i += 1;
        break;
      default:
        console.error(`Unknown argument: ${arg}`);
        usage();
    }
  }

  if (!options.packageDir) {
    console.error("Missing --package-dir");
    usage();
  }

  return options;
}

/**
 * Политика взаимного исключения операций собрана здесь целиком и намеренно.
 *
 * Замок берётся ДО входа в команду — то есть до того, как `doctor` и
 * `preflight-install` включают read-only guard. Это не обход контракта, а его
 * соблюдение: замок живёт в /run/lock, это ephemeral runtime state, а не
 * persistent path, и `acquireOperationLock` дополнительно спрашивает разрешения
 * у guard'а, чтобы перенос захвата внутрь читающей фазы отказал громко.
 *
 * Кто берёт эксклюзивный замок:
 *
 *   install, reconfigure, repair — мутируют production paths;
 *   doctor                        — не мутирует, но обязан быть исключён против
 *                                   reconfigure: диагностика в середине
 *                                   транзакции описывает промежуточное
 *                                   состояние и выдаёт бессмысленные ошибки.
 *
 * Кто замок НЕ берёт:
 *
 *   status, diagnostics collect   — существуют в том числе для того, чтобы
 *                                   посмотреть на сервер во время долгой
 *                                   операции. Но сообщают, что операция идёт;
 *   preflight-install             — читающая PHASE 0. Отказывает сразу, если
 *                                   операция уже выполняется: иначе install.sh
 *                                   потратил бы время на проверки и получил
 *                                   отказ уже после exec;
 *   redact-config                 — работает с файлом, а не с сервером.
 *
 * Замка при этом НЕДОСТАТОЧНО, и это второе, что здесь собрано в одном месте.
 * Замок защищает production paths, пока жив процесс-держатель, а rollback guard
 * firewall — отдельный systemd-объект, переживающий свой процесс. Аварийно
 * умершая операция оставляет вооружённый guard, который способен вернуть
 * прежний firewall уже посреди следующей. Поэтому каждый захват замка проходит
 * через барьер покоя, а не только через проверку живости держателя.
 */
async function runLifecycleOperation<T>(command: string, run: () => Promise<T>): Promise<T> {
  return await withOperationLock(command, run, { barrier: assertNoPendingRollbackGuard });
}

async function main(): Promise<void> {
  const [command, ...args] = Bun.argv.slice(2);
  if (command === "preflight-install") {
    const options = parsePreflightInstallOptions(args);
    await assertNoOperationInProgress("install preflight");
    // PHASE 0 отказывает по тем же двум причинам, что и сама операция: чужой
    // живой держатель замка и вооружённый guard предыдущей операции.
    await assertNoPendingRollbackGuard();
    await preflightInstall(options);
    return;
  }
  if (command === "install") {
    const options = parseInstallOptions(args);
    await runLifecycleOperation("install", () => install(options));
    return;
  }
  if (command === "reconfigure") {
    const options = parseReconfigureOptions(args);
    if (options.allowPartialState) {
      console.error("--allow-partial-state is only valid for `repair`");
      usage();
    }
    await runLifecycleOperation("reconfigure", () => reconfigure(options));
    return;
  }
  if (command === "repair") {
    const options = parseReconfigureOptions(["--apply", ...args]);
    await runLifecycleOperation("repair", () => repair(options));
    return;
  }
  if (command === "doctor") {
    const options = parseReconfigureOptions(["--dry-run", ...args]);
    await runLifecycleOperation("doctor", () => doctor(options));
    return;
  }
  if (command === "status") {
    await status(parseCommonOptions(args));
    return;
  }
  if (command === "diagnostics") {
    const [subcommand, ...rest] = args;
    if (subcommand !== "collect") {
      usage();
    }
    const inProgress = await describeOperationInProgress();
    if (inProgress) {
      console.error(
        `[hy2xs] note: an HY2XS operation is in progress: ${inProgress}. ` +
          "Собранный бандл описывает промежуточное состояние транзакции."
      );
    }
    await diagnosticsCollect(parseCommonOptions(rest));
    return;
  }
  if (command === "redact-config") {
    await redactConfig(parseRedactConfigOptions(args));
    return;
  }
  usage();
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[hy2xs] ERROR: ${message}`);
  process.exit(1);
});
