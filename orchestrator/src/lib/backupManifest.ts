/**
 * Манифест резервной копии одной операции reconfigure/repair.
 *
 * Зачем он вообще нужен.
 *
 * Резервная копия раньше жила в общем каталоге /etc/hy2xs/backups одним
 * набором `*.bak`, не привязанным к операции, и снималась так:
 *
 *     cp -a /etc/hysteria/config.yaml /etc/hy2xs/backups/config.yaml.bak || true
 *
 * Из этого следовали две разные беды.
 *
 * 1. Отказ копирования игнорировался, и reconfigure шёл менять систему, не имея
 *    копии, на которую рассчитывает откат.
 *
 * 2. Копии от РАЗНЫХ операций смешивались. Если reconfigure A успешно записал
 *    config.yaml.bak, а у reconfigure B копирование упало, то B всё равно менял
 *    конфигурацию, а его откат восстанавливал файл, сохранённый операцией A. То
 *    есть сервер возвращался не в состояние «до B», а в более старое — и это
 *    выглядело как успешный откат.
 *
 * Манифест закрывает обе: он привязан к op-id и содержит ЯВНУЮ запись о каждом
 * файле, включая отсутствовавшие. «Файла не было» становится записанным фактом,
 * а не выводом из неудачи `cp`.
 */

export const BACKUP_ROOT = "/etc/hy2xs/backups";

export const BACKUP_MANIFEST_VERSION = 1;

export type BackupEntry = {
  /** Путь на сервере, который эта запись описывает. */
  path: string;
  /** Существовал ли файл на момент снятия копии. */
  present: boolean;
  /** Имя файла внутри каталога копии; null, если файла не было. */
  stored: string | null;
};

export type BackupManifest = {
  version: number;
  opId: string;
  createdAt: string;
  entries: BackupEntry[];
};

export function backupDir(opId: string): string {
  return `${BACKUP_ROOT}/${opId}`;
}

export function backupManifestPath(opId: string): string {
  return `${backupDir(opId)}/manifest.json`;
}

export function backupFilePath(opId: string, stored: string): string {
  return `${backupDir(opId)}/files/${stored}`;
}

/**
 * Имя файла внутри копии.
 *
 * Плоское, потому что каталог копии — не зеркало файловой системы, а набор
 * артефактов; при этом имя обязано быть однозначным, иначе
 * /etc/nftables.conf и /etc/hy2xs/nftables.conf легли бы в одно место.
 */
export function storedNameFor(path: string): string {
  const normalized = path.replace(/^\/+/, "").replace(/[^A-Za-z0-9._-]+/g, "_");
  return normalized || "unnamed";
}

export function buildManifest(
  opId: string,
  createdAt: string,
  files: readonly { path: string; present: boolean }[]
): BackupManifest {
  return {
    version: BACKUP_MANIFEST_VERSION,
    opId,
    createdAt,
    entries: files.map((file) => ({
      path: file.path,
      present: file.present,
      stored: file.present ? storedNameFor(file.path) : null
    }))
  };
}

export function renderManifest(manifest: BackupManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Разбор манифеста строгий.
 *
 * Откат по частично понятому манифесту опаснее отказа: «поле не разобралось,
 * будем считать, что файла не было» означает удаление существующего файла.
 */
export function parseManifest(raw: string, expectedOpId: string): BackupManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `манифест резервной копии не разбирается: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("манифест резервной копии не является объектом");
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== BACKUP_MANIFEST_VERSION) {
    throw new Error(
      `неизвестная версия манифеста резервной копии: ${JSON.stringify(record.version)}, ожидалась ${BACKUP_MANIFEST_VERSION}`
    );
  }
  if (record.opId !== expectedOpId) {
    throw new Error(
      `манифест относится к другой операции: ${JSON.stringify(record.opId)}, ожидалась ${JSON.stringify(expectedOpId)}`
    );
  }
  if (!Array.isArray(record.entries)) {
    throw new Error("в манифесте резервной копии нет списка файлов");
  }

  const entries: BackupEntry[] = record.entries.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`запись ${index} манифеста не является объектом`);
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.path !== "string" || entry.path === "") {
      throw new Error(`запись ${index} манифеста не содержит пути`);
    }
    if (typeof entry.present !== "boolean") {
      throw new Error(`запись ${index} манифеста не сообщает, существовал ли файл`);
    }
    if (entry.present && (typeof entry.stored !== "string" || entry.stored === "")) {
      throw new Error(`запись ${index} манифеста объявляет файл существующим, но не называет копию`);
    }
    return {
      path: entry.path,
      present: entry.present,
      stored: entry.present ? (entry.stored as string) : null
    };
  });

  return {
    version: BACKUP_MANIFEST_VERSION,
    opId: expectedOpId,
    createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
    entries
  };
}
