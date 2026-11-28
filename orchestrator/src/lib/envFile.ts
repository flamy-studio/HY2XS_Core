/**
 * Формат файлов `KEY=VALUE`, которые продукт пишет и читает: /etc/hy2xs/hy2xs.env
 * и /etc/hy2xs/bootstrap-admin.secret.
 *
 * Зачем этот модуль существует. У hy2xs.env ДВА читателя, и один из них не наш:
 * файл объявлен `EnvironmentFile=` в юните hy2xs-admin, то есть его разбирает
 * systemd. Пока оркестратор писал значения интерполяцией
 *
 *	`HY2XS_ADMIN_INITIAL_PASSWORD=${config.adminInitialPassword}`
 *
 * а читал их построчным `split("=")` с `trim()`, форматом это не являлось —
 * это было совпадение поведения на значениях, у которых нет ни пробелов по
 * краям, ни кавычек, ни обратных слешей. Продукт при этом ОБЕЩАЕТ оператору,
 * что набор символов пароля не ограничен, а пробел по краям — часть значения.
 * Обещание не выполнялось ни одним из двух читателей:
 *
 *   - systemd у НЕ закавыченного значения срезает пробелы по краям и трактует
 *     `\` как escape (src/basic/env-file.c, состояние VALUE);
 *   - собственный парсер срезал пробелы своим `trim()`.
 *
 * То есть пароль с краевым пробелом терялся ещё до запуска админки, а пароль с
 * обратным слешем приезжал изменённым.
 *
 * Поэтому здесь ровно две функции, и они обратны друг другу:
 *
 *   parseEnvFile        — разбор по правилам systemd;
 *   formatEnvAssignment — запись, которую systemd разберёт обратно побайтово.
 *
 * Правила разбора не выдуманы и не выведены из документации: они повторяют
 * конечный автомат `parse_env_file_internal` из systemd/src/basic/env-file.c.
 * Существенны четыре его свойства:
 *
 *   1. у НЕ закавыченного значения срезаются пробелы в конце, `\` уводит в
 *      escape, `\<перевод строки>` склеивает строки;
 *   2. в одинарных кавычках всё literal до закрывающей кавычки — escape там
 *      НЕТ (это отличие от sh);
 *   3. в двойных кавычках `\` уводит в escape, и escape «разворачивается»
 *      только для SHELL_NEED_ESCAPE — то есть для `"`, `\`, `` ` `` и `$`;
 *      для любого другого символа обратный слеш СОХРАНЯЕТСЯ вместе с ним;
 *   4. подстановки переменных в env-файле нет вовсе: `$` внутри значения —
 *      обычный символ.
 *
 * Из (3) и (4) следует кодирование, которое переживает любое издание systemd:
 * двойные кавычки и экранирование ТОЛЬКО `\` и `"`. Оба входят в
 * SHELL_NEED_ESCAPE, поэтому разворачиваются одинаково и в действующем
 * издании, и в тех, где escape в двойных кавычках снимался безусловно.
 */

/** Символы, которые systemd считает границей строки. */
const NEWLINE = "\n\r";
/** Символы, которые systemd считает пробельными. */
const WHITESPACE = " \t\n\r";
/** Начало комментария — только в позиции, где ожидается имя переменной. */
const COMMENTS = "#;";
/**
 * SHELL_NEED_ESCAPE из systemd: внутри двойных кавычек обратный слеш перед этими
 * символами снимается, перед любым другим — сохраняется.
 */
const SHELL_NEED_ESCAPE = '"\\`$';

type State =
  | "PRE_KEY"
  | "KEY"
  | "PRE_VALUE"
  | "VALUE"
  | "VALUE_ESCAPE"
  | "SINGLE_QUOTE_VALUE"
  | "DOUBLE_QUOTE_VALUE"
  | "DOUBLE_QUOTE_VALUE_ESCAPE"
  | "COMMENT"
  | "COMMENT_ESCAPE";

