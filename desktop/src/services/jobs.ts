import { invoke } from "@tauri-apps/api/core";

export interface Job {
  id: string;
  name: string;
  script: string;
  status: "pending" | "running" | "completed" | "failed" | "cancelled";
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  gpuEnabled: boolean;
  cpuLimit: number;
  memoryLimitMb: number;
  payoutAmount: number;
  billedAmount: number;
}

export interface CreateJobParams {
  name: string;
  script: string;
  gpuEnabled: boolean;
  cpuLimit: number;
  memoryLimitMb: number;
  payoutAmount: number;
}

export async function createJob(params: CreateJobParams): Promise<Job> {
  return await invoke<Job>("create_job", params);
}

export async function startJob(jobId: string): Promise<Job> {
  return await invoke<Job>("start_job", { jobId });
}

export async function stopJob(jobId: string): Promise<Job> {
  return await invoke<Job>("stop_job", { jobId });
}

export async function getJobStatus(jobId: string): Promise<Job> {
  return await invoke<Job>("get_job_status", { jobId });
}

export async function listJobs(): Promise<Job[]> {
  return await invoke<Job[]>("list_jobs");
}