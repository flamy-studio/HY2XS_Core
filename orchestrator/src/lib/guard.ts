/**
 * Read-only guard для bootstrap-фазы установки.
 *
 * Контракт установки HY2XS состоит из двух фаз:
 *
 *   PHASE 0 — read only: проверка чистоты хоста. Ни одной записи в persistent
 *             path, даже в /usr/local/lib/hy2xs.
 *   PHASE 1 — mutation: только после успешной PHASE 0.
 *
 * Граница между фазами держится не соглашением, а этим guard'ом: под ним
 * любая запись через lib/fs и любой мутирующий раннер lib/process кидают
 * ошибку. Без него «PHASE 0 ничего не пишет» снова станет неправдой при
 * первой же правке.
 */

let active = false;
let reason = "";

export function enableReadOnlyGuard(guardReason: string): void {
  active = true;
  reason = guardReason;
}

export function disableReadOnlyGuard(): void {
  active = false;
  reason = "";
}

export function isReadOnlyGuardActive(): boolean {
  return active;
}

export function readOnlyGuardReason(): string {
  return reason;
}

export function assertMutationAllowed(operation: string): void {
  if (!active) {
    return;
  }
  throw new Error(
    `read-only guard violation: ${operation} is not allowed during ${reason || "the read-only phase"}`
  );
}
