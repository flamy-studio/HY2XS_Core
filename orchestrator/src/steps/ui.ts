import type { InstallContext } from "../types/context";
import { runMutatingVisible } from "../lib/process";

export async function deployUi(context: InstallContext): Promise<void> {
  await runMutatingVisible`cp -a ${context.options.packageDir}/ui/hy2xs-admin/. ${context.config.installDir}/`;
  await runMutatingVisible`chown -R root:root ${context.config.installDir}`;
  await runMutatingVisible`chmod -R go-w ${context.config.installDir}`;
}
