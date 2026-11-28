import { chmod, mkdir, open, rename, stat, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { assertMutationAllowed } from "./guard";

async function statSafe(path: string): Promise<import("node:fs").Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function pathExists(path: string): Promise<boolean> {
  return (await statSafe(path)) !== null;
}

export async function fileExists(path: string): Promise<boolean> {
  const st = await statSafe(path);
  return st?.isFile() ?? false;
}

export async function dirExists(path: string): Promise<boolean> {
  const st = await statSafe(path);
  return st?.isDirectory() ?? false;
}

export class InvalidUtf8Error extends Error {
  readonly path: string;

  constructor(path: string, cause: unknown) {
    super(`файл ${path} содержит некорректную последовательность UTF-8`, { cause });
    this.name = "InvalidUtf8Error";
    this.path = path;
  }
}

/** Явное replacement-декодирование только для диагностического вывода команд. */
export function decodeUtf8Lossy(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

/**
 * Читает текстовые файлы без молчаливой подмены повреждённых байтов на U+FFFD.
 *
 * `Blob.text()` выполняет обычное декодирование UTF-8 с replacement mode. Для
 * конфигурации и секретов это недопустимо: другое байтовое значение не должно
 * незаметно превратиться в корректную строку. `ignoreBOM: true` намеренно
 * сохраняет начальный BOM как U+FEFF, чтобы транспортный валидатор увидел и
 * отверг его по публичному контракту EnvironmentFile.
 */
export async function readText(path: string): Promise<string> {
  const bytes = await Bun.file(path).bytes();
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new InvalidUtf8Error(path, error);
  }
}

export async function writeText(path: string, data: string, mode?: number): Promise<void> {
  assertMutationAllowed(`writeText(${path})`);
  await Bun.write(path, data);
  if (mode !== undefined) {
    const result = Bun.spawnSync(["chmod", mode.toString(8), path], {
      stdout: "pipe",
      stderr: "pipe"
    });
    if (!result.success) {
      throw new Error(`chmod failed for ${path}: ${result.stderr.toString()}`);
    }
  }
}

/**
 * Смена владельца по ИМЕНИ пользователя и группы.
 *
 * Здесь остаётся внешний `chown`, а не `fs.chown`: последний принимает только
 * числовые uid/gid, то есть потребовал бы собственного разбора /etc/passwd и
 * /etc/group. Имена — часть контракта установки (`root:root`,
 * `hysteria:hy2xs-admin`), и разрешать их обязана система.
 */
function chownByName(target: string, owner: string, group: string): void {
  const result = Bun.spawnSync(["chown", `${owner}:${group}`, target], {
    stdout: "pipe",
    stderr: "pipe"
  });
  if (!result.success) {
    throw new Error(`chown failed for ${target}: ${result.stderr.toString()}`);
  }
}

/**
 * Каталог с гарантированными правами и владельцем.
 *
 * Существует ровно ради install-state: `mkdir -p` не меняет права уже
 * существующего каталога, а режим при создании ещё и маскируется umask, поэтому
 * «создать, если нет» и «права такие, как объявлено» — два разных действия.
 *
 * Проходит через guard: PHASE 0 не имеет права создать даже пустой каталог.
 */
export async function ensureDir(
  path: string,
  options: {
    mode: number;
    owner?: string;
    group?: string;
  }
): Promise<{ created: boolean }> {
  assertMutationAllowed(`ensureDir(${path})`);
  const existed = await dirExists(path);

  await mkdir(path, { recursive: true, mode: options.mode });
  await chmod(path, options.mode);
  if (options.owner && options.group) {
    chownByName(path, options.owner, options.group);
  }

  // Долговечность самой записи каталога в РОДИТЕЛЕ.
  //
  // writeTextAtomic синхронизирует файл и каталог, в котором файл лежит. Но
  // при первой установке /var/lib/hy2xs создаётся прямо сейчас, и запись
  // «hy2xs» в /var/lib остаётся несинхронизированной. После потери питания
  // возможно состояние, в котором install-state.json и его каталог были
  // сброшены на носитель, а сам каталог из /var/lib исчез — то есть маркер
  // восстановления пропал целиком.
  //
  // Синхронизируется только при фактическом создании: на каждом обновлении
  // маркера каталог уже существует, и лишний fsync родителя ничего не даёт.
  if (!existed) {
    await syncDirectory(dirname(path));
  }

  return { created: !existed };
}

/**
 * Запись файла, которая переживает потерю питания.
 *
 * Атомарность и долговечность — РАЗНЫЕ свойства, и раньше здесь было только
 * первое. `Bun.write` + `mv` даёт атомарность видимости: читатель видит либо
 * старое содержимое, либо новое, никогда половину. Но данные к моменту
 * `rename()` живут в page cache, а сам `rename()` — в незасинхронизированном
 * каталоге. После внезапной перезагрузки ext4 штатно отдаёт по этому пути
 * нулевой файл или отсутствие файла вовсе.
 *
 * Для install-state.json это принципиально: он и есть метаданные
 * восстановления. Оператор читает его первым, а `repair --allow-partial-state`
 * принимает решения по его содержимому. Обрезанный до нуля маркер означает
 * потерю единственного описания того, что установка успела сделать с сервером.
 *
 * Поэтому порядок здесь такой и никакой другой:
 *
 *   1. запись во временный файл рядом с целью (тот же каталог — rename обязан
 *      остаться внутри одной файловой системы);
 *   2. права и владелец — ДО подстановки, иначе существует окно, в котором файл
 *      уже виден по целевому пути с чужими правами;
 *   3. fsync временного файла — данные и метаданные на носителе;
 *   4. rename — атомарная подстановка;
 *   5. fsync каталога — сама запись каталога о новом имени.
 *
 * Шаг 5 на win32 пропускается: открыть каталог как файл там нельзя. Оркестратор
 * на Windows не выполняется (assertPlatform требует Debian), а тесты обязаны
 * идти и на машине разработчика.
 */
export async function writeTextAtomic(
  path: string,
  data: string,
  options: {
    mode: number;
    owner?: string;
    group?: string;
  }
): Promise<void> {
  assertMutationAllowed(`writeTextAtomic(${path})`);
  const dir = dirname(path);
  const base = path.split(/[/\\]/).pop() || "tmp";
  const tmp = `${dir}/.${base}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  let renamed = false;
  try {
    // "wx" — отказ, если файл уже существует: имя случайное, и совпадение
    // означало бы чужой файл, а не наш прошлый заход.
    const handle = await open(tmp, "wx", options.mode);
    try {
      await handle.writeFile(data, "utf8");
      // Режим при open маскируется umask, поэтому объявленные права
      // выставляются явно — по дескриптору, а не по имени.
      await handle.chmod(options.mode);
      if (options.owner && options.group) {
        chownByName(tmp, options.owner, options.group);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }

    await rename(tmp, path);
    renamed = true;
  } finally {
    if (!renamed) {
      // Временный файл не имеет права пережить неудачную запись: каталог
      // install-state читается диагностикой и purge как набор наших файлов.
      await unlink(tmp).catch(() => undefined);
    }
  }

  await syncDirectory(dir);
}

async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === "win32") {
    return;
  }
  const handle = await open(dir, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export function renderTemplate(template: string, values: Record<string, string | number>): string {
  let rendered = template;
  for (const [key, value] of Object.entries(values)) {
    rendered = rendered.replaceAll(`{{${key}}}`, String(value));
  }

  const unresolved = rendered.match(/\{\{\s*[A-Z0-9_]+\s*\}\}/g) ?? [];
  if (unresolved.length > 0) {
    const unique = [...new Set(unresolved.map((item) => item.replace(/\s+/g, "")))].sort();
    throw new Error(`template render failed: unresolved placeholders: ${unique.join(", ")}`);
  }

  return rendered;
}
