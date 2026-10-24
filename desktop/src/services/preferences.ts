import type { PersistedPreferences } from "../types";

const storageKey = "volcore-host-preferences";

export async function loadPreferences(fallback: PersistedPreferences): Promise<PersistedPreferences> {
  try {
    const { load } = await import("@tauri-apps/plugin-store");
    const store = await load("volcore-preferences.json", { autoSave: true });
    const stored = await store.get<Partial<PersistedPreferences>>(storageKey);
    if (stored) return { ...fallback, ...stored };
  } catch {
    // Browser preview and older native shells use the localStorage fallback below.
  }
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return fallback;
    return { ...fallback, ...(parsed as Partial<PersistedPreferences>) };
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
    // Browser preview and older native shells use the localStorage fallback below.
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // Persistence is best effort when storage is blocked by the host environment.
  }
}
