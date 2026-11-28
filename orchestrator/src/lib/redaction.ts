/**
 * Вырезание секретов из артефактов, которые покидают сервер
 * (diagnostics-бандл, `redact-config`).
 *
 * Почему структурно, а не regex по строкам: `auth:` в серверном конфиге — это
 * заголовок mapping'а. Правило вида `auth:\s*(.*)` подставляло маркер в пустое
 * место и оставляло нетронутым вложенный
 * `http.url: …?access_token=<секрет>`, то есть бандл уносил
 * machine token наружу. Значение может быть где угодно в дереве, поэтому
 * обходить нужно дерево.
 */

export const REDACTED = "<redacted>";

/**
 * ENV-флаги, чьи имена похожи на секрет, но значения являются диагностически
 * полезным публичным состоянием. Исключения здесь только точные: общий
 * детектор секретов нельзя ослаблять совпадением по префиксу или суффиксу.
 */
const NON_SECRET_ENV_KEYS = new Set(["HY2XS_FORCE_PASSWORD_CHANGE"]);

/** Сохранённый контракт прежнего ENV-детектора, но применённый после разбора key. */
const ENV_SECRET_KEY_PATTERN =
  /(PASSWORD|PASSWD|PASSPHRASE|PASS|SECRET|TOKEN|CREDENTIAL|APIKEY|AUTHORIZATION|COOKIE|BEARER|SIGNATURE)/;

/**
 * Маркеры имён полей. Список покрывает известные секреты HY2XS/Hysteria и
 * типовые имена, под которыми секрет может появиться в будущем upstream-поле.
 * Гарантия формулируется именно так: known secrets + secret-shaped unknown
 * fields, без обещания «любой будущий секрет».
 */
export const SECRET_KEY_MARKERS: readonly string[] = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "token",
  "credential",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "accesskey",
  "access_key",
  "secretkey",
  "secret_key",
  "authorization",
  "cookie",
  "bearer",
  "signature",
];

/** Узлы, где секретом являются все значения карты, а не имя ключа. */
const SECRET_MAP_PATHS: readonly string[] = [
  "auth.userpass",
  "acme.dns.config",
];

export function isSecretKey(key: string): boolean {
  const lowered = key.toLowerCase();
  return SECRET_KEY_MARKERS.some((marker) => lowered.includes(marker));
}

function isSecretMapPath(path: readonly string[]): boolean {
  return SECRET_MAP_PATHS.includes(path.join("."));
}

/**
 * Убирает из URL встроенные учётные данные и секретные query-параметры,
 * сохраняя остальную часть адреса читаемой: в диагностике важно видеть
 * host/port/path, но не токен.
 *
 * Маркер внутри query приходит percent-encoded (`%3Credacted%3E`) — результат
 * обязан остаться валидным URL. Go-санитайзер админки ведёт себя так же.
 */
export function sanitizeUrlValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.includes("://")) {
    return raw;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return raw;
  }

  if (parsed.username || parsed.password) {
    parsed.username = REDACTED;
    parsed.password = "";
  }

  for (const key of [...parsed.searchParams.keys()]) {
    if (isSecretKey(key)) {
      parsed.searchParams.set(key, REDACTED);
    }
  }

  return parsed.toString();
}

function redactValueDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactValueDeep(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>
    )) {
      out[key] = redactValueDeep(child);
    }
    return out;
  }
  if (value === null || value === undefined) {
    return value;
  }
  return REDACTED;
}

function redactNode(value: unknown, path: readonly string[]): unknown {
  if (Array.isArray(value)) {
    // Индекс не попадает в путь: правила формулируются по именам полей.
    return value.map((item) => redactNode(item, path));
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (isSecretMapPath(path)) {
      return redactValueDeep(record);
    }

    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(record)) {
      if (isSecretKey(key)) {
        out[key] = redactValueDeep(child);
        continue;
      }
      // Фильтра по имени ключа здесь нет намеренно: URL-значение проверяется
      // по самому значению, а не по тому, назвали ли поле `url`.
      out[key] = redactNode(child, [...path, key]);
    }
    return out;
  }

  if (typeof value === "string") {
    // Секрет может лежать в URL и без «говорящего» имени ключа.
    return sanitizeUrlValue(value);
  }

  return value;
}

