import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Job as DashboardJob } from "../types";

/** A job as tracked by the native host. Jobs only exist after the native side
 *  has verified the server's signature and run them in the sandbox. */
export interface Job {
  id: string;
  image: string;
  status: "running" | "completed" | "failed" | "cancelled";
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  gpuEnabled: boolean;
  cpusMilli: number;
  memoryMb: number;
  network: "none" | "egress";
  payoutAmount: number;
  timedOut: boolean;
  outputTruncated: boolean;
  error: string | null;
}

/** Signed envelope exactly as the server sent it. */
export interface SignedJobOffer {
  payload: string;
  signature: string;
}

export interface ProviderPolicy {
  maxCpusMilli: number;
  maxMemoryMb: number;
  maxScratchMb: number;
  maxTimeoutSecs: number;
  allowGpu: boolean;
  allowEgress: boolean;
}

export const submitJobOffer = (offer: SignedJobOffer) => invoke<Job>("submit_job_offer", { offer });
export const cancelJob = (jobId: string) => invoke<void>("cancel_job", { jobId });
export const getJobStatus = (jobId: string) => invoke<Job>("get_job_status", { jobId });
export const listJobs = () => invoke<Job[]>("list_jobs");

/** A finished job's files from /out, base64 encoded. Each job's files are handed over once. */
export interface JobOutputsPayload {
  files: { name: string; contentBase64: string }[];
  /** Why some files were not returned (limits, links, odd names). */
  notes: string[];
}
export const takeJobOutputs = (jobId: string) => invoke<JobOutputsPayload>("take_job_outputs", { jobId });
export const setProviderPolicy = (policy: ProviderPolicy) => invoke<void>("set_provider_policy", { policy });

export function onJobFinished(handler: (job: Job) => void): Promise<UnlistenFn> {
  return listen<Job>("job-finished", (event) => handler(event.payload));
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function toDashboardJob(tauriJob: Job): DashboardJob {
  const statusMap: Record<Job["status"], DashboardJob["status"]> = {
    running: "running",
    completed: "completed",
    failed: "failed",
    cancelled: "cancelled",
  };
  const image = tauriJob.image.split("@")[0].split("/").slice(-1)[0];

  return {
    id: tauriJob.id,
    name: `${image} job`,
    type: tauriJob.gpuEnabled ? "GPU workload" : "CPU workload",
    status: statusMap[tauriJob.status] ?? "queued",
    startedAt: tauriJob.startedAt ? new Date(tauriJob.startedAt * 1000).toLocaleString() : "Waiting",
    runtime: tauriJob.startedAt && tauriJob.completedAt
      ? formatDuration(tauriJob.completedAt - tauriJob.startedAt)
      : tauriJob.startedAt
        ? formatDuration(Date.now() / 1000 - tauriJob.startedAt)
        : "—",
    allocation: `${tauriJob.gpuEnabled ? "GPU + " : ""}${tauriJob.cpusMilli / 1000} CPU · ${Math.round(tauriJob.memoryMb / 1024 * 10) / 10} GB`,
    progress: tauriJob.status === "completed" ? 100 : null,
    earnings: tauriJob.payoutAmount,
    // Renter output stays private: the host UI shows status, not job output.
    detail: tauriJob.error ?? (tauriJob.timedOut ? "Stopped at its time limit" : "Sandboxed workload"),
  };
}
