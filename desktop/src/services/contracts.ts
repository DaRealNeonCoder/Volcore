import type { EarningsSnapshot, HardwareSnapshot, Job, MetricsSnapshot, ResourceConfig, SharingState } from "../types";

export interface AccountService {
  getAccount(): Promise<{ name: string; connected: boolean; demo: boolean }>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  status(): Promise<"connected" | "disconnected" | "unavailable">;
}

export interface HostService {
  register(): Promise<void>;
  status(): Promise<SharingState>;
  reportResources(resources: ResourceConfig): Promise<void>;
  updateConfig(resources: ResourceConfig): Promise<void>;
  reportOperationalStatus(state: SharingState): Promise<void>;
}

export interface JobService {
  listAvailable(): Promise<Job[]>;
  listAssigned(): Promise<Job[]>;
  accept(jobId: string): Promise<void>;
  decline(jobId: string, reason: string): Promise<void>;
  reportState(jobId: string, state: Job["status"]): Promise<void>;
  submitCompletion(jobId: string, result: string): Promise<void>;
  requestCancel(jobId: string): Promise<void>;
  history(): Promise<Job[]>;
}

export interface MetricsService {
  snapshot(): Promise<MetricsSnapshot>;
  subscribe(listener: (metrics: MetricsSnapshot) => void): () => void;
}

/** Whether money can reach this machine, and what the owner must do first. */
export interface PayoutInfo {
  supported: boolean;
  message: string;
  /** Stripe's hosted onboarding link while the owner still has to finish setting up the account. */
  actionUrl?: string | null;
}

export interface EarningsService {
  summary(): Promise<EarningsSnapshot>;
  transactions(): Promise<Array<{ id: string; description: string; amount: number; status: "estimated" | "finalized" }>>;
  payoutInfo(): Promise<PayoutInfo>;
}

export interface UpdateService {
  version(): Promise<string>;
  check(): Promise<{ available: boolean; version: string | null }>;
}

export interface SimulatedProvider {
  readonly mode: "demo" | "real";
  readonly account: AccountService;
  readonly host: HostService;
  readonly jobs: JobService;
  readonly metrics: MetricsService;
  readonly earnings: EarningsService;
  readonly updates: UpdateService;
}
