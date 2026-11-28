import { networkInterfaces } from "node:os";
import type { RuntimeConfig } from "../types/context";

/**
 * Инвариант публичного endpoint: DNS обязан вести на ЭТОТ сервер.
 *
 * Что было. Preflight проверял ровно одно: «у HY2XS_DOMAIN есть A-запись».
 * Запись, указывающая на другую машину, эту проверку проходила. После
 * принудительной смены IP провайдером сервер продолжал рапортовать успех, а
 * клиентская ссылка отправляла людей на чужой адрес. Никакой другой шаг это
 * не ловил: smoke проверяет systemd, listeners, auth и конфиг — то есть
 * состояние ЭТОЙ машины, а не то, куда указывает мир.
 *
 * Второй пробел был шире исходной формулировки: проверялся HY2XS_DOMAIN, а в
 * hysteria2:// попадает HY2XS_PUBLIC_HOST. По умолчанию они совпадают, но
 * архитектурно это разные сущности (TLS-домен и публичный endpoint), и
 * проверялся именно не тот.
 *
 * Как определяется «этот сервер». Только локально, через список назначенных
 * интерфейсам адресов. Внешние сервисы определения IP здесь не используются:
 * это добавило бы doctor сетевую зависимость и превратило бы недоступность
 * стороннего сервиса в ложный отказ установки.
 */

export type EndpointProbe = {
  resolve4(hostname: string): Promise<string[]>;
  getLocalPublicIpv4s(): string[];
};

/**
 * Виды проблем публичного endpoint.
 *
 * `resolution` и `resolver_failure` разведены намеренно. Отсутствие A-записи —
 * это ошибка конфигурации, которую чинит оператор в DNS-панели. Недоступный
 * или отвечающий SERVFAIL резолвер — это проблема самой машины, и чинится она
 * в /etc/resolv.conf. Раньше оба случая печатались как «has no A-record»:
 * при сломанном резолвере оператор шёл править DNS-запись, которая на самом
 * деле была на месте.
 *
 * Фатальны оба: устанавливаться с непроверенным публичным endpoint'ом продукт
 * не должен ни в том, ни в другом случае.
 */
export type EndpointProblemKind =
  | "resolution"
  | "resolver_failure"
  | "mismatch"
  | "no_local_address";

export type EndpointProblem = {
  kind: EndpointProblemKind;
  message: string;
};

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/**
 * Диапазоны, которые не могут быть публичным endpoint'ом HY2XS.
 *
 * Список приведён к IANA IPv4 Special-Purpose Address Registry, а не собран по
 * памяти. Раньше в нём не было документационных диапазонов, и 203.0.113.5
 * (TEST-NET-3) считался нормальным публичным адресом сервера: функция
 * называлась «маршрутизируемый публичный IPv4», а отвечала на более слабый
 * вопрос «не приватный ли».
 *
 * Baseline продукта — выделенный сервер с обычным публичным IPv4; NAT и
 * Hysteria Realms описаны в документации как отдельная топология вне baseline.
 */
const NON_PUBLIC_IPV4_RANGES: readonly { cidr: string; description: string }[] = [
  { cidr: "0.0.0.0/8", description: "this network" },
  { cidr: "10.0.0.0/8", description: "private" },
  { cidr: "100.64.0.0/10", description: "CGNAT" },
  { cidr: "127.0.0.0/8", description: "loopback" },
  { cidr: "169.254.0.0/16", description: "link-local" },
  { cidr: "172.16.0.0/12", description: "private" },
  { cidr: "192.0.0.0/24", description: "IETF protocol assignments" },
  { cidr: "192.0.2.0/24", description: "TEST-NET-1 (documentation)" },
  { cidr: "192.88.99.0/24", description: "6to4 relay anycast (deprecated)" },
  { cidr: "192.168.0.0/16", description: "private" },
  { cidr: "198.18.0.0/15", description: "benchmarking" },
  { cidr: "198.51.100.0/24", description: "TEST-NET-2 (documentation)" },
  { cidr: "203.0.113.0/24", description: "TEST-NET-3 (documentation)" },
  { cidr: "224.0.0.0/4", description: "multicast" },
  { cidr: "240.0.0.0/4", description: "reserved" }
];