export function redactKeyValueSecrets(content: string): string {
  return content.replace(
    /^([A-Z0-9_]+)=(.*?)(\r?)$/gm,
    (line, key: string, value: string, eol: string) => {
      const isKnownBoolean =
        NON_SECRET_ENV_KEYS.has(key) && /^(?:true|false)$/.test(value);
      if (isKnownBoolean || !ENV_SECRET_KEY_PATTERN.test(key)) {
        return line;
      }
      return `${key}=${REDACTED}${eol}`;
    }
  );
}

/**
 * Помимо ключей-секретов режет секреты внутри URL-значений: в
 * post-install.env `HY2_AUTH_URL` несёт `access_token=<секрет>`, а его имя
 * ни под один key-маркер не подходит.
 */
export function redactEnv(content: string): string {
  return redactKeyValueSecrets(content)
    .split(/\r?\n/)
    .map((line) => {
      const separator = line.indexOf("=");
      if (line.startsWith("#") || separator < 1) {
        return line;
      }
      const key = line.slice(0, separator + 1);
      const value = line.slice(separator + 1);
      if (!value.includes("://")) {
        return line;
      }
      return `${key}${sanitizeUrlValue(value)}`;
    })
    .join("\n");
}

/**
 * Санитайз свободного текста: журналы systemd/journald, вывод `systemctl status`.
 *
 * У журнала нет структуры, поэтому правил ровно два и оба консервативные:
 * всё, что разбирается как URL, проходит через sanitizeUrlValue, и отдельно
 * ловятся пары `имя=значение` с секретоподобным именем вне URL.
 *
 * Без этого прохода diagnostics-бандл оставался каналом утечки: env и YAML в
 * нём редактируются, а journal-admin.log и journal-hysteria.log копировались
 * как есть. Пока админка логировала RequestURI, в journal-admin.log лежал
 * machine token, и бандл уносил его наружу вместе со всем остальным.
 * Правило синхронизировано с SanitizeLogText в apps/service/log_sanitize.go.
 */
const LOG_URL_PATTERN = /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s"'<>`]+/g;
const LOG_SECRET_ASSIGNMENT_PATTERN =
  /([A-Za-z0-9_-]*(?:access_token|token|secret|password|passwd|passphrase|credential|api_?key|authorization|signature)[A-Za-z0-9_-]*)\s*([=:])\s*([^\s&,;"'<>`]+)/gi;

const ENCODED_REDACTED = "%3Credacted%3E";

function splitTrailingPunctuation(value: string): [string, string] {
  let end = value.length;
  while (end > 0 && ".,;:)]}!?".includes(value[end - 1] as string)) {
    end -= 1;
  }
  return [value.slice(0, end), value.slice(end)];
}

export function redactLogText(content: string): string {
  if (!content) {
    return content;
  }

  const withSafeUrls = content.replace(LOG_URL_PATTERN, (match) => {
    const [body, trailing] = splitTrailingPunctuation(match);
    return `${sanitizeUrlValue(body)}${trailing}`;
  });

  return withSafeUrls.replace(
    LOG_SECRET_ASSIGNMENT_PATTERN,
    (match, key: string, separator: string, rawValue: string) => {
      const [value, trailing] = splitTrailingPunctuation(rawValue);
      if (
        value === REDACTED ||
        value.toLowerCase() === ENCODED_REDACTED.toLowerCase()
      ) {
        return match;
      }
      const rendered = separator === ":" ? ": " : "=";
      return `${key}${rendered}${REDACTED}${trailing}`;
    }
  );
}

/**
 * Резервный построчный проход на случай, если документ не разбирается как
 * YAML. Диагностика не должна падать, но и утекать не должна, поэтому здесь
 * правила намеренно грубее: строка с секретным ключом вырезается целиком.
 */
export function redactYamlFallback(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => {
      const match = /^(\s*)([A-Za-z0-9_.-]+)(\s*:\s*)(.*)$/.exec(line);
      if (!match) {
        return line.includes("://") ? sanitizeUrlValue(line) : line;
      }
      const [, indent, key, separator, value] = match;
      if (value.trim() === "") {
        return line;
      }
      if (isSecretKey(key)) {
        return `${indent}${key}${separator}"${REDACTED}"`;
      }
      if (value.includes("://")) {
        return `${indent}${key}${separator}${sanitizeUrlValue(value)}`;
      }
      return line;
    })
    .join("\n");
}

export function redactYaml(content: string): string {
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(content);
  } catch {
    return redactYamlFallback(content);
  }

  if (parsed === null || parsed === undefined) {
    return content;
  }

  try {
    return Bun.YAML.stringify(redactNode(parsed, []));
  } catch {
    return redactYamlFallback(content);
  }
}
