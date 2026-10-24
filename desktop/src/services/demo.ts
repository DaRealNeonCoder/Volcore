import type {
  ActivityEvent,
  EarningsSnapshot,
  HardwareSnapshot,
  Job,
  MetricsSnapshot,
  ResourceConfig,
} from "../types";

export const defaultResources: ResourceConfig = {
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

export const demoHardware: HardwareSnapshot = {
  cpuName: "AMD Ryzen 9 7900X",
  cpuCores: 12,
  ramTotalGb: 32,
  gpuName: "NVIDIA GeForce RTX 4080",
  gpuMemoryGb: 16,
  storageTotalGb: 2000,
  os: "Windows 11",
};

export const demoEarnings: EarningsSnapshot = {
  today: 3.84,
  week: 21.67,
  month: 68.24,
  lifetime: 412.58,
  pending: 8.42,
  chart: [18, 31, 25, 42, 38, 56, 51, 68, 59, 75, 72, 88, 82, 96],
};

export const demoJobs: Job[] = [
  {
    id: "job_7F3A2",
    name: "Llama 3.1 batch inference",
    type: "AI inference",
    status: "running",
    startedAt: "Today, 10:42 AM",
    runtime: "01:18:42",
    allocation: "GPU · 9.6 GB VRAM",
    progress: 64,
    earnings: 1.84,
    demo: true,
    detail: "A simulated inference batch using the configured GPU share.",
  },
  {
    id: "job_5C91D",
    name: "Product render frames",
    type: "3D rendering",
    status: "queued",
    startedAt: "Waiting for capacity",
    runtime: "—",
    allocation: "GPU · 6.1 GB VRAM",
    progress: null,
    earnings: 0.92,
    demo: true,
    detail: "Queued until the simulated runtime has an available GPU slot.",
  },
  {
    id: "job_2B84A",
    name: "Protein folding sample",
    type: "Scientific compute",
    status: "completed",
    startedAt: "Yesterday, 8:11 PM",
    runtime: "02:24:09",
    allocation: "CPU · 4 cores",
    progress: 100,
    earnings: 4.12,
    demo: true,
    detail: "Completed successfully in the simulated runtime.",
  },
];

export const demoActivity: ActivityEvent[] = [
  {
    id: "activity-1",
    category: "sharing",
    title: "Sharing started",
    detail: "Volcore is accepting demo workloads within your resource limits.",
    time: "Just now",
    tone: "positive",
  },
  {
    id: "activity-2",
    category: "job",
    title: "Job progress reported",
    detail: "job_7F3A2 reported 64% progress from the simulated runtime.",
    time: "4 min ago",
    tone: "neutral",
  },
  {
    id: "activity-3",
    category: "earnings",
    title: "Estimated earnings updated",
    detail: "Today’s estimate increased by $0.42. Finalized payouts are not available in demo mode.",
    time: "18 min ago",
    tone: "neutral",
  },
  {
    id: "activity-4",
    category: "system",
    title: "Hardware scan complete",
    detail: "Detected CPU, memory, storage, and an NVIDIA GPU. Temperature readings are demo data.",
    time: "Today, 10:41 AM",
    tone: "positive",
  },
];

export function demoMetrics(tick = 0): MetricsSnapshot {
  const wobble = Math.sin(tick / 2) * 4;
  return {
    cpuTotal: Math.round(42 + wobble),
    cpuVolcore: Math.round(12 + wobble / 2),
    ramTotal: 58,
    ramVolcore: 22,
    gpuTotal: Math.round(71 + wobble),
    gpuVolcore: Math.round(54 + wobble / 2),
    gpuMemory: 61,
    disk: 18,
    network: 34,
    gpuTemp: 67,
    cpuTemp: 63,
  };
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

export function estimateNet(earnings: number, watts: number, hours: number, rate: number): number {
  const electricityCost = (watts / 1000) * hours * rate;
  return Math.max(0, earnings - electricityCost);
}

export function canResumeFromTemperature(metrics: MetricsSnapshot, resources: ResourceConfig): boolean {
  const gpuSafe = metrics.gpuTemp === null || metrics.gpuTemp <= resources.maxGpuTemp - 5;
  const cpuSafe = metrics.cpuTemp === null || metrics.cpuTemp <= resources.maxCpuTemp - 5;
  return gpuSafe && cpuSafe;
}
