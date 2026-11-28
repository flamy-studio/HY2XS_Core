import type { RuntimeConfig } from "../types/context";
import {
  BBR_PROFILE,
  CONGESTION_TYPE,
  DISABLE_LOSS_COMPENSATION,
  DISABLE_STATELESS_RESET,
  HYSTERIA_MACHINE_AUTH_PATH,
  HYSTERIA_OBFS_TYPES,
  QUIC_BASELINE,
  hysteriaMachineAuthUrl
} from "../config/profile";

/**
 * Семантическая проверка сгенерированного серверного конфига.
 *
 * Grep по YAML здесь недостаточен: он не отличит `disableStatelessReset: false`
 * внутри quic от такой же строки где-то ещё и не заметит, что рядом с
 * `type: gecko` остался блок salamander.
 */

type YamlRecord = Record<string, unknown>;

function asRecord(value: unknown, path: string): YamlRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`hysteria config: ${path} must be a mapping, got ${JSON.stringify(value)}`);
  }
  return value as YamlRecord;
}

function requireSection(root: YamlRecord, key: string): YamlRecord {
  if (!(key in root)) {
    throw new Error(`hysteria config: missing required section ${key}`);
  }
  return asRecord(root[key], key);
}

function expectValue(section: YamlRecord, path: string, key: string, expected: unknown): void {
  const actual = section[key];
  if (actual !== expected) {
    throw new Error(
      `hysteria config: ${path}.${key} must be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function expectNonEmptyString(section: YamlRecord, path: string, key: string): void {
  const actual = section[key];
  if (typeof actual !== "string" || actual.trim() === "") {
    throw new Error(`hysteria config: ${path}.${key} must be a non-empty string, got ${JSON.stringify(actual)}`);
  }
}

export function parseHysteriaConfig(raw: string): YamlRecord {
  const parsed = Bun.YAML.parse(raw);
  return asRecord(parsed, "<root>");
}

/**
 * Проверяет, что установленный конфиг действительно соответствует
 * HY2XS production profile, а не просто содержит нужные подстроки.
 */
export function assertHysteriaConfigMatchesProfile(raw: string, config: RuntimeConfig): void {
  const root = parseHysteriaConfig(raw);

  const listen = root.listen;
  if (listen !== `${config.hysteriaBindHost}:${config.hysteriaPort}`) {
    throw new Error(
      `hysteria config: listen must be ${config.hysteriaBindHost}:${config.hysteriaPort}, got ${JSON.stringify(listen)}`
    );
  }

  assertObfsSection(root, config);

  const bandwidth = requireSection(root, "bandwidth");
  expectValue(bandwidth, "bandwidth", "up", config.hysteriaBandwidthUp);
  expectValue(bandwidth, "bandwidth", "down", config.hysteriaBandwidthDown);
  expectValue(bandwidth, "bandwidth", "disableLossCompensation", DISABLE_LOSS_COMPENSATION);

  expectValue(root, "<root>", "ignoreClientBandwidth", config.hysteriaIgnoreClientBandwidth);

  const congestion = requireSection(root, "congestion");
  expectValue(congestion, "congestion", "type", CONGESTION_TYPE);
  expectValue(congestion, "congestion", "bbrProfile", BBR_PROFILE);

  const quic = requireSection(root, "quic");
  expectValue(quic, "quic", "disableStatelessReset", DISABLE_STATELESS_RESET);
  expectValue(quic, "quic", "initStreamReceiveWindow", QUIC_BASELINE.initStreamReceiveWindow);
  expectValue(quic, "quic", "maxStreamReceiveWindow", QUIC_BASELINE.maxStreamReceiveWindow);
  expectValue(quic, "quic", "initConnReceiveWindow", QUIC_BASELINE.initConnReceiveWindow);
  expectValue(quic, "quic", "maxConnReceiveWindow", QUIC_BASELINE.maxConnReceiveWindow);
  expectValue(quic, "quic", "maxIdleTimeout", QUIC_BASELINE.maxIdleTimeout);
  expectValue(quic, "quic", "maxIncomingStreams", QUIC_BASELINE.maxIncomingStreams);
  expectValue(quic, "quic", "disablePathMTUDiscovery", QUIC_BASELINE.disablePathMTUDiscovery);

  const trafficStats = requireSection(root, "trafficStats");
  expectValue(
    trafficStats,
    "trafficStats",
    "listen",
    `${config.hysteriaTrafficStatsHost}:${config.hysteriaTrafficStatsPort}`
  );
  expectNonEmptyString(trafficStats, "trafficStats", "secret");

  assertAuthSection(root, config);
  assertTlsSection(root, config);
  assertNoUnexpectedSections(root, config);
}

/**
 * auth проверяется до точного URL, а не по наличию подстроки `access_token=`.
 * Именно этот URL — единственный канал допуска пиров, и молча уехавший порт
 * или путь означал бы, что Hysteria спрашивает разрешение не у той службы.
 */
function assertAuthSection(root: YamlRecord, config: RuntimeConfig): void {
  const auth = requireSection(root, "auth");
  expectValue(auth, "auth", "type", "http");

  const authHttp = asRecord(auth.http, "auth.http");
  expectNonEmptyString(authHttp, "auth.http", "url");
  if (!String(authHttp.url).includes("access_token=")) {
    throw new Error("hysteria config: auth.http.url must carry the HY2XS machine access token");
  }

  const expectedUrl = hysteriaMachineAuthUrl(config.uiPort, config.hysteriaTrafficStatsSecret);
  if (authHttp.url !== expectedUrl) {
    // Секрет в сообщение не попадает: сравнение уже провалилось, а текст
    // ошибки уходит в логи и диагностику.
    throw new Error(
      `hysteria config: auth.http.url must be http://127.0.0.1:${config.uiPort}` +
        `${HYSTERIA_MACHINE_AUTH_PATH}?access_token=<machine token>`
    );
  }

  expectValue(authHttp, "auth.http", "insecure", config.tlsMode === "self_signed_dev");
}

