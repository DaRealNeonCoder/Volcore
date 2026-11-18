import { invoke } from "@tauri-apps/api/core";
import type { MetricsSnapshot } from "../types";
import { isNativeShell } from "./hardware";

/**
 * Takes one live sample of this machine's CPU, memory, GPU, disk and network.
 * Returns null in the browser preview, where there is no native side to measure.
 */
export async function hostMetrics(): Promise<MetricsSnapshot | null> {
  if (!isNativeShell()) return null;
  return invoke<MetricsSnapshot>("host_metrics");
}
