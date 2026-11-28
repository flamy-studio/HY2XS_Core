import { join } from "node:path";
import type { CommonOptions } from "../types/context";
import { InvalidUtf8Error, readText, writeTextAtomic } from "../lib/fs";
import { info, setOperationContext } from "../lib/log";
import { runMutatingArgv, runReadOnlyArgvStatus } from "../lib/process";
import { redactEnv, redactLogText, redactYaml } from "../lib/redaction";
import {
  cleanupDiagnosticsWorkspace,
  createDiagnosticsWorkspace,
  discardDiagnosticsArchive,
  finalizeDiagnosticsArchive
} from "../lib/diagnosticsStorage";

const unavailable = (reason: string): string =>
  `[HY2XS: источник не включён в диагностику: ${reason}]\n`;

async function writeDiagnostic(outDir: string, name: string, content: string): Promise<void> {
  await writeTextAtomic(join(outDir, name), content, { mode: 0o600, owner: "root", group: "root" });
}

/**
 * Вывод сначала попадает в память, редактируется и лишь затем записывается.
 * В staging-каталоге ни на мгновение нет сырого journal/systemctl-вывода с
 * machine token.
 */
async function collectCommand(outDir: string, name: string, argv: string[]): Promise<void> {
  try {
    const result = await runReadOnlyArgvStatus(argv);
    const combined = [result.stdout, result.stderr]
      .filter(Boolean)
      .join(result.stdout && result.stderr ? "\n" : "");
    const status = result.exitCode === 0 ? "" : `[exit code: ${result.exitCode}]\n`;
    const truncated = result.stdoutTruncated || result.stderrTruncated
      ? "[HY2XS: вывод обрезан по безопасному пределу 8 МиБ на поток]\n"
      : "";
    await writeDiagnostic(outDir, name, redactLogText(`${status}${truncated}${combined}`));
  } catch (error) {
    info(`diagnostics: ${name} пропущен: ${error instanceof Error ? error.message : String(error)}`);
    await writeDiagnostic(outDir, name, unavailable("команда недоступна"));
  }
}

/**
 * Конфигурация никогда не копируется в staging как есть. Повреждённый UTF-8
 * не декодируется с заменой: в бандл попадает только безопасное объяснение без
 * исходных байтов.
 */
async function collectFile(
  outDir: string,
  name: string,
  source: string,
  sanitize: (content: string) => string
): Promise<void> {
  await writeDiagnostic(outDir, name, await prepareDiagnosticFile(source, sanitize));
}

/** Чистая граница «прочитать строго -> санитизировать -> вернуть текст». */
export async function prepareDiagnosticFile(
  source: string,
  sanitize: (content: string) => string
): Promise<string> {
  try {
    const raw = await readText(source);
    return sanitize(raw);
  } catch (error) {
    const reason = error instanceof InvalidUtf8Error ? "некорректный UTF-8" : "файл недоступен";
    info(`diagnostics: ${source} пропущен: ${error instanceof Error ? error.message : String(error)}`);
    return unavailable(reason);
  }
}

export async function diagnosticsCollect(_options: CommonOptions): Promise<void> {
  const workspace = await createDiagnosticsWorkspace();
  setOperationContext(workspace.operationId);
  let archiveComplete = false;
  let collectionFailed = false;

  try {
    await collectCommand(workspace.outDir, "systemd-hysteria.txt", ["systemctl", "status", "hysteria-server"]);
    await collectCommand(workspace.outDir, "systemd-admin.txt", ["systemctl", "status", "hy2xs-admin"]);
    await collectCommand(workspace.outDir, "journal-hysteria.log", ["journalctl", "-u", "hysteria-server", "-n", "300", "--no-pager"]);
    await collectCommand(workspace.outDir, "journal-admin.log", ["journalctl", "-u", "hy2xs-admin", "-n", "300", "--no-pager"]);
    await collectCommand(workspace.outDir, "nftables.ruleset", ["nft", "list", "ruleset"]);
    await collectCommand(workspace.outDir, "uname.txt", ["uname", "-a"]);
    await collectCommand(workspace.outDir, "ss-ltnup.txt", ["ss", "-ltnup"]);

    await collectFile(workspace.outDir, "os-release.txt", "/etc/os-release", redactLogText);
    await collectFile(workspace.outDir, "post-install.env", "/etc/hysteria/post-install.env", redactEnv);
    await collectFile(workspace.outDir, "hy2xs.env", "/etc/hy2xs/hy2xs.env", redactEnv);
    await collectFile(workspace.outDir, "hysteria-config.yaml", "/etc/hysteria/config.yaml", redactYaml);
    await collectFile(workspace.outDir, "install-state.json", "/var/lib/hy2xs/install-state.json", redactLogText);

    // Archive path уже создан через open("wx") внутри доверенного root-only
    // namespace. argv-форма не запускает shell и сохраняет границы аргументов.
    await runMutatingArgv(["tar", "-czf", workspace.archive, "-C", workspace.outDir, "."]);
    await finalizeDiagnosticsArchive(workspace.archive);
    archiveComplete = true;
  } catch (error) {
    collectionFailed = true;
    throw error;
  } finally {
    const cleanupErrors: unknown[] = [];
    try {
      await cleanupDiagnosticsWorkspace(workspace);
    } catch (error) {
      cleanupErrors.push(error);
    }
    if (!archiveComplete) {
      try {
        await discardDiagnosticsArchive(workspace);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length > 0) {
      if (!collectionFailed) {
        throw new AggregateError(cleanupErrors, "не удалось полностью очистить временные diagnostics-артефакты");
      }
      for (const cleanupError of cleanupErrors) {
        info(
          `diagnostics cleanup failed after the primary error: ${
            cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
          }`
        );
      }
    }
  }

  info(`diagnostics bundle collected: ${workspace.archive}`);
}