/**
 * Whitelist верхнего уровня: сгенерированный конфиг обязан состоять ровно из
 * секций production-профиля. Лишняя секция означает, что шаблон или рендер
 * привнесли то, чего профиль не описывает.
 */
function assertNoUnexpectedSections(root: YamlRecord, config: RuntimeConfig): void {
  const allowed = new Set([
    "listen",
    "auth",
    "obfs",
    "bandwidth",
    "ignoreClientBandwidth",
    "congestion",
    "trafficStats",
    "quic",
    config.tlsMode === "acme" ? "acme" : "tls"
  ]);

  const unexpected = Object.keys(root).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) {
    throw new Error(
      `hysteria config: unexpected top-level sections for the HY2XS production profile: ${unexpected.join(", ")}`
    );
  }
}

function assertObfsSection(root: YamlRecord, config: RuntimeConfig): void {
  const obfs = requireSection(root, "obfs");
  expectValue(obfs, "obfs", "type", config.hysteriaObfsType);

  const present = HYSTERIA_OBFS_TYPES.filter((subtype) => subtype in obfs);
  if (present.length !== 1 || present[0] !== config.hysteriaObfsType) {
    throw new Error(
      `hysteria config: obfs must contain exactly the ${config.hysteriaObfsType} subsection, found [${present.join(", ")}]`
    );
  }

  const subtype = asRecord(obfs[config.hysteriaObfsType], `obfs.${config.hysteriaObfsType}`);
  expectNonEmptyString(subtype, `obfs.${config.hysteriaObfsType}`, "password");

  if (config.hysteriaObfsType === "gecko") {
    expectValue(subtype, "obfs.gecko", "minPacketSize", config.hysteriaGeckoMinPacketSize);
    expectValue(subtype, "obfs.gecko", "maxPacketSize", config.hysteriaGeckoMaxPacketSize);
  }
}

function assertTlsSection(root: YamlRecord, config: RuntimeConfig): void {
  if (config.tlsMode === "acme") {
    if ("tls" in root) {
      throw new Error("hysteria config: acme mode must not emit a tls section");
    }
    const acme = requireSection(root, "acme");
    expectValue(acme, "acme", "type", config.acmeType);
    expectValue(acme, "acme", "email", config.acmeEmail);
    expectValue(acme, "acme", "ca", "letsencrypt");
    expectValue(acme, "acme", "dir", "/var/lib/hysteria/acme");
    expectValue(acme, "acme", "listenHost", "0.0.0.0");
    if (!Array.isArray(acme.domains) || acme.domains[0] !== config.domain) {
      throw new Error(`hysteria config: acme.domains must start with ${config.domain}`);
    }
    return;
  }

  if ("acme" in root) {
    throw new Error(`hysteria config: ${config.tlsMode} mode must not emit an acme section`);
  }
  const tls = requireSection(root, "tls");
  expectValue(tls, "tls", "cert", config.tlsCertPath);
  expectValue(tls, "tls", "key", config.tlsKeyPath);
}
