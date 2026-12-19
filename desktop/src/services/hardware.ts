import { invoke } from "@tauri-apps/api/core";
import type { HardwareSnapshot } from "../types";

export interface TauriHardwareInfo {
  cpu_name: string;
  cpu_cores: number;
  ram_total_gb: number;
  gpu_name: string;
  gpu_memory_gb: number | null;
  storage_total_gb: number;
  os: string;
}

export interface HardwareFingerprint {
  fingerprint: string;
  hardware: TauriHardwareInfo;
}

export function isNativeShell(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function isPortableDesktop(): boolean {
  return isNativeShell() && !/Windows/i.test(navigator.userAgent);
}

function mapHardwareInfo(info: TauriHardwareInfo): HardwareSnapshot {
  return {
    cpuName: info.cpu_name,
    cpuCores: info.cpu_cores,
    ramTotalGb: Math.round(info.ram_total_gb * 10) / 10,
    gpuName: info.gpu_name,
    gpuMemoryGb: info.gpu_memory_gb ? Math.round(info.gpu_memory_gb * 10) / 10 : null,
    storageTotalGb: Math.round(info.storage_total_gb),
    os: info.os,
  };
}

export async function detectHardware(): Promise<HardwareSnapshot> {
  if (!isNativeShell()) {
    throw new Error("Hardware detection requires the Volcore Host desktop app.");
  }
  const info = await invoke<TauriHardwareInfo>("detect_hardware");
  return mapHardwareInfo(info);
}

/**
 * Fresh hardware read for an explicit re-verification. Throws when the
 * hardware cannot be read: callers must not treat that as a match.
 */
export async function reverifyHardware(): Promise<HardwareFingerprint> {
  if (!isNativeShell()) {
    throw new Error("Hardware verification requires the Volcore Host desktop app.");
  }
  try {
    return await invoke<HardwareFingerprint>("reverify_hardware");
  } catch (error) {
    console.error("Failed to re-verify hardware:", error);
    throw new Error("Could not read this machine's hardware.");
  }
}

/** Fingerprint of the current hardware. Throws when it cannot be read; never returns a made-up value. */
export async function getHardwareFingerprint(): Promise<HardwareFingerprint> {
  if (!isNativeShell()) {
    throw new Error("Hardware verification requires the Volcore Host desktop app.");
  }
  try {
    return await invoke<HardwareFingerprint>("get_hardware_fingerprint");
  } catch (error) {
    console.error("Failed to get hardware fingerprint:", error);
    throw new Error("Could not read this machine's hardware.");
  }
}
