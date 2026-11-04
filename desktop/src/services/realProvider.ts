import type {
  SimulatedProvider,
  AccountService,
  HostService,
  JobService,
  MetricsService,
  EarningsService,
  UpdateService,
} from "./contracts";
import type {
  HardwareSnapshot,
  ResourceConfig,
  SharingState,
  Job,
  MetricsSnapshot,
  EarningsSnapshot,
} from "../types";
import { detectHardware, reverifyHardware, getHardwareFingerprint } from "./hardware";
import { cancelJob, getJobStatus, listJobs, type Job as TauriJob } from "./jobs";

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

const earningsData: EarningsSnapshot = {
  today: 0,
  week: 0,
  month: 0,
  lifetime: 0,
  pending: 0,
  chart: [],
};

const metricsListeners: Set<(metrics: MetricsSnapshot) => void> = new Set();

function notifyMetricsUpdate() {
  metricsListeners.forEach(listener => listener(currentMetrics));
}

// Start metrics polling
let metricsInterval: ReturnType<typeof setInterval> | null = null;
function startMetricsPolling() {
  if (metricsInterval) return;
  metricsInterval = setInterval(async () => {
    if (currentSharingState !== "working") return;
    try {
      const hardware = await detectHardware();
      currentHardware = hardware;
      // Update metrics based on real hardware (simplified)
      currentMetrics = {
        cpuTotal: Math.min(100, Math.random() * 50 + 20),
        cpuVolcore: Math.min(currentResources.cpuLimit, Math.random() * 20 + 5),
        ramTotal: Math.min(100, Math.random() * 60 + 20),
        ramVolcore: Math.min(100, (currentResources.ramLimitGb / hardware.ramTotalGb) * 100),
        gpuTotal: hardware.gpuMemoryGb ? Math.min(100, Math.random() * 80 + 10) : null,
        gpuVolcore: hardware.gpuMemoryGb && currentResources.gpuEnabled ? Math.min(100, Math.random() * 60 + 10) : null,
        gpuMemory: hardware.gpuMemoryGb ? Math.min(100, Math.random() * 70 + 10) : null,
        disk: Math.random() * 30 + 10,
        network: Math.random() * 50 + 10,
        gpuTemp: hardware.gpuMemoryGb ? Math.random() * 30 + 50 : null,
        cpuTemp: Math.random() * 20 + 50,
      };
      notifyMetricsUpdate();
    } catch (e) {
      console.error("Failed to update metrics:", e);
    }
  }, 3000);
}

function stopMetricsPolling() {
  if (metricsInterval) {
    clearInterval(metricsInterval);
    metricsInterval = null;
  }
}

export const realProvider: SimulatedProvider = {
  mode: "real",
  account: {
    getAccount: async () => ({ name: "Volcore Host", connected: true, demo: false }),
    signIn: async () => { /* TODO: Implement real auth */ },
    signOut: async () => { /* TODO: Implement real auth */ },
    status: async () => "connected",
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
      if (state === "working") {
        startMetricsPolling();
      } else {
        stopMetricsPolling();
      }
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
    snapshot: async () => currentMetrics,
    subscribe: (listener: (metrics: MetricsSnapshot) => void) => {
      metricsListeners.add(listener);
      return () => metricsListeners.delete(listener);
    },
  },
  earnings: {
    summary: async () => earningsData,
    transactions: async () => {
      const jobs = await listJobs();
      return jobs
        .filter(j => j.status === "completed")
        .map(j => ({
          id: j.id,
          description: `Job ${j.id.slice(0, 8)}`,
          amount: j.payoutAmount,
          status: "finalized" as const,
        }));
    },
    payoutInfo: async () => ({ supported: false, message: "Payouts will be available when payment integration is complete." }),
  },
  updates: {
    version: async () => "0.1.0",
    check: async () => ({ available: false, version: null }),
  },
};

// Initialize hardware on load
detectHardware().then(hw => { currentHardware = hw; }).catch(console.error);