/**
 * Разбирает содержимое env-файла ровно так, как это делает systemd.
 *
 * Расхождений с upstream ровно два, оба намеренные и оба FAIL-CLOSED:
 *
 *   1. строка без `=` — ОШИБКА, а не пропуск. systemd такую строку молча
 *      отбрасывает; молчаливая потеря строки из /etc/hy2xs/hy2xs.env означала
 *      бы установку с настройкой, которую оператор задал, а продукт не увидел;
 *   2. незакрытая кавычка или escape в конце файла — ОШИБКА. systemd в
 *      состояниях VALUE_ESCAPE / SINGLE_QUOTE_VALUE / DOUBLE_QUOTE_VALUE
 *      принимает на EOF то, что успел накопить; для конфигурации, от которой
 *      зависит доступ в панель, «что успели накопить» — не ответ.
 *
 * Оба расхождения останавливают операцию там, где её можно починить, вместо
 * того чтобы применить не то, что написано в файле.
 */
export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};

  let state: State = "PRE_KEY";
  let key = "";
  let value = "";
  let lastKeyWhitespace = -1;
  let lastValueWhitespace = -1;
  let line = 1;

  const flush = (stripValueWhitespace: boolean): void => {
    const name = lastKeyWhitespace < 0 ? key : key.slice(0, lastKeyWhitespace);
    const raw =
      stripValueWhitespace && lastValueWhitespace >= 0
        ? value.slice(0, lastValueWhitespace)
        : value;
    if (name !== "") {
      result[name] = raw;
    }
    key = "";
    value = "";
    lastKeyWhitespace = -1;
    lastValueWhitespace = -1;
  };

  for (const c of content) {
    switch (state) {
      case "PRE_KEY":
        if (COMMENTS.includes(c)) {
          state = "COMMENT";
        } else if (!WHITESPACE.includes(c)) {
          state = "KEY";
          lastKeyWhitespace = -1;
          key += c;
        }
        break;

      case "KEY":
        if (NEWLINE.includes(c)) {
          // Имя без `=`. systemd молча отбрасывает такую строку; мы называем её.
          throw new Error(`invalid env line ${line}: ${key.trim()}`);
        } else if (c === "=") {
          state = "PRE_VALUE";
          lastValueWhitespace = -1;
        } else {
          if (!WHITESPACE.includes(c)) {
            lastKeyWhitespace = -1;
          } else if (lastKeyWhitespace < 0) {
            lastKeyWhitespace = key.length;
          }
          key += c;
        }
        break;

      case "PRE_VALUE":
        if (NEWLINE.includes(c)) {
          state = "PRE_KEY";
          line += 1;
          flush(false);
        } else if (c === "'") {
          state = "SINGLE_QUOTE_VALUE";
        } else if (c === '"') {
          state = "DOUBLE_QUOTE_VALUE";
        } else if (c === "\\") {
          state = "VALUE_ESCAPE";
        } else if (!WHITESPACE.includes(c)) {
          state = "VALUE";
          value += c;
        }
        break;

      case "VALUE":
        if (NEWLINE.includes(c)) {
          state = "PRE_KEY";
          line += 1;
          flush(true);
        } else if (c === "\\") {
          state = "VALUE_ESCAPE";
          lastValueWhitespace = -1;
        } else {
          if (!WHITESPACE.includes(c)) {
            lastValueWhitespace = -1;
          } else if (lastValueWhitespace < 0) {
            lastValueWhitespace = value.length;
          }
          value += c;
        }
        break;

      case "VALUE_ESCAPE":
        state = "VALUE";
        // Экранированный перевод строки — склейка строк, и он съедается целиком.
        if (!NEWLINE.includes(c)) {
          value += c;
        } else {
          line += 1;
        }
        break;

      case "SINGLE_QUOTE_VALUE":
        // Escape внутри одинарных кавычек НЕТ: всё до закрывающей кавычки
        // приезжает как есть. Это отличие от sh, и именно поэтому кодирование
        // ниже использует двойные кавычки — в одинарных нельзя записать сам
        // апостроф.
        if (c === "'") {
          state = "PRE_VALUE";
        } else {
          if (NEWLINE.includes(c)) {
            line += 1;
          }
          value += c;
        }
        break;

      case "DOUBLE_QUOTE_VALUE":
        if (c === '"') {
          state = "PRE_VALUE";
        } else if (c === "\\") {
          state = "DOUBLE_QUOTE_VALUE_ESCAPE";
        } else {
          if (NEWLINE.includes(c)) {
            line += 1;
          }
          value += c;
        }
        break;

      case "DOUBLE_QUOTE_VALUE_ESCAPE":
        state = "DOUBLE_QUOTE_VALUE";
        if (SHELL_NEED_ESCAPE.includes(c)) {
          value += c;
        } else if (c !== "\n") {
          // Обратный слеш СОХРАНЯЕТСЯ вместе с символом — «как делает
          // настоящий shell», по формулировке самого systemd.
          //
          // Условие здесь `c !== "\n"`, а НЕ проверка на любой перевод строки.
          // Это не описка upstream и не описка порта: в состоянии VALUE_ESCAPE
          // systemd пишет `!strchr(NEWLINE, c)` и съедает и LF, и CR, а здесь —
          // `c != '\n'`, то есть `\<CR>` даёт `\` + CR. Порт обязан повторять
          // это буквально: иначе значение с `\<CR>` мы прочитали бы иначе, чем
          // тот, для кого файл в конечном счёте написан.
          value += "\\" + c;
        } else {
          line += 1;
        }
        break;

      case "COMMENT":
        if (c === "\\") {
          state = "COMMENT_ESCAPE";
        } else if (NEWLINE.includes(c)) {
          state = "PRE_KEY";
          line += 1;
        }
        break;

      case "COMMENT_ESCAPE":
        state = "COMMENT";
        if (NEWLINE.includes(c)) {
          line += 1;
        }
        break;
    }
  }

  // Хвост без перевода строки на конце файла.
  switch (state) {
    case "KEY":
      throw new Error(`invalid env line ${line}: ${key.trim()}`);
    case "PRE_VALUE":
      flush(false);
      break;
    case "VALUE":
      flush(true);
      break;
    case "VALUE_ESCAPE":
    case "SINGLE_QUOTE_VALUE":
    case "DOUBLE_QUOTE_VALUE":
    case "DOUBLE_QUOTE_VALUE_ESCAPE":
      // Незакрытая кавычка — испорченный файл, а не значение до конца файла.
      // systemd в этом месте отдаёт то, что успел накопить; для конфигурации,
      // от которой зависит доступ в панель, «что успели накопить» — не ответ.
      throw new Error(`unterminated env value for ${key.trim()}`);
    default:
      break;
  }

  return result;
}

