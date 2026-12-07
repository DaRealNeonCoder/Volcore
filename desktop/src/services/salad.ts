import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isNativeShell } from "./hardware";

/** What the Salad backup is doing, as reported by the native host. */
export type SaladPhase = "off" | "earning" | "paused-for-job" | "error";

export interface SaladStatus {
  installed: boolean;
  backupOn: boolean;
  saladRunning: boolean;
  gpuUsedMib: number | null;
  gpuIdle: boolean;
  jobRunning: boolean;
  phase: SaladPhase;
  message: string;
}

const browserSaladStatus: SaladStatus = {
  installed: false,
  backupOn: false,
  saladRunning: false,
  gpuUsedMib: null,
  gpuIdle: false,
  jobRunning: false,
  phase: "off",
  message: "Salad backup is managed inside the Volcore Host desktop app.",
};

export const saladStatus = async () =>
  isNativeShell() ? invoke<SaladStatus>("salad_status") : browserSaladStatus;
export const setSaladBackup = async (enabled: boolean) => {
  if (!isNativeShell()) return;
  return invoke<void>("salad_set_backup", { enabled });
};

/** Fires whenever the native host's Salad state changes (not on every poll). */
export async function onSaladStatus(handler: (status: SaladStatus) => void): Promise<UnlistenFn> {
  if (!isNativeShell()) return () => undefined;
  return listen<SaladStatus>("salad-status", (event) => handler(event.payload));
}

/** Short badge for the Settings card. */
export function saladBadge(status: SaladStatus | null): string {
  if (!status) return "Checking";
  if (status.message.includes("desktop app")) return "Desktop only";
  if (!status.installed && !status.saladRunning) return "Not installed";
  if (!status.backupOn) return status.saladRunning ? "Running" : "Off";
  if (status.phase === "error") return "Needs attention";
  if (status.phase === "paused-for-job") return "Paused for job";
  return status.saladRunning ? "Earning" : "Starting";
}

export interface SaladActivity {
  title: string;
  detail: string;
  tone: "positive" | "neutral" | "warning";
}

/** Activity-log entry for a phase change worth telling the owner about, or null. */
export function saladActivityFor(previous: SaladStatus | null, next: SaladStatus): SaladActivity | null {
  if (previous?.phase === next.phase) return null;
  if (next.phase === "paused-for-job") {
    return {
      title: "Salad paused for a Volcore job",
      detail: "Salad was closed so the GPU is free for this job. It starts again when the job ends.",
      tone: "neutral",
    };
  }
  if (next.phase === "error") {
    return { title: "Salad backup needs attention", detail: next.message, tone: "warning" };
  }
  if (next.phase === "earning" && (previous?.phase === "paused-for-job" || previous?.phase === "error")) {
    return { title: "Salad is earning again", detail: next.message, tone: "positive" };
  }
  return null;
}
