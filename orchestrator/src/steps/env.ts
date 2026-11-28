import type { RuntimeContext } from "../types/context";
import { fileExists, readText, renderTemplate, writeTextAtomic } from "../lib/fs";
import { renderEnvFile } from "../lib/envFile";
import { runMutatingVisible } from "../lib/process";
import {
  BBR_PROFILE,
  CONGESTION_TYPE,
  DISABLE_LOSS_COMPENSATION,
  DISABLE_STATELESS_RESET
} from "../config/profile";

export async function writePostInstallEnv(context: RuntimeContext): Promise<void> {
  const rendered = renderTemplate(await readText(`${context.options.packageDir}/templates/env/post-install.env.tpl`), {
    PACKAGE_VERSION: context.packageVersion,
    PACKAGE_BUILD_ID: context.packageBuildId,
    CONFIG_SCHEMA_VERSION: context.config.configSchemaVersion,
    LAST_APPLY_DATE: context.installDate,
    DOMAIN: context.config.domain,
    PUBLIC_HOST: context.config.publicHost,
    PUBLIC_PORT: context.config.publicPort,
    SSH_PORT: context.config.sshPort,
    FIREWALL_MODE: context.config.firewallMode,
    FIREWALL_STAGED_APPLY: context.config.firewallStagedApply ? "true" : "false",
    HYSTERIA_VERSION: context.hysteriaVersion,
    HYSTERIA_RESOLUTION: context.hysteriaResolution,
    TLS_MODE: context.config.tlsMode,
    ACME_EMAIL: context.config.acmeEmail,
    TLS_CERT_PATH: context.config.tlsCertPath,
    TLS_KEY_PATH: context.config.tlsKeyPath,
    HYSTERIA_BIND_HOST: context.config.hysteriaBindHost,
    HYSTERIA_PORT: context.config.hysteriaPort,
    OBFS_TYPE: context.config.hysteriaObfsType,
    HYSTERIA_OBFS_PASSWORD: context.config.hysteriaObfsPassword,
    GECKO_MIN_PACKET_SIZE: context.config.hysteriaGeckoMinPacketSize,
    GECKO_MAX_PACKET_SIZE: context.config.hysteriaGeckoMaxPacketSize,
    BANDWIDTH_UP: context.config.hysteriaBandwidthUp,
    BANDWIDTH_DOWN: context.config.hysteriaBandwidthDown,
    DISABLE_LOSS_COMPENSATION: DISABLE_LOSS_COMPENSATION ? "true" : "false",
    IGNORE_CLIENT_BANDWIDTH: context.config.hysteriaIgnoreClientBandwidth ? "true" : "false",
    CONGESTION_TYPE,
    BBR_PROFILE,
    DISABLE_STATELESS_RESET: DISABLE_STATELESS_RESET ? "true" : "false",
    HYSTERIA_API_HOST: context.config.hysteriaTrafficStatsHost,
    HYSTERIA_API_PORT: context.config.hysteriaTrafficStatsPort,
    HYSTERIA_API_SECRET: context.config.hysteriaTrafficStatsSecret,
    UI_BIND_HOST: context.config.uiBindHost,
    UI_PORT: context.config.uiPort,
    INSTALL_DIR: context.config.installDir,
    DATA_DIR: context.config.dataDir,
    LOG_DIR: context.config.logDir
  });

  await writeTextAtomic("/etc/hysteria/post-install.env", rendered, {
    mode: 0o600,
    owner: "root",
    group: "root"
  });
}

/**
 * Пишет /etc/hy2xs/bootstrap-admin.secret.
 *
 * Тот же формат и тот же кодировщик, что и у hy2xs.env, и по той же причине: в
 * файле лежит пароль администратора, набор символов которого продукт объявил
 * неограниченным. Пока строки собирались интерполяцией, пароль с пробелом по
 * краям, кавычкой или обратным слешем нельзя было прочитать обратно — а читает
 * этот файл smoke, чтобы ДОКАЗАТЬ, что в панель можно войти.
 */
export async function writeBootstrapAdminSecret(context: RuntimeContext): Promise<void> {
  await writeTextAtomic(
    context.config.bootstrapAdminSecretPath,
    renderEnvFile([
      ["ADMIN_USER", context.config.adminUser],
      ["ADMIN_INITIAL_PASSWORD", context.config.adminInitialPassword],
      ["ADMIN_CON_PASS", context.config.adminConPass]
    ]),
    {
      mode: 0o600,
      owner: "root",
      group: "root"
    }
  );
}

export async function ensureBootstrapAdminSecret(context: RuntimeContext): Promise<void> {
  const path = context.config.bootstrapAdminSecretPath;
  if (!(await fileExists(path))) {
    await writeBootstrapAdminSecret(context);
    return;
  }

  await runMutatingVisible`test "$(stat -c '%U:%G' ${path})" = 'root:root'`;
  await runMutatingVisible`test "$(stat -c '%a' ${path})" = '600'`;
  await runMutatingVisible`grep -q '^ADMIN_USER=' ${path}`;
  await runMutatingVisible`grep -q '^ADMIN_INITIAL_PASSWORD=' ${path}`;
  await runMutatingVisible`grep -q '^ADMIN_CON_PASS=' ${path}`;
}
