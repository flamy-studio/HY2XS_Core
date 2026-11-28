import type { RuntimeConfig, RuntimeContext } from "../types/context";
import { resolve6 } from "node:dns/promises";
import { fileExists } from "../lib/fs";
import { fail, info } from "../lib/log";
import { runReadOnly } from "../lib/process";
import { assertPlatform } from "../platform/assert";
import { HY2XS_TARGET_ARCH, HY2XS_TARGET_DEBIAN_VERSION } from "../config/profile";
import { assertCleanHost } from "./cleanHost";
import { checkPublicEndpoint, defaultEndpointProbe, type EndpointProbe } from "./networkEndpoint";

export type PreflightOptions = {
  requireCapabilities?: boolean;
  /**
   * Проверять ли контракт чистого хоста.
   *
   * Это НЕ то же самое, что requireCapabilities, хотя раньше они ехали одним
   * параметром. Чистота хоста — условие ВХОДА в операцию: она осмысленна
   * ровно до первой мутации. Возможности платформы (systemd-run, nftables,
   * OpenSSL 3) проверяются после installDeps, то есть уже внутри PHASE 1.
   *
   * Регрессия, ради которой флаг разделён: install вызывал preflight дважды и
   * оба раза с включённым clean-host. Ко второму вызову на диске уже лежал
   * собственный /var/lib/hy2xs/install-state.json, записанный после первого
   * preflight, — и он опознавался как маркер посторонней установки. Каждая
   * чистая установка падала сразу после `apt-get`, получала fatal_post_apply
   * и оставляла сервер наполовину настроенным.
   */
  checkCleanHost?: boolean;
  /** Подменяется в тестах, чтобы не зависеть от сети и интерфейсов машины. */
  endpointProbe?: EndpointProbe;
};

/**
 * Применяет HY2XS_PUBLIC_ENDPOINT_POLICY к найденным расхождениям.
 *
 * Отсутствие A-записи фатально при любой политике: имя без A-записи не
 * работает ни в какой топологии, и ослаблять здесь нечего. Отказ резолвера
 * фатален по другой причине: без его ответа проверить endpoint невозможно
 * вовсе, и «продолжить с предупреждением» означало бы объявить проверку
 * пройденной, не выполнив её. Политика управляет только сравнением с
 * локальными адресами.
 */
export async function assertPublicEndpoint(
  config: RuntimeConfig,
  probe: EndpointProbe = defaultEndpointProbe
): Promise<void> {
  const problems = await checkPublicEndpoint(config, probe);
  if (problems.length === 0) {
    return;
  }

  const unresolvable = problems.filter(
    (problem) => problem.kind === "resolution" || problem.kind === "resolver_failure"
  );
  if (unresolvable.length > 0) {
    fail(unresolvable.map((problem) => problem.message).join("\n\n"));
  }

  if (config.publicEndpointPolicy === "off") {
    return;
  }

  const rest = problems.map((problem) => problem.message).join("\n\n");
  if (config.publicEndpointPolicy === "warn") {
    info(`warning: ${rest}\n(продолжаем из-за HY2XS_PUBLIC_ENDPOINT_POLICY=warn)`);
    return;
  }

  fail(rest);
}

function isNoDnsRecords(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (((error as { code?: string }).code === "ENODATA") || ((error as { code?: string }).code === "ENOTFOUND"))
  );
}

async function isTcpPortListening(port: number): Promise<boolean> {
  try {
    const output = await runReadOnly`ss -H -ltn`;
    return output.split("\n").some((line) => line.includes(`:${port} `) || line.endsWith(`:${port}`));
  } catch {
    return false;
  }
}

async function isUdpPortListening(port: number): Promise<boolean> {
  try {
    const output = await runReadOnly`ss -H -lun`;
    return output.split("\n").some((line) => line.includes(`:${port} `) || line.endsWith(`:${port}`));
  } catch {
    return false;
  }
}

async function isUnitActive(unit: string): Promise<boolean> {
  try {
    await runReadOnly`systemctl is-active --quiet ${unit}`;
    return true;
  } catch {
    return false;
  }
}

