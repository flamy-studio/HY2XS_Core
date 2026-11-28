import { info } from "./log";

/**
 * Откат неудачной операции.
 *
 * Инвариант, ради которого существует модуль:
 *
 *     после операционного отказа откат выполняется ЦЕЛИКОМ, и ни один его шаг
 *     не может отменить остальные.
 *
 * Что было. Откат был написан обычной цепочкой `await`:
 *
 *     if (ownership.firewallTouched) {
 *       await rollbackFirewallNow(context);
 *     }
 *     await rollbackCurrentState();
 *
 * Каждый шаг отката — это `systemctl`, `cp`, `rm -rf` и `nft` через
 * `runMutatingVisible`, который бросает на ненулевом коде возврата. То есть
 * отказ ПЕРВОГО шага отменял все последующие. В reconfigure это означало
 * буквально: сервер остаётся с применённым сломанным firewall И без
 * восстановленных из /etc/hy2xs/backups конфигов — то есть худший сценарий
 * отказа лишался обеих половин восстановления сразу.
 *
 * Это тот же класс ошибки, который уже закрыт для диагностики («диагностика —
 * best effort, откат — обязателен»), просто применённый на уровень ниже: внутри
 * самого отката шаги тоже не имеют права зависеть друг от друга.
 *
 * Порядок при этом сохраняется: шаги идут последовательно и в объявленном
 * порядке. Независимость означает «отказ не прерывает», а не «выполняется
 * как попало».
 */
export type RollbackStage = {
  /** Имя для журнала: оператор читает его первым при разборе неудачи. */
  name: string;
  run: () => Promise<void>;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Выполняет ВСЕ стадии отката и возвращает список отказавших.
 *
 * Возврат, а не бросок: вызывающий обязан после отката пробросить ИСХОДНУЮ
 * ошибку операции. Ошибка внутри отката — это дополнительная информация о том,
 * что именно осталось не восстановленным, а не замена причины отказа.
 */
export async function runRollbackStages(stages: readonly RollbackStage[]): Promise<string[]> {
  const failures: string[] = [];

  for (const stage of stages) {
    try {
      await stage.run();
    } catch (error) {
      const message = errorMessage(error);
      failures.push(`${stage.name}: ${message}`);
      info(`rollback stage "${stage.name}" failed, continuing with the remaining stages: ${message}`);
    }
  }

  if (failures.length === 0) {
    info(`rollback completed: ${stages.length} stage(s) succeeded`);
    return failures;
  }

  info(`rollback finished with ${failures.length} failed stage(s); manual recovery may be required:`);
  for (const failure of failures) {
    info(`  - ${failure}`);
  }
  return failures;
}

/**
 * Запись состояния отказа — best effort, ровно как сбор диагностики.
 *
 * Что было. И `install`, и `reconfigure` в обработчике ошибки первым делом
 * писали в маркер фазу отказа обычным `await`, и только потом откатывались.
 * Запись этого файла — это `mkdir`, `write` и `chown` в /var/lib/hy2xs, то есть
 * она умеет упасть сама: заполненный диск, ФС в read-only, ошибка ввода-вывода.
 *
 * И падала она ровно в тех сценариях, ради которых откат и существует. Дальше
 * бросок из обработчика уносил управление наружу, и обязательное
 * восстановление — снятие применённого firewall, остановка развёрнутых
 * сервисов, возврат конфигов — не выполнялось вовсе.
 *
 * То есть НЕОБЯЗАТЕЛЬНАЯ телеметрия состояния стояла перед ОБЯЗАТЕЛЬНЫМ
 * восстановлением и умела его отменить. Состояние отказа полезно оператору, но
 * оно описывает сервер, а откат его чинит; при выборе между «записать, что всё
 * плохо» и «сделать, чтобы стало хорошо» продукт обязан выбирать второе.
 */
export async function persistFailureState(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    info(
      `failed to persist failure state, continuing with the mandatory rollback: ${errorMessage(error)}`
    );
  }
}