/** Возвращает описание диапазона, если адрес в него попадает. */
export function nonPublicIpv4Range(value: string): string | null {
  if (!isIpv4Literal(value)) {
    return null;
  }
  const range = NON_PUBLIC_IPV4_RANGES.find((candidate) => inCidr(value, candidate.cidr));
  return range ? `${range.cidr} — ${range.description}` : null;
}

export function isIpv4Literal(value: string): boolean {
  return IPV4_PATTERN.test(value.trim());
}

function ipv4ToUint32(ip: string): number {
  const octets = ip.trim().split(".");
  return (
    ((Number(octets[0]) << 24) >>> 0) +
    (Number(octets[1]) << 16) +
    (Number(octets[2]) << 8) +
    Number(octets[3])
  ) >>> 0;
}

function inCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw] = cidr.split("/");
  const prefix = Number(prefixRaw);
  if (prefix === 0) {
    return true;
  }
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipv4ToUint32(ip) & mask) >>> 0 === (ipv4ToUint32(network) & mask) >>> 0;
}

/** Публичный маршрутизируемый IPv4 — то, чем может быть endpoint сервера. */
export function isRoutablePublicIpv4(value: string): boolean {
  if (!isIpv4Literal(value)) {
    return false;
  }
  return !NON_PUBLIC_IPV4_RANGES.some((range) => inCidr(value, range.cidr));
}

/**
 * Публичные IPv4, фактически назначенные интерфейсам этой машины.
 *
 * Сервер может иметь несколько публичных адресов — это нормально и не должно
 * считаться ошибкой. Достаточно, чтобы DNS указывал на один из них.
 */
export function getLocalPublicIpv4s(): string[] {
  const found = new Set<string>();
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      // Node ≥18 отдаёт family как "IPv4", более старые — как 4.
      const isIpv4 = address.family === "IPv4" || (address.family as unknown as number) === 4;
      if (!isIpv4 || address.internal) {
        continue;
      }
      if (isRoutablePublicIpv4(address.address)) {
        found.add(address.address);
      }
    }
  }
  return [...found].sort();
}

export const defaultEndpointProbe: EndpointProbe = {
  async resolve4(hostname: string): Promise<string[]> {
    const { resolve4 } = await import("node:dns/promises");
    return resolve4(hostname);
  },
  getLocalPublicIpv4s
};

function renderMismatch(label: string, host: string, records: readonly string[], local: readonly string[]): string {
  return [
    `DNS IPv4 mismatch for ${label} ${host}:`,
    `  DNS A records:       ${records.join(", ")}`,
    `  server public IPv4:  ${local.join(", ")}`,
    "",
    "Update the DNS A record before using this server."
  ].join("\n");
}

/**
 * Разрешение имени отделено от сравнения намеренно.
 *
 * Отсутствие A-записи — фатальная проблема при любой политике, а сравнение с
 * локальными адресами политикой управляется. Если бы шаг «резолв» выполнялся
 * только при непустом локальном множестве, то на сервере за NAT с
 * HY2XS_PUBLIC_ENDPOINT_POLICY=off домен без A-записи прошёл бы молча.
 */
/**
 * Коды node:dns, означающие «имя разрешено, но записи нужного типа нет».
 * Всё остальное — отказ самого резолвера, а не ответ про имя.
 */
const NO_RECORD_DNS_CODES = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

function dnsErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
  }
  return "";
}

function renderResolverFailure(label: string, host: string, code: string): string {
  return [
    `${label}: DNS resolver failed for ${host}${code ? ` (${code})` : ""}.`,
    "Это отказ резолвера на самой машине, а не отсутствие DNS-записи:",
    "проверьте /etc/resolv.conf и доступность указанных в нём серверов.",
    "HY2XS_PUBLIC_ENDPOINT_POLICY этот случай не ослабляет — без ответа",
    "резолвера проверить публичный endpoint невозможно."
  ].join("\n");
}

