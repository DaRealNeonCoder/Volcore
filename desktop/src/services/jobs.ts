import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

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
export const setProviderPolicy = (policy: ProviderPolicy) => invoke<void>("set_provider_policy", { policy });

export function onJobFinished(handler: (job: Job) => void): Promise<UnlistenFn> {
  return listen<Job>("job-finished", (event) => handler(event.payload));
}
