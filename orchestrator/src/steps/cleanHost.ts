import type { RuntimeConfig } from "../types/context";
import { dirExists, fileExists } from "../lib/fs";
import { runReadOnly } from "../lib/process";
import {
  ORCHESTRATOR_INSTALL_DIR,
  ORCHESTRATOR_SYMLINK_PATH,
  RUNTIME_PACKAGE_DIR
} from "../config/profile";

/**
 * Контракт чистого хоста для HY2XS v1.
 *
 * HY2XS v1 не мигрирует состояние 0.x и не устанавливается поверх другого
 * поколения. Поэтому список маркеров ниже — это не эвристика «на всякий
 * случай», а формальная граница продукта: пока хотя бы один маркер найден,
 * установка не имеет права изменить на сервере ничего.
 *
 * Список намеренно шире, чем «post-install.env + /opt/hy2xs-admin»: установка
 * поверх сервера, где остались только systemd-юниты или база админки, тоже
 * должна быть остановлена.
 */

export type LegacyMarkerKind = "file" | "dir" | "unit";

export type LegacyMarker = {
  kind: LegacyMarkerKind;
  target: string;
  /** Человекочитаемое объяснение на русском: попадает в текст отказа. */
  description: string;
};

export type HostProbe = {
  fileExists(path: string): Promise<boolean>;
  dirExists(path: string): Promise<boolean>;
  unitExists(unit: string): Promise<boolean>;
};

/**
 * Собирает список маркеров с учётом путей из конфигурации: installDir/dataDir
 * переопределяемы, и захардкоженный список пропустил бы нестандартную установку.
 *
 * Деления на фазы у списка больше нет. Оно существовало, пока install.sh
 * раскладывал оркестратор и runtime-пакет между PHASE 0 и запуском оркестратора:
 * в PHASE 1 эти пути приходилось исключать, иначе установка отказала бы на
 * своих же, только что созданных файлах. Теперь их создаёт сам оркестратор,
 * уже ПОСЛЕ проверки чистоты хоста, поэтому список ровно один и означает одно:
 * «на этой машине есть посторонняя установка».
 */
export function legacyMarkersFor(config: RuntimeConfig): LegacyMarker[] {
  const markers: LegacyMarker[] = [
    {
      kind: "file",
      target: "/etc/hysteria/post-install.env",
      description: "post-install.env предыдущей установки HY2XS"
    },
    {
      kind: "file",
      target: "/etc/hy2xs/hy2xs.env",
      description: "runtime-конфигурация предыдущей установки HY2XS"
    },
    {
      kind: "file",
      target: "/var/lib/hy2xs/install-state.json",
      description: "маркер состояния установки HY2XS"
    },
    {
      kind: "file",
      target: "/etc/hy2xs/bootstrap-admin.secret",
      description: "bootstrap-секрет администратора предыдущей установки"
    },
    {
      kind: "dir",
      target: RUNTIME_PACKAGE_DIR,
      description: "runtime-пакет предыдущей установки HY2XS"
    },
    {
      kind: "dir",
      target: ORCHESTRATOR_INSTALL_DIR,
      description: "каталог оркестратора предыдущей установки HY2XS"
    },
    {
      kind: "file",
      target: ORCHESTRATOR_SYMLINK_PATH,
      description: "symlink оркестратора предыдущей установки HY2XS"
    },
    {
      kind: "file",
      target: "/etc/hysteria/config.yaml",
      description: "сгенерированный серверный конфиг Hysteria"
    },
    {
      kind: "file",
      target: "/usr/local/bin/hysteria",
      description: "уже установленный бинарник Hysteria"
    },
    {
      // Hysteria хранит здесь ACME-состояние и сертификаты. Установка поверх
      // чужого /var/lib/hysteria — это свежий конфиг поверх старого runtime
      // state, то есть ровно то, что clean-install-only политика запрещает.
      kind: "dir",
      target: "/var/lib/hysteria",
      description: "runtime/ACME-состояние Hysteria предыдущей установки"
    },
    {
      kind: "file",
      target: "/etc/nftables.d/hy2xs.nft",
      description: "nftables-фрагмент HY2XS"
    },
    {
      kind: "unit",
      target: "hy2xs-admin.service",
      description: "systemd-юнит админки HY2XS"
    },
    {
      kind: "unit",
      target: "hysteria-server.service",
      description: "systemd-юнит сервера Hysteria"
    },
    // Наследие H UI / HY2XS 0.x.
    {
      kind: "unit",
      target: "h-ui.service",
      description: "systemd-юнит панели предыдущего поколения (0.x)"
    },
    {
      kind: "dir",
      target: "/usr/local/h-ui",
      description: "каталог панели предыдущего поколения (0.x)"
    }
  ];

  markers.push({
    kind: "dir",
    target: config.installDir,
    description: "каталог приложения админки HY2XS"
  });
  markers.push({
    kind: "dir",
    target: config.dataDir,
    description: "каталог данных админки HY2XS (включая базу)"
  });
  markers.push({
    kind: "dir",
    target: config.logDir,
    description: "каталог логов HY2XS предыдущей установки"
  });

  const seen = new Set<string>();
  return markers.filter((marker) => {
    const key = `${marker.kind}:${marker.target}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export const defaultHostProbe: HostProbe = {
  fileExists,
  dirExists,
  async unitExists(unit: string): Promise<boolean> {
    if (await fileExists(`/etc/systemd/system/${unit}`)) {
      return true;
    }
    try {
      const listed = await runReadOnly`systemctl list-unit-files --no-legend ${unit} 2>/dev/null || true`;
      return listed.trim().length > 0;
    } catch {
      return false;
    }
  }
};

export async function detectLegacyMarkers(
  markers: readonly LegacyMarker[],
  probe: HostProbe
): Promise<LegacyMarker[]> {
  const found: LegacyMarker[] = [];
  for (const marker of markers) {
    const present = marker.kind === "file"
      ? await probe.fileExists(marker.target)
      : marker.kind === "dir"
        ? await probe.dirExists(marker.target)
        : await probe.unitExists(marker.target);
    if (present) {
      found.push(marker);
    }
  }
  return found;
}

export function renderLegacyFailure(found: readonly LegacyMarker[]): string {
  const list = found.map((marker) => `  - ${marker.target} (${marker.description})`).join("\n");
  return [
    "На сервере обнаружена предыдущая или посторонняя установка.",
    "HY2XS v1 не поддерживает установку поверх и не мигрирует состояние 0.x.",
    "Ни один файл на сервере не изменён.",
    "",
    "Найденные маркеры:",
    list,
    "",
    "Очистите сервер и установите HY2XS заново: см. docs/operations/14-legacy-cleanup.md",
    "или запустите tools/legacy/purge-v0.sh из репозитория."
  ].join("\n");
}

/**
 * Read-only проверка. Выполняется ровно дважды за установку и оба раза до
 * первой мутации: в PHASE 0 (bootstrap preflight из распакованного пакета) и
 * на входе в `install`, перед записью install-state.
 *
 * Повторять её ПОСЛЕ начала PHASE 1 нельзя: собственный
 * /var/lib/hy2xs/install-state.json тут же станет маркером «посторонней
 * установки». Именно это и происходило, пока clean-host был зашит внутрь
 * preflight, а preflight вызывался ещё раз после installDeps.
 */
export async function assertCleanHost(
  config: RuntimeConfig,
  probe: HostProbe = defaultHostProbe
): Promise<void> {
  const found = await detectLegacyMarkers(legacyMarkersFor(config), probe);
  if (found.length > 0) {
    throw new Error(renderLegacyFailure(found));
  }
}
