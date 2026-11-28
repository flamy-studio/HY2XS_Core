/**
 * Запуск подпроцессов.
 *
 * API намеренно разделён по namespace'у: read-only и мутирующий. Это не
 * стилистика, а часть контракта PHASE 0.
 *
 * Guard из lib/guard умеет останавливать только то, что через него проходит.
 * Пока существовал один универсальный раннер, под которым одинаково жили
 * "ss -ltn" и "useradd", инвариант «PHASE 0 ничего не пишет» держался
 * исключительно на внимательности автора правки: любой новый вызов с
 * мутирующей командой обходил guard молча.
 *
 * Поэтому здесь нет универсального раннера. Есть два набора:
 *
 *   runReadOnly / runReadOnlySecret / runReadOnlyArgv
 *     наблюдение за системой. Guard не трогает — они разрешены в любой фазе.
 *
 *   runMutating / runMutatingVisible / runMutatingHidden / runMutatingRaw /
 *   runMutatingStatus / runMutatingArgv
 *     всё, что может изменить хост. Каждый спрашивает разрешения у guard'а.
 *
 * Выбор набора — сознательное решение на месте вызова, а не умолчание.
 *
 * Внутри каждого набора есть две ФОРМЫ, и различие между ними тоже
 * содержательное. Tagged template собирает строку для `sh -c`: аргументы
 * проходят через shellQuote, а сама команда остаётся shell-строкой, поэтому
 * ей доступны конвейеры и перенаправления. Форма `*Argv` shell не запускает
 * вовсе: argv уходит в exec как есть.
 *
 * Вторая форма появилась не ради экономии процесса. Команда, собранная
 * интерполяцией, существует только в момент запуска, и её контракт («у
 * транзиентного таймера заданы именно эти свойства») проверяется грепом по
 * исходнику. Готовый argv строит чистая функция, и тот же контракт становится
 * обычным тестом на значение.
 */

import { assertMutationAllowed } from "./guard";
import { decodeUtf8Lossy } from "./fs";
import { info } from "./log";

function shellQuote(value: unknown): string {
  const text = String(value);
  if (text.length === 0) {
    return "''";
  }
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function renderCommand(strings: TemplateStringsArray, values: unknown[]): string {
  let command = "";
  for (let i = 0; i < strings.length; i += 1) {
    command += strings[i];
    if (i < values.length) {
      command += shellQuote(values[i]);
    }
  }
  return command;
}

async function capture(rendered: string, includeCommandInError: boolean): Promise<string> {
  const process = Bun.spawn(["sh", "-c", rendered], {
    stdout: "pipe",
    stderr: "pipe"
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited
  ]);
  if (exitCode !== 0) {
    throw new Error(
      includeCommandInError
        ? `command failed (${exitCode}): ${rendered}\n${stderr.trim()}`
        : `command failed (${exitCode}): ${stderr.trim()}`
    );
  }
  return stdout.trim();
}

/**
 * Наблюдение за системой: вывод возвращается вызывающему, хост не меняется.
 * Команда попадает в текст ошибки — она не содержит секретов по построению.
 */
export async function runReadOnly(command: TemplateStringsArray, ...args: unknown[]): Promise<string> {
  return capture(renderCommand(command, args), true);
}

/**
 * То же, но команда НЕ попадает в текст ошибки: аргументы несут секреты
 * (machine token, пароль пира), а сообщение уходит в логи и диагностику.
 */
export async function runReadOnlySecret(command: TemplateStringsArray, ...args: unknown[]): Promise<string> {
  return capture(renderCommand(command, args), false);
}

function describeArgv(argv: string[]): string {
  return argv.join(" ");
}

function assertArgv(argv: string[], runner: string): void {
  if (argv.length === 0) {
    throw new Error(`${runner}: argv is empty`);
  }
}

/**
 * Наблюдение готовым argv, без shell.
 *
 * Нужно там, где список аргументов вычисляется (набор `--property=` зависит от
 * того, что именно спрашивают у юнита). Собирать такой список интерполяцией в
 * shell-строку означало бы либо потерять квотирование, либо склеить весь набор
 * в один аргумент.
 */
export async function runReadOnlyArgv(argv: string[]): Promise<string> {
  assertArgv(argv, "runReadOnlyArgv");
  const subprocess = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
    subprocess.exited
  ]);
  if (exitCode !== 0) {
    throw new Error(`command failed (${exitCode}): ${describeArgv(argv)}\n${stderr.trim()}`);
  }
  return stdout.trim();
}

/** Мутация с захватом вывода (`mktemp -d`, `install -d`, ...). */
export async function runMutating(command: TemplateStringsArray, ...args: unknown[]): Promise<string> {
  const rendered = renderCommand(command, args);
  assertMutationAllowed(`runMutating(${rendered})`);
  return capture(rendered, true);
}

/** Мутация с эхом команды в лог и прямым выводом подпроцесса. */
export async function runMutatingVisible(command: TemplateStringsArray, ...args: unknown[]): Promise<void> {
  const rendered = renderCommand(command, args);
  assertMutationAllowed(`runMutatingVisible(${rendered})`);
  info(`running: ${rendered}`);
  const process = Bun.spawn(["sh", "-c", rendered], {
    stdout: "inherit",
    stderr: "inherit"
  });
  const exitCode = await process.exited;
  if (exitCode !== 0) {
    throw new Error(`command failed (${exitCode}): ${rendered}`);
  }
}

