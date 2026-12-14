import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveRuntime } from "./runtime.js";

const execFileAsync = promisify(execFile);

/**
 * Parses `llama-server --list-devices` stdout into structured device entries.
 * Example line:
 *   Vulkan0: NVIDIA GeForce RTX 4080 (16376 MiB, 14820 MiB free)
 */
export function parseDevicesOutput(stdout) {
  const devices = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("Available devices")) continue;
    const match = line.match(
      /^([A-Za-z0-9_-]+):\s+(.+?)\s+\((\d+)\s*MiB,\s*(\d+)\s*MiB\s+free\)$/i
    );
    if (match) {
      devices.push({
        id: match[1],
        name: match[2].trim(),
        totalMib: Number(match[3]),
        freeMib: Number(match[4]),
      });
    }
  }
  return devices;
}

export async function listDevices(llamaServerBin, { homeDir } = {}) {
  const resolved = resolveRuntime("llama-cpp", {
    explicitBin: llamaServerBin,
    homeDir,
  });
  const bin = resolved?.program || llamaServerBin || "llama-server";
  try {
    const { stdout } = await execFileAsync(bin, ["--list-devices"], {
      timeout: 30_000,
      windowsHide: true,
    });
    return parseDevicesOutput(stdout);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new Error(
        `Could not find "${bin}". Run \`volcore install llama.cpp\` or pass --llama-server <path>.`
      );
    }
    throw new Error(
      `Failed to run "${bin} --list-devices": ${err.message || err}`
    );
  }
}
