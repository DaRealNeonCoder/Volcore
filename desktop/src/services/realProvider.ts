import type {
  SimulatedProvider,
  AccountService,
  HostService,
  JobService,
  MetricsService,
  EarningsService,
  UpdateService,
  PayoutInfo,
} from "./contracts";
import type {
  HardwareSnapshot,
  ResourceConfig,
  SharingState,
  Job,
  MetricsSnapshot,
} from "../types";
import { detectHardware, reverifyHardware, getHardwareFingerprint } from "./hardware";
import { cancelJob, getJobStatus, listJobs, type Job as TauriJob } from "./jobs";
import {
  ensureEnrolled,
  forgetMachine,
  getProviderId,
  isConnected,
  requestEarnings,
  requestPayoutAccount,
  type PayoutAccountReply,
} from "./providerClient";
import { toEarningTransactions, toEarningsSnapshot } from "./earnings";
import { hostMetrics } from "./metrics";

// Convert Tauri Job to frontend Job type
function convertJob(tauriJob: TauriJob): Job {
  const statusMap: Record<TauriJob["status"], Job["status"]> = {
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
    demo: false,
    // Renter output stays private: the host UI shows status, not job output.
    detail: tauriJob.error ?? (tauriJob.timedOut ? "Stopped at its time limit" : "Sandboxed workload"),
  };
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/** Turns the server's payout-account answer into what the Earnings page shows. */
function payoutInfoFrom(reply: PayoutAccountReply): PayoutInfo {
  switch (reply.status) {
    case "ready":
      return { supported: true, message: "Your payout account is set up. Earnings are paid in batches once at least $1 is owed." };
    case "onboarding":
      return {
        supported: false,
        actionUrl: reply.url,
        message: "Finish setting up your payout account with Stripe to receive payouts. Copy the link below and open it in your browser.",
      };
    default:
      return { supported: false, message: reply.message };
  }
}

let currentHardware: HardwareSnapshot | null = null;
let currentMetrics: MetricsSnapshot = {
  cpuTotal: 0,
  cpuVolcore: 0,
  ramTotal: 0,
  ramVolcore: 0,
  gpuTotal: null,
  gpuVolcore: null,
  gpuMemory: null,
  disk: 0,
  network: 0,
  gpuTemp: null,
  cpuTemp: null,
};
let currentSharingState: SharingState = "ready";
let currentResources: ResourceConfig = {
  cpuLimit: 35,
  ramLimitGb: 12,
  gpuEnabled: true,
  storageLimitGb: 250,
  electricityRate: 0.16,
  pauseOnInput: false,
  pauseOnFullscreen: true,
  maxGpuTemp: 80,
  maxCpuTemp: 85,
};

const metricsListeners: Set<(metrics: MetricsSnapshot) => void> = new Set();

function notifyMetricsUpdate() {
  metricsListeners.forEach(listener => listener(currentMetrics));
}

/**
 * Takes a live sample from the native side. The app polls this while it is open,
 * whether or not sharing is on. A failed sample keeps the last good one, so the
 * dashboard never shows made-up numbers.
 */
async function sampleMetrics(): Promise<MetricsSnapshot> {
  try {
    const sample = await hostMetrics();
    if (sample) currentMetrics = sample;
  } catch (error) {
    console.error("Failed to read host metrics:", error);
  }
  notifyMetricsUpdate();
  return currentMetrics;
}

export const realProvider: SimulatedProvider = {
  mode: "real",
  account: {
    // A machine signs in by enrolling itself with the server (no user account yet).
    getAccount: async () => {
      const id = getProviderId();
      return { name: id ? `Volcore host ${id.slice(0, 12)}` : "This machine", connected: isConnected(), demo: false };
    },
    signIn: async () => {
      await ensureEnrolled();
    },
    // Signing out stops sharing and forgets this machine's credentials.
    signOut: async () => {
      await forgetMachine();
    },
    status: async () => (isConnected() ? "connected" : "disconnected"),
  },
  host: {
    register: async () => {
      currentHardware = await detectHardware();
      currentSharingState = "ready";
    },
    status: async () => currentSharingState,
    reportResources: async (resources: ResourceConfig) => {
      currentResources = resources;
    },
    updateConfig: async (resources: ResourceConfig) => {
      currentResources = resources;
    },
    reportOperationalStatus: async (state: SharingState) => {
      currentSharingState = state;
    },
  },
  jobs: {
    // Offers are accepted automatically by the native gate; nothing waits here.
    listAvailable: async () => [],
    listAssigned: async () => {
      const jobs = await listJobs();
      return jobs.filter(j => j.status === "running").map(convertJob);
    },
    accept: async () => {
      /* offers are verified and started by the native side */
    },
    decline: async (jobId: string) => {
      await cancelJob(jobId);
    },
    reportState: async (jobId: string, state: Job["status"]) => {
      // The Tauri backend manages job state
      const job = await getJobStatus(jobId);
      console.log(`Job ${jobId} state reported as ${state}, actual: ${job.status}`);
    },
    submitCompletion: async (jobId: string, result: string) => {
      // Job completion is handled by the backend
      console.log(`Job ${jobId} completed with result: ${result}`);
    },
    requestCancel: async (jobId: string) => {
      await cancelJob(jobId);
    },
    history: async () => {
      const jobs = await listJobs();
      return jobs.map(convertJob);
    },
  },
  metrics: {
    snapshot: sampleMetrics,
    subscribe: (listener: (metrics: MetricsSnapshot) => void) => {
      metricsListeners.add(listener);
      return () => metricsListeners.delete(listener);
    },
  },
  earnings: {
    // Earnings come from the server's ledger, not from local job records.
    summary: async () => toEarningsSnapshot(await requestEarnings()),
    transactions: async () => toEarningTransactions(await requestEarnings()),
    payoutInfo: async (): Promise<PayoutInfo> => {
      try {
        return payoutInfoFrom(await requestPayoutAccount());
      } catch (error) {
        return { supported: false, message: error instanceof Error ? error.message : "Payout status is unavailable right now." };
      }
    },
  },
  updates: {
    version: async () => "0.1.0",
    check: async () => ({ available: false, version: null }),
  },
};

// Initialize hardware on load
detectHardware().then(hw => { currentHardware = hw; }).catch(console.error);