/**
 * Мутация готовым argv, без shell.
 *
 * Существует ради команд, у которых важен ТОЧНЫЙ набор аргументов, а не удобство
 * записи. Канонический пример — взведение транзиентного guard'а: у него есть
 * контракт («заданы `RemainAfterElapse` и `AccuracySec`»), от которого зависит
 * поведение барьера покоя и обещанное оператору окно отката.
 *
 * Пока команда собиралась интерполяцией в shell-строку, этот контракт нельзя
 * было проверить иначе как грепом по исходнику: значения существовали только
 * внутри вызова. Чистая функция, возвращающая argv, делает его обычным
 * значением, а отсутствие shell заодно убирает вопрос о квотировании из команды,
 * которая создаёт systemd-юнит с именем из данных операции.
 */
export async function runMutatingArgv(argv: string[]): Promise<void> {
  assertArgv(argv, "runMutatingArgv");
  const rendered = describeArgv(argv);
  assertMutationAllowed(`runMutatingArgv(${rendered})`);
  info(`running: ${rendered}`);
  const subprocess = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit" });
  const exitCode = await subprocess.exited;
  if (exitCode !== 0) {
    throw new Error(`command failed (${exitCode}): ${rendered}`);
  }
}

/** Мутация многострочным скриптом (`sh -eu -c`). */
export async function runMutatingRaw(command: string): Promise<void> {
  assertMutationAllowed("runMutatingRaw(...)");
  info(`running script:\n${command}`);
  const process = Bun.spawn(["sh", "-eu", "-c", command], {
    stdout: "inherit",
    stderr: "inherit"
  });
  const exitCode = await process.exited;
  if (exitCode !== 0) {
    throw new Error(`script failed (${exitCode})`);
  }
}

export type MutationResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  stdoutTruncated?: boolean;
  stderrTruncated?: boolean;
};

async function readDiagnosticPipe(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<{ text: string; truncated: boolean }> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let captured = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      const remaining = maxBytes - captured;
      if (remaining > 0) {
        // slice, а не subarray: иначе маленький сохранённый view удерживает в
        // памяти весь большой backing buffer и формально обходит лимит.
        const chunk = value.byteLength <= remaining ? value : value.slice(0, remaining);
        chunks.push(chunk);
        captured += chunk.byteLength;
      }
      if (value.byteLength > remaining) {
        truncated = true;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(captured);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: decodeUtf8Lossy(bytes), truncated };
}

/**
 * Наблюдение готовым argv с сохранением ненулевого кода возврата.
 * Диагностический вывод декодируется lossy намеренно; конфигурационные файлы
 * всегда проходят через строгий readText.
 */
export async function runReadOnlyArgvStatus(
  argv: string[],
  maxOutputBytes = 8 * 1024 * 1024
): Promise<MutationResult> {
  assertArgv(argv, "runReadOnlyArgvStatus");
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1) {
    throw new Error("runReadOnlyArgvStatus: maxOutputBytes must be a positive integer");
  }
  const subprocess = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    readDiagnosticPipe(subprocess.stdout, maxOutputBytes),
    readDiagnosticPipe(subprocess.stderr, maxOutputBytes),
    subprocess.exited
  ]);
  return {
    exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    stdoutTruncated: stdout.truncated,
    stderrTruncated: stderr.truncated
  };
}

/**
 * Мутация, которая ВОЗВРАЩАЕТ код возврата вместо броска.
 *
 * Существует ровно ради одного класса команд: тех, у которых ненулевой код —
 * законный исход, а не отказ. Канонический пример — остановка транзиентного
 * юнита: `systemctl stop hy2xs-fw-rollback-<op>.timer` возвращает 5 («unit not
 * loaded»), если таймер уже отработал и был убран systemd, и это ровно то же
 * наблюдаемое состояние, что и успешная остановка.
 *
 * Раньше такие места писались как `systemctl stop ... || true`. Разница
 * принципиальная: `|| true` стирает ВСЕ коды возврата, включая настоящий отказ,
 * и вызывающий не может отличить «юнита уже нет» от «остановить не удалось».
 * Именно из-за этого снятие rollback guard рапортовало об успехе, ничего не
 * сняв.
 *
 * Контракт раннера: он ничего не решает сам. Решение — «этот код возврата
 * допустим» или «состояние надо доказать отдельно» — принимает вызывающий,
 * на месте, где известен смысл команды.
 */
export async function runMutatingStatus(
  command: TemplateStringsArray,
  ...args: unknown[]
): Promise<MutationResult> {
  const rendered = renderCommand(command, args);
  assertMutationAllowed(`runMutatingStatus(${rendered})`);
  info(`running: ${rendered}`);
  const process = Bun.spawn(["sh", "-c", rendered], {
    stdout: "pipe",
    stderr: "pipe"
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited
  ]);
  return { exitCode, stdout, stderr };
}

/** Мутация без эха команды: аргументы могут содержать секреты. */
export async function runMutatingHidden(command: TemplateStringsArray, ...args: unknown[]): Promise<void> {
  const rendered = renderCommand(command, args);
  assertMutationAllowed(`runMutatingHidden(${rendered})`);
  const process = Bun.spawn(["sh", "-c", rendered], {
    stdout: "inherit",
    stderr: "inherit"
  });
  const exitCode = await process.exited;
  if (exitCode !== 0) {
    throw new Error(`command failed (${exitCode})`);
  }
}
