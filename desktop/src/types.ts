import type { AutomationRule } from "./services/automation";
import type { ShortcutMap } from "./services/shortcuts";

export type Page = "overview" | "local-ai" | "resources" | "jobs" | "earnings" | "settings";

export type SharingState = "not-configured" | "ready" | "working" | "paused";
export type JobStatus = "running" | "queued" | "completed" | "failed" | "cancelled";
export type ActivityCategory = "sharing" | "job" | "settings" | "earnings" | "system";

export interface ResourceConfig {
  cpuLimit: number;
  ramLimitGb: number;
  gpuEnabled: boolean;
  electricityRate: number;
  pauseOnFullscreen: boolean;
  maxGpuTemp: number;
  maxCpuTemp: number;
}

export interface HardwareSnapshot {
  cpuName: string;
  cpuCores: number;
  ramTotalGb: number;
  gpuName: string;
  gpuMemoryGb: number | null;
  storageTotalGb: number;
  os: string;
}

export interface MetricsSnapshot {
  cpuTotal: number;
  cpuVolcore: number;
  ramTotal: number;
  ramVolcore: number;
  gpuTotal: number | null;
  gpuVolcore: number | null;
  gpuMemory: number | null;
  disk: number;
  network: number;
  gpuTemp: number | null;
  cpuTemp: number | null;
}

export interface Job {
  id: string;
  name: string;
  type: string;
  status: JobStatus;
  startedAt: string;
  runtime: string;
  allocation: string;
  progress: number | null;
  earnings: number;
  detail: string;
}

export interface ActivityEvent {
  id: string;
  category: ActivityCategory;
  title: string;
  detail: string;
  time: string;
  tone: "positive" | "neutral" | "warning";
}

export interface EarningsSnapshot {
  today: number;
  week: number;
  month: number;
  lifetime: number;
  pending: number;
  chart: number[];
}

export interface PersistedPreferences {
  setupComplete: boolean;
  accountName: string;
  sharingState: SharingState;
  resources: ResourceConfig;
  hardwareFingerprint: string | null;
  /** Run the owner's Salad app while Volcore is connected and no Volcore job needs the GPU. */
  saladBackup: boolean;
  /** Start marketplace sharing when the app opens, once the hardware check has passed. */
  startSharingOnLaunch: boolean;
  /** Schedules. When windows overlap, the first enabled rule in the list that is open wins the GPU. */
  automation: AutomationRule[];
  /** Configurable keyboard shortcuts for navigation and quick actions. */
  shortcuts: ShortcutMap;
}

export interface HardwareFingerprint {
  fingerprint: string;
  hardware: {
    cpu_name: string;
    cpu_cores: number;
    ram_total_gb: number;
    gpu_name: string;
    gpu_memory_gb: number | null;
    storage_total_gb: number;
    os: string;
  };
}
