import type { InstallOptions, RuntimeContext } from "../types/context";
import { fileExists, readText } from "../lib/fs";
import { enableReadOnlyGuard } from "../lib/guard";
import { info, setOperationContext, step, stepDone } from "../lib/log";
import { readPackageValue } from "../lib/packageMeta";
import { parseRuntimeEnv } from "../config/env";
import { preflight } from "../steps/preflight";

/**
 * PHASE 0 установки: полностью read-only проверка целевого сервера.
 *
 * Запускается install.sh из РАСПАКОВАННОГО пакета до того, как на сервере
 * будет изменён хотя бы один persistent path — включая /usr/local/lib/hy2xs.
 * Единственный результат — код возврата.
 */
export async function preflightInstall(options: InstallOptions): Promise<void> {
  setOperationContext(`preflight-install-${Date.now().toString(36)}`);
  enableReadOnlyGuard("the read-only install preflight (PHASE 0)");

  const hasSourceConfig = options.sourceConfigPath ? await fileExists(options.sourceConfigPath) : false;
  if (options.sourceConfigPath && !hasSourceConfig) {
    throw new Error(`config source not found: ${options.sourceConfigPath}`);
  }
  const sourceConfigPath = hasSourceConfig ? options.sourceConfigPath : `${options.packageDir}/config/hy2xs.env`;
  const config = parseRuntimeEnv(await readText(sourceConfigPath));

  const context: RuntimeContext = {
    mode: "install",
    options,
    config,
    packageVersion: await readPackageValue(options.packageDir, "package.version", "unknown"),
    packageBuildId: await readPackageValue(options.packageDir, "package.build_id", "unknown"),
    installDate: new Date().toISOString(),
    hysteriaVersion: "unknown",
    hysteriaResolution: await readPackageValue(options.packageDir, "hysteria.resolution", "unknown")
  };

  step("bootstrap preflight (read-only)");
  await preflight(context, { requireCapabilities: false, checkCleanHost: true });
  stepDone("bootstrap preflight (read-only)");

  info("clean-host contract satisfied: no persistent path was modified");
}