/**
 * Значения, которые можно записать без кавычек.
 *
 * Набор намеренно узкий и не выведен из правил systemd: цель — чтобы уже
 * существующие строки файла (пути, порты, домены, `50 mbps`, base64url-секреты)
 * остались побайтово прежними, а всё хоть сколько-нибудь необычное уезжало в
 * кавычки. Одиночные пробелы ВНУТРИ значения разрешены, по краям — нет: именно
 * краевые systemd и срезает.
 */
const UNQUOTED_SAFE_VALUE = /^[A-Za-z0-9_\-.\/:@,=+%]+(?: [A-Za-z0-9_\-.\/:@,=+%]+)*$/;

/** Печатает код символа так, как его принято называть в отчётах об ошибке. */
function describeCodePoint(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Документированный домен значений EnvironmentFile.
 *
 * Это чужое множество, а не наша политика, и оно проверяется отдельно именно
 * поэтому: нарушение здесь — не «некрасивое значение», а НЕзагруженный файл
 * окружения и, следовательно, юнит, который не стартует.
 *
 * Публичная документация systemd дополнительно запрещает U+FEFF. Реализация
 * v257.13 по ошибке пропускает его из-за маски в `unichar_is_valid`; HY2XS
 * следует документированному контракту, а не случайному расхождению одной
 * версии реализации. Перед тем как принять пару, systemd прогоняет ключ и значение через
 * `utf8_is_valid` (src/basic/env-file.c, `check_utf8ness_and_warn`), и отказ там
 * возвращает `-EINVAL`. `utf8_is_valid` отвергает встроенный NUL и всё, что не
 * является Unicode scalar value, а `unichar_is_valid` (src/basic/utf8.c) сверх
 * того отвергает:
 *
 *   U+D800..U+DFFF          суррогаты
 *   U+FDD0..U+FDEF          noncharacters
 *   (cp & 0xFFFE) === 0xFFFE — U+FFFE, U+FFFF, U+1FFFE, … U+10FFFF
 *
 * Одиночные суррогаты проверяются ОТДЕЛЬНО и по своей причине. Строка
 * JavaScript — это последовательность единиц UTF-16, и она вправе содержать
 * непарный суррогат; `TextEncoder` при кодировании молча заменит его на U+FFFD.
 * То есть без этой проверки отказа не было бы вовсе — было бы тихое ИЗМЕНЕНИЕ
 * секрета по дороге в файл.
 *
 * Продуктовых ограничений здесь нет: управляющие символы формат несёт, и
 * запрещает их контракт учётных данных, а не транспорт.
 */
export function isEnvTransportable(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code === 0 || code === 0xfeff) {
      return false;
    }
    if (code >= 0xd800 && code <= 0xdfff) {
      return false;
    }
    if (code >= 0xfdd0 && code <= 0xfdef) {
      return false;
    }
    if ((code & 0xfffe) === 0xfffe) {
      return false;
    }
  }
  return true;
}

