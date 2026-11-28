import type { InstallContext } from "../types/context";
import { runMutatingVisible } from "../lib/process";

export async function installDeps(_context: InstallContext): Promise<void> {
  await runMutatingVisible`apt-get update`;
  await runMutatingVisible`apt-get install -y sudo ca-certificates curl iproute2 tar openssl nftables systemd`;
}
