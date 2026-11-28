import type { ReconfigureContext, ReconfigureOptions } from "../types/context";
import { readText } from "../lib/fs";
import { disableReadOnlyGuard, enableReadOnlyGuard } from "../lib/guard";
import { info, setOperationContext, step, stepDone } from "../lib/log";
import { parseRuntimeEnv } from "../config/env";
import { preflight } from "../steps/preflight";
import { smoke } from "../steps/smoke";
import { readInstalledHysteriaVersion, readPackageValue } from "../lib/packageMeta";
import { runReadOnly } from "../lib/process";

function hasPermitOpenForLocalUi(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized === "any") {
    return true;
  }
  return normalized.split(/\s+/).includes("127.0.0.1:8080") || normalized.split(/\s+/).includes("localhost:8080");
}

async function checkSshForwardingForLocalUi(uiBindHost: string): Promise<void> {
  if (uiBindHost !== "127.0.0.1") {
    return;
  }

  try {
    const sshdConfigText = await runReadOnly`sshd -T`;
    const lines = sshdConfigText.split(/\r?\n/);
    const effective = new Map<string, string>();
    for (const line of lines) {
      const normalized = line.trim();
      if (!normalized) {
        continue;
      }
      const separator = normalized.indexOf(" ");
      if (separator <= 0) {
        continue;
      }
      const key = normalized.slice(0, separator).trim();
      const value = normalized.slice(separator + 1).trim();
      effective.set(key, value);
    }

    const allowTcpForwarding = (effective.get("allowtcpforwarding") || "").toLowerCase();
    const permitOpen = effective.get("permitopen") || "";

    const forwardingEnabled = allowTcpForwarding === "yes" || allowTcpForwarding === "all" || allowTcpForwarding === "local";
    const permitOpenValid = hasPermitOpenForLocalUi(permitOpen);

    if (!forwardingEnabled || !permitOpenValid) {
      info(
        "WARNING: UI is local-only, but SSH local forwarding is disabled or restricted (allowtcpforwarding/permitopen). Verify sshd policy for 127.0.0.1:8080 tunnel access."
      );
    }
  } catch {
    info("WARNING: unable to read effective sshd config via `sshd -T`; skipping SSH forwarding advisory check.");
  }
}

/**
 * doctor — диагностика работающей установки, а не её починка.
 *
 * skipServiceStart здесь выставляется ПРИНУДИТЕЛЬНО, независимо от того, что
 * пришло из командной строки.
 *
 * Что было. doctor собирал контекст с параметрами по умолчанию
 * (`skipServiceStart: false`) и звал общий smoke, а тот первым же действием
 * выполняет `systemctl restart hysteria-server hy2xs-admin`. То есть команда,
 * которую docs/12 и docs/13 предлагают запускать ПРИ ПОДОЗРЕНИИ на проблему,
 * гарантированно обрывала все живые VPN-соединения на сервере — включая
 * ситуацию, когда с сервисом всё в порядке и оператор просто проверял состояние.
 *
 * Диагностика, меняющая то, что диагностирует, отвечает не на заданный вопрос:
 * после рестарта проверяется уже другое состояние системы. Флаги
 * --skip-service-start/--skip-smoke оставлены разбираемыми, чтобы вызов
 * `doctor --skip-service-start` не падал на неизвестном аргументе, но повлиять
 * они могут только в сторону сужения проверок.
 *
 * Остальная часть smoke — слушатели, права на файлы, machine auth, семантика
 * /etc/hysteria/config.yaml, версия бинаря — состояние сервера не меняет и
 * выполняется полностью.
 *
 * Второе: «не меняет» теперь инвариант рантайма, а не свойство текущего кода.
 *
 * Принудительный skipServiceStart закрывал ровно одну известную мутацию —
 * рестарт сервисов. Всё остальное в smoke держалось на том, что автор правки
 * выбрал правильный раннер: читающие команды (`test -s`, `grep -q`, `stat`,
 * `sudo -u ... test`, `nft -c`) шли через мутирующий namespace, поэтому
 * настоящая мутация, случайно добавленная в smoke, ничем бы не отличалась от
 * них и была бы разрешена в doctor молча.
 *
 * Теперь эти команды классифицированы честно, а doctor целиком выполняется под
 * тем же read-only guard'ом, что и PHASE 0 установки. Свойство
 *
 *     doctor не изменяет диагностируемую систему
 *
 * стало проверяемым: любая запись через lib/fs и любой мутирующий раннер под
 * ним отказывают.
 */
export async function doctor(options: ReconfigureOptions): Promise<void> {
  setOperationContext(`doctor-${Date.now().toString(36)}`);
  enableReadOnlyGuard("hy2xs-orchestrator doctor (диагностика не изменяет систему)");

  try {
    const configRaw = await readText(options.sourceConfigPath);
    const config = parseRuntimeEnv(configRaw);

    const context: ReconfigureContext = {
      mode: "reconfigure",
      options: { ...options, dryRun: true, apply: false, skipServiceStart: true },
      config,
      packageVersion: await readPackageValue(options.packageDir, "package.version", "unknown"),
      packageBuildId: await readPackageValue(options.packageDir, "package.build_id", "unknown"),
      installDate: new Date().toISOString(),
      hysteriaVersion: await readInstalledHysteriaVersion(),
      hysteriaResolution: await readPackageValue(options.packageDir, "hysteria.resolution", "unknown")
    };

    step("doctor preflight");
    await preflight(context);
    stepDone("doctor preflight");

    await checkSshForwardingForLocalUi(context.config.uiBindHost);

    step("doctor smoke");
    await smoke(context);
    stepDone("doctor smoke");
  } finally {
    // Guard снимается явно: процесс оркестратора выполняет одну команду за
    // запуск, но оставлять глобальное состояние за собой команда не должна.
    disableReadOnlyGuard();
  }
}

