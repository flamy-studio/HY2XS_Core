import type { RuntimeContext } from "../types/context";
import { readText, renderTemplate, writeText } from "../lib/fs";
import { runMutatingVisible } from "../lib/process";
import {
  DISABLE_LOSS_COMPENSATION,
  renderCongestionBlock,
  renderObfsBlock,
  renderQuicBlock
} from "../config/profile";

export function hysteriaConfigTemplatePath(packageDir: string): string {
  return `${packageDir}/templates/hysteria/config.yaml.tpl`;
}

/**
 * Чистый рендер серверного конфига Hysteria2. Используется и на target-сервере,
 * и build-time compatibility gate, чтобы проверялся ровно тот YAML, который
 * получит production.
 */
export function renderHysteriaConfig(context: RuntimeContext, template: string): string {
  const tlsAcmeBlock = context.config.tlsMode === "acme"
    ? `acme:\n  domains:\n    - ${context.config.domain}\n  email: ${context.config.acmeEmail}\n  ca: letsencrypt\n  dir: /var/lib/hysteria/acme\n  listenHost: 0.0.0.0\n  type: ${context.config.acmeType}`
    : "";
  const tlsFileBlock = context.config.tlsMode === "file" || context.config.tlsMode === "self_signed_dev"
    ? `tls:\n  cert: ${context.config.tlsCertPath}\n  key: ${context.config.tlsKeyPath}`
    : "";

  return renderTemplate(template, {
    HYSTERIA_BIND_HOST: context.config.hysteriaBindHost,
    HYSTERIA_PORT: context.config.hysteriaPort,
    HYSTERIA_API_HOST: context.config.hysteriaTrafficStatsHost,
    HYSTERIA_API_PORT: context.config.hysteriaTrafficStatsPort,
    HYSTERIA_API_SECRET: context.config.hysteriaTrafficStatsSecret,
    UI_PORT: context.config.uiPort,
    BANDWIDTH_UP: context.config.hysteriaBandwidthUp,
    BANDWIDTH_DOWN: context.config.hysteriaBandwidthDown,
    DISABLE_LOSS_COMPENSATION: DISABLE_LOSS_COMPENSATION ? "true" : "false",
    IGNORE_CLIENT_BANDWIDTH: context.config.hysteriaIgnoreClientBandwidth ? "true" : "false",
    OBFS_BLOCK: renderObfsBlock(context.config),
    CONGESTION_BLOCK: renderCongestionBlock(),
    QUIC_BLOCK: renderQuicBlock(),
    TLS_ACME_BLOCK: tlsAcmeBlock,
    TLS_FILE_BLOCK: tlsFileBlock,
    AUTH_INSECURE: context.config.tlsMode === "self_signed_dev" ? "true" : "false"
  });
}

export async function generateConfig(context: RuntimeContext): Promise<void> {
  const template = await readText(hysteriaConfigTemplatePath(context.options.packageDir));
  const rendered = renderHysteriaConfig(context, template);

  const configPath = context.config.hysteriaConfigPath;
  const tmpPath = `${configPath}.tmp`;
  await runMutatingVisible`mkdir -p /etc/hysteria`;
  await writeText(tmpPath, rendered, 0o600);
  await runMutatingVisible`chown hysteria:hy2xs-admin ${tmpPath}`;
  await runMutatingVisible`chmod 0640 ${tmpPath}`;
  await runMutatingVisible`mv ${tmpPath} ${configPath}`;

  if (context.config.tlsMode === "self_signed_dev") {
    await runMutatingVisible`openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=${context.config.domain || "hy2xs.local"} -keyout ${context.config.tlsKeyPath} -out ${context.config.tlsCertPath}`;
    await runMutatingVisible`chmod 600 ${context.config.tlsKeyPath} ${context.config.tlsCertPath}`;
  }

  await runMutatingVisible`chown hysteria:hy2xs-admin ${configPath}`;
  await runMutatingVisible`chmod 0640 ${configPath}`;
  if (context.config.tlsMode !== "acme") {
    await runMutatingVisible`chown hysteria:hysteria ${context.config.tlsKeyPath} ${context.config.tlsCertPath}`;
  }
}