async function resolveHost(
  label: string,
  host: string,
  probe: EndpointProbe
): Promise<{ records: string[]; problems: EndpointProblem[] }> {
  if (isIpv4Literal(host)) {
    const reservedRange = nonPublicIpv4Range(host);
    if (reservedRange) {
      return {
        records: [host],
        problems: [
          {
            kind: "mismatch",
            message: `${label} ${host} is not a routable public IPv4 address (${reservedRange})`
          }
        ]
      };
    }
    return { records: [host], problems: [] };
  }

  let records: string[] = [];
  try {
    records = await probe.resolve4(host);
  } catch (error) {
    const code = dnsErrorCode(error);
    if (!NO_RECORD_DNS_CODES.has(code)) {
      return {
        records: [],
        problems: [{ kind: "resolver_failure", message: renderResolverFailure(label, host, code) }]
      };
    }
    return {
      records: [],
      problems: [{ kind: "resolution", message: `${label} has no A-record: ${host}` }]
    };
  }
  if (records.length === 0) {
    return {
      records: [],
      problems: [{ kind: "resolution", message: `${label} has no A-record: ${host}` }]
    };
  }
  return { records, problems: [] };
}

/**
 * Собирает все расхождения публичного endpoint. Ничего не бросает: решение,
 * что считать фатальным, принимает вызывающий по HY2XS_PUBLIC_ENDPOINT_POLICY.
 */
export async function checkPublicEndpoint(
  config: RuntimeConfig,
  probe: EndpointProbe = defaultEndpointProbe
): Promise<EndpointProblem[]> {
  const local = probe.getLocalPublicIpv4s();
  const problems: EndpointProblem[] = [];

  // HY2XS_DOMAIN — это TLS/ACME-домен. Он проверяется отдельно от публичного
  // endpoint'а, потому что может от него отличаться, и ACME-челлендж придёт
  // именно на него.
  const hosts: [string, string][] = [["HY2XS_PUBLIC_HOST", config.publicHost]];
  if (config.domain && config.domain !== config.publicHost) {
    hosts.push(["HY2XS_DOMAIN", config.domain]);
  }

  const resolved: { label: string; host: string; records: string[] }[] = [];
  for (const [label, host] of hosts) {
    const outcome = await resolveHost(label, host, probe);
    problems.push(...outcome.problems);
    if (outcome.problems.length === 0) {
      resolved.push({ label, host, records: outcome.records });
    }
  }

  if (local.length === 0) {
    // Сравнивать не с чем. Один внятный диагноз лучше, чем каскад одинаковых
    // сообщений об одном и том же по каждому имени.
    problems.push({
      kind: "no_local_address",
      message: [
        "На сервере не найдено ни одного публичного маршрутизируемого IPv4.",
        "HY2XS рассчитан на выделенный сервер с обычным публичным IPv4;",
        "NAT и Hysteria Realms — отдельная топология вне baseline.",
        "Если это осознанная конфигурация, задайте HY2XS_PUBLIC_ENDPOINT_POLICY=warn."
      ].join("\n")
    });
    return problems;
  }

  // Требуется, чтобы КАЖДАЯ A-запись вела на этот сервер. Лишний адрес рядом
  // с правильным — это второй, чужой backend за тем же именем: для
  // single-host профиля HY2XS это не балансировка, а ошибка конфигурации DNS,
  // при которой часть клиентов попадёт не туда.
  for (const entry of resolved) {
    const foreign = entry.records.filter((record) => !local.includes(record));
    if (foreign.length > 0) {
      problems.push({
        kind: "mismatch",
        message: renderMismatch(entry.label, entry.host, entry.records, local)
      });
    }
  }

  return problems;
}
