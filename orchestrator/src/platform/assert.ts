import { fail } from "../lib/log";
import { getPlatformProfile } from "./profile";

type AssertPlatformOptions = {
  distro: "debian";
  supportedVersions: number[];
  architectures: Array<"amd64">;
  requireSystemdRun?: boolean;
  requireNftables?: boolean;
  requireOpenSsl3?: boolean;
};

export async function assertPlatform(options: AssertPlatformOptions): Promise<void> {
  const profile = await getPlatformProfile();

  if (profile.distro !== options.distro) {
    fail(`HY2XS baseline supports only ${options.distro}; detected: ${profile.distro || "unknown"}`);
  }

  if (!options.supportedVersions.includes(profile.majorVersion)) {
    fail(
      `HY2XS baseline supports only ${options.distro} ${options.supportedVersions.join(", ")}; detected major version: ${profile.majorVersion || "unknown"}`
    );
  }

  if (profile.architecture !== "amd64" || !options.architectures.includes("amd64")) {
    fail(`HY2XS baseline supports only ${options.architectures.join(",")}; detected: ${profile.architecture}`);
  }

  if (!profile.capabilities.systemd) {
    fail(
      `required capability missing: systemd (${profile.capabilityDetails.systemdReason}; pid1=${profile.capabilityDetails.pid1}; state=${profile.capabilityDetails.systemdState})`
    );
  }
  if (options.requireSystemdRun !== false && !profile.capabilities.systemdRun) {
    fail("required capability missing: systemd-run");
  }
  if (options.requireNftables !== false && !profile.capabilities.nftables) {
    fail("required capability missing: nft");
  }
  if (options.requireNftables !== false && !profile.capabilities.nftAtomicReplace) {
    fail("required capability missing: nft atomic replace");
  }
  if (options.requireOpenSsl3 !== false && !profile.capabilities.openssl3) {
    fail("required capability missing: OpenSSL 3.x runtime");
  }
}

