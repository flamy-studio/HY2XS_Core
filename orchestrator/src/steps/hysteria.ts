import type { InstallContext } from "../types/context";
import { runMutating, runMutatingVisible, runReadOnly } from "../lib/process";

function normalizeInstalledVersion(raw: string): string {
  const match = raw.match(/v\d+\.\d+\.\d+/);
  if (match) {
    return match[0];
  }
  return raw.trim();
}

function validatePinnedVersion(value: string): void {
  if (/^v\d+\.\d+\.\d+$/.test(value)) {
    return;
  }
  throw new Error(`invalid pinned Hysteria version in package metadata: ${value}`);
}

export async function installHysteria(context: InstallContext): Promise<void> {
  validatePinnedVersion(context.hysteriaTargetVersion);

  const tmpDir = await runMutating`mktemp -d`;
  const tmp = `${tmpDir.trim()}/hysteria-linux-amd64`;

  try {
    await runMutatingVisible`curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location ${context.hysteriaArtifactUrl} -o ${tmp}`;
    await runMutatingVisible`test -s ${tmp}`;
    await runMutatingVisible`printf '%s  %s\n' ${context.hysteriaArtifactSha256} ${tmp} | sha256sum -c -`;
    await runMutatingVisible`install -m 0755 -o root -g root ${tmp} /usr/local/bin/hysteria`;
  } finally {
    await runMutatingVisible`rm -rf ${tmpDir.trim()}`;
  }

  await runMutatingVisible`test -x /usr/local/bin/hysteria`;
  const versionOutput = await runReadOnly`/usr/local/bin/hysteria version`;
  const installedVersion = normalizeInstalledVersion(versionOutput);
  context.hysteriaVersion = installedVersion;

  if (installedVersion !== context.hysteriaTargetVersion) {
    throw new Error(
      `installed Hysteria version mismatch: expected ${context.hysteriaTargetVersion}, got ${installedVersion}`
    );
  }
}
