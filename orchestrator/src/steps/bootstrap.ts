import type { InstallContext } from "../types/context";
import { dirExists, fileExists } from "../lib/fs";
import { info } from "../lib/log";
import { runMutatingVisible } from "../lib/process";
import {
  ORCHESTRATOR_INSTALL_DIR,
  ORCHESTRATOR_INSTALL_PATH,
  ORCHESTRATOR_SYMLINK_PATH,
  RUNTIME_PACKAGE_CONTENTS,
  RUNTIME_PACKAGE_DIR
} from "../config/profile";

/**
 * Первый мутирующий шаг PHASE 1: оркестратор раскладывает сам себя.
 *
 * Раньше это делал install.sh — между успешной PHASE 0 и запуском оркестратора.
 * Владение мутацией при этом отследить было невозможно: shell уже создал
 * /usr/local/lib/hy2xs, symlink и runtime-пакет, а оркестратор о них не знал и
 * при отказе собственного preflight сообщал «на сервере ничего не изменено».
 *
 * Теперь у PHASE 1 один владелец. Шаг покрыт флагом ownership.bootstrapTouched,
 * который взводится ДО вызова, поэтому частично выполненная раскладка (упал
 * `cp` на середине, кончилось место) всё равно считается изменением хоста.
 *
 * Идемпотентности здесь не требуется и не имитируется: clean-host контракт уже
 * доказал, что ни одного из этих путей на машине нет.
 *
 * Возвращает путь установленного runtime-пакета: дальше установка работает
 * именно от него, а не от распакованного архива, — на сервере остаётся ровно
 * то, из чего установка и выполнялась.
 */
export async function bootstrapRuntime(context: InstallContext): Promise<string> {
  const sourcePackageDir = context.options.packageDir;
  const sourceBinary = `${sourcePackageDir}/orchestrator/hy2xs-orchestrator`;

  if (!(await fileExists(sourceBinary))) {
    throw new Error(
      `bootstrap: orchestrator artifact is missing in the package: ${sourceBinary}. ` +
        "install must be started from the unpacked release package via install.sh"
    );
  }

  await runMutatingVisible`install -d -m 0755 -o root -g root ${ORCHESTRATOR_INSTALL_DIR}`;
  await runMutatingVisible`install -m 0755 -o root -g root ${sourceBinary} ${ORCHESTRATOR_INSTALL_PATH}`;
  await runMutatingVisible`ln -sfn ${ORCHESTRATOR_INSTALL_PATH} ${ORCHESTRATOR_SYMLINK_PATH}`;

  info(`installing runtime package assets to: ${RUNTIME_PACKAGE_DIR}`);
  await runMutatingVisible`install -d -m 0755 -o root -g root ${RUNTIME_PACKAGE_DIR}`;

  for (const entry of RUNTIME_PACKAGE_CONTENTS) {
    const source = `${sourcePackageDir}/${entry}`;
    if (!(await dirExists(source)) && !(await fileExists(source))) {
      throw new Error(`bootstrap: package entry is missing: ${source}`);
    }
    await runMutatingVisible`cp -a ${source} ${RUNTIME_PACKAGE_DIR}/`;
  }

  // install.sh в runtime-пакет не копируется намеренно: установщик принадлежит
  // архиву релиза, а не установленной системе. Рядом с рабочей установкой он
  // был бы только приглашением запустить установку поверх неё.
  return RUNTIME_PACKAGE_DIR;
}
