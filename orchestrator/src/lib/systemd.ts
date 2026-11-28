import { info } from "./log";
import {
  runMutatingStatus,
  runReadOnlyArgvStatus,
  type MutationResult,
} from "./process";

export type ResetFailedDependencies = {
  reset: (unit: string) => Promise<MutationResult>;
  inspect: (unit: string) => Promise<MutationResult>;
};

const productionDependencies: ResetFailedDependencies = {
  reset: async (unit) => runMutatingStatus`systemctl reset-failed ${unit}`,
  inspect: async (unit) =>
    runReadOnlyArgvStatus([
      "systemctl",
      "show",
      unit,
      "--property=LoadState",
      "--property=ActiveState",
      "--no-pager",
    ]),
};

function propertiesOf(output: string): Map<string, string> {
  const properties = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const separator = line.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    properties.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return properties;
}

function commandFailure(result: MutationResult): string {
  return (
    result.stderr.trim() || result.stdout.trim() || `exit ${result.exitCode}`
  );
}

/**
 * Сбрасывает failed-состояние юнита и доказывает postcondition наблюдением.
 *
 * `systemctl reset-failed` возвращает ненулевой код и для уже выгруженного
 * юнита. Это не отказ уборки: у такого юнита физически нет failed-состояния,
 * которое нужно было бы сбрасывать. Разбирать английское `Unit ... not loaded`
 * нельзя — текст зависит от версии и локали systemd. Поэтому код команды
 * сохраняется для диагностики, а решение принимается по ActiveState.
 *
 * Ошибка чтения состояния не маскируется. Если systemd недоступен либо юнит всё
 * ещё `failed`, rollback обязан оставить оператору настоящее предупреждение.
 */
export async function resetFailedUnit(
  unit: string,
  dependencies: ResetFailedDependencies = productionDependencies,
): Promise<void> {
  const reset = await dependencies.reset(unit);
  const observed = await dependencies.inspect(unit);
  if (observed.exitCode !== 0) {
    throw new Error(
      `cannot verify systemd state for ${unit} after reset-failed: ${commandFailure(observed)}`,
    );
  }

  const properties = propertiesOf(observed.stdout);
  const loadState = properties.get("LoadState");
  const activeState = properties.get("ActiveState");
  if (!loadState || !activeState) {
    throw new Error(
      `systemctl show ${unit} did not return LoadState and ActiveState after reset-failed`,
    );
  }
  if (activeState === "failed") {
    throw new Error(
      `systemd unit ${unit} remains failed after reset-failed (load state: ${loadState}; ` +
        `command: ${commandFailure(reset)})`,
    );
  }

  if (reset.exitCode !== 0) {
    info(
      `systemctl reset-failed ${unit} exited with ${reset.exitCode}, but the cleanup ` +
        `postcondition is satisfied: LoadState=${loadState}, ActiveState=${activeState}`,
    );
  }
}