export async function preflight(context: RuntimeContext, options?: PreflightOptions): Promise<void> {
  const isReconfigure = context.mode === "reconfigure";
  const requireCapabilities = options?.requireCapabilities ?? true;

  // Умолчания у checkCleanHost в режиме install нет намеренно. Любое умолчание
  // здесь неверно: `true` ломает проход после installDeps, `false` молча
  // выключает контракт чистого хоста у нового вызова. Решение обязано быть
  // принято на месте вызова.
  if (!isReconfigure && options?.checkCleanHost === undefined) {
    throw new Error(
      "preflight(install): checkCleanHost must be stated explicitly — " +
        "clean-host is an entry condition of the operation, not a capability probe"
    );
  }

  const needsFirewallCapabilities = !context.options.skipFirewall &&
    context.config.firewallMode !== "off" &&
    context.config.firewallMode !== "external";

  if (process.getuid?.() !== 0) {
    fail("installer must run as root");
  }

  await assertPlatform({
    distro: "debian",
    supportedVersions: [HY2XS_TARGET_DEBIAN_VERSION],
    architectures: [HY2XS_TARGET_ARCH],
    requireSystemdRun: requireCapabilities,
    requireNftables: requireCapabilities && needsFirewallCapabilities,
    requireOpenSsl3: requireCapabilities
  });

  if (!(await fileExists(`${context.options.packageDir}/systemd/hy2xs-admin.service`))) {
    fail("missing hy2xs-admin systemd unit in package");
  }
  if (!(await fileExists(`${context.options.packageDir}/systemd/hysteria-server.service`))) {
    fail("missing hysteria-server systemd unit in package");
  }
  if (!(await fileExists(`${context.options.packageDir}/templates/hysteria/config.yaml.tpl`))) {
    fail("missing Hysteria config template in package");
  }
  if (context.mode === "install" && !(await fileExists(`${context.options.packageDir}/ui/hy2xs-admin/hy2xs-admin`))) {
    fail("bundled HY2XS admin is missing from install package");
  }

  if (!(await fileExists("/usr/bin/apt-get")) && !(await fileExists("/bin/apt-get"))) {
    fail("apt-get is required on target host");
  }

  if (!(await fileExists("/usr/bin/dpkg-query")) && !(await fileExists("/bin/dpkg-query"))) {
    fail("dpkg-query is required on target host");
  }

  if (!isReconfigure) {
    try {
      await runReadOnly`command -v sudo >/dev/null 2>&1`;
    } catch {
      info("sudo not found in preflight: installDeps step will install sudo before smoke checks");
    }
  }

  // Полный clean-host контракт: HY2XS v1 не устанавливается поверх другого
  // поколения. Проверка read-only и выполняется только до первой мутации —
  // см. комментарий у PreflightOptions.checkCleanHost.
  if (!isReconfigure && (options?.checkCleanHost ?? false)) {
    await assertCleanHost(context.config);
  }

  const ports = new Set([context.config.hysteriaPort, context.config.uiPort]);
  if (ports.size !== 2) {
    fail("Hysteria port and UI port must be different");
  }

  if (context.config.domain && !/^[a-zA-Z0-9.-]+$/.test(context.config.domain)) {
    fail("domain contains unsupported characters");
  }

  if (context.config.uiBindHost.includes(":")) {
    fail("HY2XS UI bind host must be IPv4-only");
  }

  if (context.config.ipv6Enabled) {
    fail("HY2XS is IPv4-only: disable IPv6 in config (HY2XS_IPV6_ENABLED=false)");
  }

  if (context.config.hysteriaBindHost !== "0.0.0.0") {
    fail("HY2XS_HYSTERIA_BIND_HOST must be 0.0.0.0 for production profile");
  }

  if (context.config.tlsMode === "acme" && (!context.config.domain || !context.config.acmeEmail)) {
    fail("acme mode requires HY2XS_DOMAIN and HY2XS_ACME_EMAIL");
  }

  if (!isReconfigure && context.config.tlsMode === "acme") {
    const acmeChallengePort = context.config.acmeType === "http" ? 80 : 443;
    if (await isTcpPortListening(acmeChallengePort)) {
      fail(`ACME ${context.config.acmeType}-challenge port is already in use: ${acmeChallengePort}`);
    }
  }

  // Публичный endpoint обязан вести на этот сервер. Проверка живёт здесь, а не
  // в doctor: preflight общий для install, reconfigure и doctor, поэтому
  // инвариант автоматически действует во всех трёх сценариях.
  await assertPublicEndpoint(context.config, options?.endpointProbe);

  if (context.config.domain) {
    let aaaa: string[] = [];
    try {
      aaaa = await resolve6(context.config.domain);
    } catch (error) {
      if (!isNoDnsRecords(error)) {
        fail(`DNS AAAA lookup failed for ${context.config.domain}: ${String(error)}`);
      }
    }
    if (aaaa.length > 0) {
      if (context.config.dnsAaaaPolicy === "strict") {
        fail(
          `domain ${context.config.domain} has DNS AAAA record while HY2XS profile is IPv4-only; remove AAAA record before install`
        );
      }
      if (context.config.dnsAaaaPolicy === "warn") {
        info(
          `warning: domain ${context.config.domain} has DNS AAAA record while HY2XS profile is IPv4-only; continuing due to HY2XS_DNS_AAAA_POLICY=warn`
        );
      }
    }
  }

  const hysteriaUdpBusy = await isUdpPortListening(context.config.hysteriaPort);
  const uiTcpBusy = await isTcpPortListening(context.config.uiPort);

  if (!isReconfigure) {
    if (hysteriaUdpBusy) {
      fail(`Hysteria UDP port already appears to be in use: ${context.config.hysteriaPort}`);
    }
    if (uiTcpBusy) {
      fail(`HY2XS admin port already appears to be in use: ${context.config.uiPort}`);
    }
    return;
  }

  if (hysteriaUdpBusy && !(await isUnitActive("hysteria-server"))) {
    fail(`Hysteria port ${context.config.hysteriaPort} is occupied by a non-HY2XS process`);
  }

  if (uiTcpBusy && !(await isUnitActive("hy2xs-admin"))) {
    fail(`HY2XS admin port ${context.config.uiPort} is occupied by a non-HY2XS process`);
  }
}
