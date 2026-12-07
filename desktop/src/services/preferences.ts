import type { PersistedPreferences, ResourceConfig } from "../types";
import { sanitizeShortcuts } from "./shortcuts";

const storageKey = "volcore-host-preferences";

function sanitizeResources(
  stored: Partial<ResourceConfig> | undefined,
  fallback: ResourceConfig,
): ResourceConfig {
  return {
    cpuLimit: typeof stored?.cpuLimit === "number" ? stored.cpuLimit : fallback.cpuLimit,
    ramLimitGb: typeof stored?.ramLimitGb === "number" ? stored.ramLimitGb : fallback.ramLimitGb,
    gpuEnabled: typeof stored?.gpuEnabled === "boolean" ? stored.gpuEnabled : fallback.gpuEnabled,
    electricityRate: typeof stored?.electricityRate === "number" ? stored.electricityRate : fallback.electricityRate,
    pauseOnFullscreen: typeof stored?.pauseOnFullscreen === "boolean" ? stored.pauseOnFullscreen : fallback.pauseOnFullscreen,
    maxGpuTemp: typeof stored?.maxGpuTemp === "number" ? stored.maxGpuTemp : fallback.maxGpuTemp,
    maxCpuTemp: typeof stored?.maxCpuTemp === "number" ? stored.maxCpuTemp : fallback.maxCpuTemp,
  };
}

function mergePreferences(
  stored: Partial<PersistedPreferences>,
  fallback: PersistedPreferences,
): PersistedPreferences {
  const accountName =
    stored.accountName && stored.accountName !== "Demo Host"
      ? stored.accountName
      : fallback.accountName;
  const hardwareFingerprint =
    stored.hardwareFingerprint && stored.hardwareFingerprint !== "browser-preview"
      ? stored.hardwareFingerprint
      : null;

  return {
    ...fallback,
    ...stored,
    accountName,
    hardwareFingerprint,
    resources: sanitizeResources(stored.resources, fallback.resources),
    automation: Array.isArray(stored.automation) ? stored.automation : fallback.automation,
    shortcuts: sanitizeShortcuts(stored.shortcuts),
  };
}

export async function loadPreferences(fallback: PersistedPreferences): Promise<PersistedPreferences> {
  try {
    const { load } = await import("@tauri-apps/plugin-store");
    const store = await load("volcore-preferences.json", { autoSave: true });
    const stored = await store.get<Partial<PersistedPreferences>>(storageKey);
    if (stored) return mergePreferences(stored, fallback);
  } catch {
    // Older native shells or browser preview fall back to localStorage below.
  }
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return fallback;
    return mergePreferences(parsed as Partial<PersistedPreferences>, fallback);
  } catch {
    return fallback;
  }
}

export async function savePreferences(preferences: PersistedPreferences): Promise<void> {
  try {
    const { load } = await import("@tauri-apps/plugin-store");
    const store = await load("volcore-preferences.json", { autoSave: true });
    await store.set(storageKey, preferences);
    await store.save();
  } catch {
    // Best-effort persistence fallback below.
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // Persistence is best effort when storage is blocked by the host environment.
  }
}