/**
 * Проверяет, что значение вообще представимо в этом формате, и называет
 * причину.
 *
 * Раньше здесь проверялись только C0 и DEL, а сообщение утверждало, что формат
 * «управляющих символов не несёт». Оба утверждения были неверны: управляющие
 * символы формат несёт (их запрещает продуктовая политика), а НЕ несёт он
 * noncharacters и суррогаты — ровно то, чего проверка не знала. Значение вроде
 * `abcde﷐` проходило все двери HY2XS, попадало в /etc/hy2xs/hy2xs.env, и
 * админка после этого не стартовала.
 *
 * Отказ здесь громкий намеренно: молчаливая потеря или подмена части секрета
 * означала бы установку, после которой невозможно войти, и причину, которой
 * негде увидеться.
 */
export function assertEnvTransportable(name: string, value: string): string {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (isEnvTransportable(character)) {
      continue;
    }
    throw new Error(
      `${name} contains ${describeCodePoint(code)}, which is forbidden by the documented systemd ` +
        `EnvironmentFile contract: значение обязано быть валидным UTF-8 из Unicode scalar values, ` +
        `без NUL, U+FEFF, суррогатов и noncharacters (U+FDD0..U+FDEF и *FFFE/*FFFF). ` +
        `Файл окружения с таким значением не загрузится, и юнит не стартует.`
    );
  }
  return value;
}

/**
 * Собирает строку `KEY=VALUE`, которую systemd разберёт обратно побайтово.
 *
 * Кавычки ставятся только когда они нужны, и это не косметика: пока запись
 * остаётся прежней для обычных значений, релизные гейты и инструкции оператора,
 * ищущие строку `grep '^HY2XS_UI_PORT=8080$'`, продолжают работать, а изменение
 * формата видно ровно там, где оно что-то чинит.
 */
export function formatEnvAssignment(key: string, value: string): string {
  assertEnvTransportable(key, value);

  if (value === "" || UNQUOTED_SAFE_VALUE.test(value)) {
    return `${key}=${value}`;
  }

  // Экранируются ТОЛЬКО `\` и `"`. Оба входят в SHELL_NEED_ESCAPE, поэтому
  // разворачиваются обратно одинаково во всех изданиях systemd. Backtick и `$`
  // внутри двойных кавычек — обычные символы: подстановки в env-файле нет.
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `${key}="${escaped}"`;
}

/** Готовый файл из пар, каждая — через formatEnvAssignment. */
export function renderEnvFile(entries: readonly (readonly [string, string])[]): string {
  return `${entries.map(([key, value]) => formatEnvAssignment(key, value)).join("\n")}\n`;
}
