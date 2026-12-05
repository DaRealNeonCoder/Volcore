import { invoke, isTauri } from "@tauri-apps/api/core";

/** Seconds since the last keyboard or mouse input. Null outside Tauri, or when Windows cannot say. */
export async function idleSeconds(): Promise<number | null> {
  if (!isTauri()) return null;
  return invoke<number | null>("idle_seconds");
}

/** True when another foreground application is running fullscreen (e.g. a game). */
export async function isFullscreenApp(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>("fullscreen_active");
}
