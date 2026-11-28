import type { CommonOptions } from "../types/context";
import { fileExists, readText } from "../lib/fs";
import { info, setOperationContext } from "../lib/log";
import { runReadOnly } from "../lib/process";
import { getPlatformProfile } from "../platform/profile";
import { detectFirewallEntrypointKind, inspectRollbackGuard } from "../steps/firewall";
import { INSTALL_STATE_PATH, detectGenerationProblems } from "../lib/installState";
import { describeOperationInProgress } from "../lib/operationLock";

async function unitState(unit: string): Promise<string> {
  try {
    const out = await runReadOnly`systemctl is-active ${unit}`;
    return out.trim() || "unknown";
  } catch {
    return "inactive";
  }
}

async function firewallState(): Promise<string> {
  try {
    await runReadOnly`nft -c -f /etc/nftables.conf`;
    return "valid";
  } catch {
    return "invalid";
  }
}

async function tlsState(): Promise<string> {
  if (!(await fileExists("/etc/hysteria/config.yaml"))) {
    return "missing-config";
  }
  const cfg = await readText("/etc/hysteria/config.yaml");
  if (/acme:/m.test(cfg)) {
    return "acme";
  }
  if (/^tls:/m.test(cfg)) {
    return "file/self-signed";
  }
  return "unknown";
}

export async function status(_options: CommonOptions): Promise<void> {
  setOperationContext(`status-${Date.now().toString(36)}`);
  const platform = await getPlatformProfile();
  let installState: Record<string, unknown> | null = null;
  if (await fileExists(INSTALL_STATE_PATH)) {
    try {
      installState = JSON.parse(await readText(INSTALL_STATE_PATH)) as Record<string, unknown>;
    } catch {
      installState = { parse_error: true };
    }
  }

  // Состояние guard'а берётся у того же наблюдателя, что и у барьера покоя.
  //
  // Здесь стояла вторая копия листинга, и она расходилась с барьером по трём
  // пунктам сразу: без `--plain` (у `failed`-юнита первой колонкой идёт `●`),
  // с `|| true` (отказ systemd превращался в «guard'ов нет») и без разбора
  // состояний — вооружённым считался любой найденный юнит. Практический эффект:
  // аварийно сработавший guard оставляет `failed`-сервис загруженным до
  // `reset-failed`, и status вечно показывал `firewall_state: guard_active`,
  // пока барьер тот же самый юнит считал покоем и разрешал `repair`.
  //
  // Отчёт при этом остаётся отчётом: status замок не берёт и существует в том
  // числе для сломанного хоста, поэтому «спросить не удалось» попадает в JSON
  // значением `unknown`, а не отказом команды.
  const rollbackGuard = await inspectRollbackGuard();

  // Идущая операция обязана быть видна в отчёте: без неё оператор разбирает
  // промежуточное состояние транзакции как окончательное — например, читает
  // `phase: firewall_applied` как незавершённую установку, хотя это просто
  // середина работающего сейчас reconfigure.
  const operationInProgress = await describeOperationInProgress();

  const hysteriaService = await unitState("hysteria-server");
  const adminService = await unitState("hy2xs-admin");
  const firewall = await firewallState();
  const installPhase = String(installState?.phase ?? "unknown");
  const installStateEffective = installState?.installed
    ? "installed"
    : (installPhase === "unknown" ? "failed" : installPhase);
  // «Вооружён» — это ровно `pending`. Отработавший guard (`inactive`/`failed`,
  // а для таймера ещё и `elapsed`) систему уже не изменит, и объявлять его
  // активным значит противоречить барьеру, который в этот момент разрешает
  // операцию.
  const rollbackGuardActive = rollbackGuard.kind === "pending";
  // Отдельное поле: маркер может присутствовать и быть «installed», но
  // принадлежать другому поколению продукта.
  const generationProblems = installState ? detectGenerationProblems(installState) : [];
  const runtimeState = (hysteriaService === "active" && adminService === "active")
    ? (installStateEffective === "installed" ? "running" : "partial")
    : "stopped";
  const humanStatus = operationInProgress
    ? `An HY2XS operation is in progress (${operationInProgress}); the state below is a snapshot of an unfinished transaction.`
    : (runtimeState === "partial"
      ? "Runtime services are active, but installation is not finalized because smoke checks failed."
      : (runtimeState === "running"
        ? "Runtime services are active and installation is finalized."
        : "Runtime services are not fully active."));

  const result = {
    ts: new Date().toISOString(),
    platform,
    services: {
      hysteria: hysteriaService,
      admin: adminService
    },
    firewall,
    firewall_entrypoint_kind: await detectFirewallEntrypointKind(),
    tls: await tlsState(),
    install_state_present: await fileExists(INSTALL_STATE_PATH),
    install_state: installState,
    install_state_generation: installState
      ? (generationProblems.length === 0 ? "current" : "foreign")
      : "absent",
    install_state_generation_problems: generationProblems,
    operation_in_progress: operationInProgress,
    rollback_guard_active: rollbackGuardActive,
    rollback_guard_state: rollbackGuard.kind,
    rollback_guard_reason: rollbackGuard.kind === "unknown" ? rollbackGuard.reason : null,
    rollback_guard_units: rollbackGuard.kind === "unknown"
      ? []
      : rollbackGuard.units.map((unit) => ({
          unit: unit.unit,
          active_state: unit.activeState,
          sub_state: unit.subState
        })),
    runtime_state: runtimeState,
    install_state_effective: installStateEffective,
    // Недоказуемое состояние guard'а называется своим именем: «guard'а нет» —
    // это утверждение, и выдавать за него отсутствие ответа systemd нельзя.
    firewall_state: rollbackGuardActive
      ? "guard_active"
      : (rollbackGuard.kind === "unknown" ? "guard_unknown" : firewall),
    human_status: humanStatus
  };
  info(`status report: ${JSON.stringify(result)}`);
}

