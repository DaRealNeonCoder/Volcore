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

function fallbackHardware(): HardwareSnapshot {
  return {
    cpuName: "Unknown CPU",
    cpuCores: 0,
    ramTotalGb: 0,
    gpuName: "No GPU detected",
    gpuMemoryGb: null,
    storageTotalGb: 0,
    os: "Unknown OS",
  };
}

export async function detectHardware(): Promise<HardwareSnapshot> {
  try {
    const info = await invoke<TauriHardwareInfo>("detect_hardware");
    return mapHardwareInfo(info);
  } catch (error) {
    console.error("Failed to detect hardware:", error);
    return fallbackHardware();
  }
}

export async function reverifyHardware(): Promise<HardwareSnapshot> {
  try {
    const info = await invoke<TauriHardwareInfo>("reverify_hardware");
    return mapHardwareInfo(info);
  } catch (error) {
    console.error("Failed to re-verify hardware:", error);
    return fallbackHardware();
  }
}

export async function getHardwareFingerprint(): Promise<HardwareFingerprint> {
  try {
    const result = await invoke<HardwareFingerprint>("get_hardware_fingerprint");
    return result;
  } catch (error) {
    console.error("Failed to get hardware fingerprint:", error);
    // Return a fallback fingerprint
    return {
      fingerprint: "unknown",
      hardware: {
        cpu_name: "Unknown CPU",
        cpu_cores: 0,
        ram_total_gb: 0,
        gpu_name: "No GPU detected",
        gpu_memory_gb: null,
        storage_total_gb: 0,
        os: "Unknown OS",
      },
    };
  }
}
