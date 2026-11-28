import { dirExists, readText } from "../lib/fs";
import { runReadOnly } from "../lib/process";

export type PlatformProfile = {
  distro: string;
  majorVersion: number;
  architecture: "amd64" | "unsupported";
  capabilities: {
    nftables: boolean;
    systemd: boolean;
    openssl3: boolean;
    systemdRun: boolean;
    nftAtomicReplace: boolean;
  };
  capabilityDetails: {
    systemdReason: string;
    systemdState: string;
    pid1: string;
  };
};

function parseOsRelease(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const index = line.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const key = line.slice(0, index);
    let value = line.slice(index + 1);
    value = value.replace(/^"(.*)"$/, "$1");
    result[key] = value;
  }
  return result;
}

async function commandExists(command: string): Promise<boolean> {
  try {
    await runReadOnly`command -v ${command} >/dev/null 2>&1`;
    return true;
  } catch {
    return false;
  }
}

async function detectOpenSsl3(): Promise<boolean> {
  try {
    const output = await runReadOnly`openssl version`;
    return /^OpenSSL\s+3\./.test(output);
  } catch {
    return false;
  }
}

async function detectSystemd(): Promise<{ ok: boolean; reason: string; state: string; pid1: string }> {
  if (!(await commandExists("systemctl"))) {
    return { ok: false, reason: "systemctl not found", state: "unknown", pid1: "unknown" };
  }

  let pid1 = "unknown";
  try {
    pid1 = (await runReadOnly`ps -p 1 -o comm=`).trim();
  } catch {
    return { ok: false, reason: "unable to inspect PID 1", state: "unknown", pid1: "unknown" };
  }

  if (pid1 !== "systemd") {
    return { ok: false, reason: `PID 1 is ${pid1}, not systemd`, state: "unknown", pid1 };
  }

  if (!(await dirExists("/run/systemd/system"))) {
    return { ok: false, reason: "/run/systemd/system is missing", state: "unknown", pid1 };
  }

  let state = "unknown";
  try {
    state = (await runReadOnly`systemctl is-system-running || true`).trim();
  } catch {
    state = "unknown";
  }

  if (state !== "running" && state !== "degraded") {
    return { ok: false, reason: `systemd state is ${state || "unknown"}`, state, pid1 };
  }

  return { ok: true, reason: "ok", state, pid1 };
}

export async function getPlatformProfile(): Promise<PlatformProfile> {
  const osReleaseRaw = await readText("/etc/os-release");
  const parsed = parseOsRelease(osReleaseRaw);
  const distro = (parsed.ID || "").toLowerCase();
  const majorVersion = Number.parseInt((parsed.VERSION_ID || "").replace(/"/g, ""), 10);

  const archRaw = await runReadOnly`uname -m`;
  const architecture: PlatformProfile["architecture"] = archRaw.trim() === "x86_64" ? "amd64" : "unsupported";

  const nftables = await commandExists("nft");
  const systemdCheck = await detectSystemd();
  const systemd = systemdCheck.ok;
  const systemdRun = await commandExists("systemd-run");
  const openssl3 = await detectOpenSsl3();
  const nftAtomicReplace = nftables;

  return {
    distro,
    majorVersion,
    architecture,
    capabilities: {
      nftables,
      systemd,
      openssl3,
      systemdRun,
      nftAtomicReplace
    },
    capabilityDetails: {
      systemdReason: systemdCheck.reason,
      systemdState: systemdCheck.state,
      pid1: systemdCheck.pid1
    }
  };
}

