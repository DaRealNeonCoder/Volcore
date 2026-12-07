// Browser-side helpers shared by the renter workspace. Everything goes through
// this website's own /api routes, which check the session and forward to the
// coordination server. Amounts are internal credits, not payments.

export async function renterApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `The request failed (${response.status}).`);
  return data;
}

/** Credits with up to six decimals, trailing zeros dropped (0.1 -> "0.1", 0 -> "0"). */
export function formatCredits(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  const fixed = amount.toFixed(6).replace(/\.?0+$/, "");
  return fixed === "" || fixed === "-0" ? "0" : fixed;
}

export type JobStatus = "offered" | "running" | "completed" | "failed" | "cancelled" | "declined" | "expired";

export type RenterJob = {
  id: string;
  providerId: string;
  status: JobStatus;
  image: string;
  limits: { cpusMilli: number; memoryMb: number; timeoutSecs: number; gpu: boolean };
  network: "none" | "egress";
  payoutAmount: number;
  billedAmount: number | null;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  error: string | null;
  result: { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; outputTruncated: boolean; outputNotes?: string[] } | null;
  /** Files the job left in /out. Each one downloads from /api/renter/jobs/{id}/outputs/{name}. */
  outputs?: { name: string; size: number; sha256: string }[];
};

export type BillingEntry = {
  type: "grant" | "reserve" | "settle";
  amount: number;
  released?: number;
  holdId?: string;
  at: string;
  status: "granted" | "reserved" | "charged";
};

export type BillingSummary = {
  credits: number;
  reserved: number;
  available: number;
  charged: number;
  entries: BillingEntry[];
};

/** Locally hosted model advertised by a provider for OpenAI-compatible inference. */
export type LiveHostInference = {
  modelId: string;
  displayName: string;
  quant: string | null;
  contextLength: number;
  maxOutputTokens: number;
  maxConcurrent: number;
  activeRequests: number;
  available: boolean;
  pricing: {
    inputPerMillion: number;
    outputPerMillion: number;
  };
};

/** A machine on the Volcore network, as the coordination server describes it publicly. */
export type LiveHost = {
  id: string;
  status: "online" | "busy" | "offline";
  tier: "community" | "verified";
  trustScore?: number;
  hardware: {
    cpuName?: string;
    cpuCores?: number | null;
    ramTotalGb?: number | null;
    storageTotalGb?: number | null;
    gpuName?: string;
    gpuMemoryGb?: number | null;
    os?: string;
  } | null;
  gpuAvailable: boolean;
  inference?: LiveHostInference | null;
  lastSeen?: number | null;
  /** Renter price per runtime hour, USD. */
  rates?: { cpuPerHour: number; gpuPerHour: number };
};

export const ACTIVE_STATUSES: ReadonlySet<JobStatus> = new Set(["offered", "running"]);

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  offered: "Waiting for a host to start it",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  declined: "Declined by the host",
  expired: "Host did not start it in time",
};

/** Earnings a host has recorded, in USD. Pending is owed; paid has been sent. */
export type HostEarnings = {
  pending: number;
  held: number;
  batched: number;
  paid: number;
  recorded: number;
  lifetime: number;
  entries: { jobId: string; amount: number; status: string; at: number }[];
};

/** A machine this renter linked from the desktop app. */
export type LinkedHost = LiveHost & {
  quarantined: boolean;
  quarantineReason: string | null;
  completedJobs: number;
  earnings: HostEarnings;
};

export type FavoriteHost = { providerId: string; savedAt: number; host: LiveHost };

export const HOST_STATUS_LABEL: Record<LiveHost["status"], string> = {
  online: "Online",
  busy: "Busy with a job",
  offline: "Offline",
};

/** The machine's headline: its GPU when it has one, otherwise its CPU. */
export function hostTitle(host: LiveHost): string {
  const hardware = host.hardware;
  if (!hardware) return "Machine";
  if (hardware.gpuName && hardware.gpuName !== "No GPU detected") return hardware.gpuName;
  return hardware.cpuName ?? "Machine";
}

/** Hardware in one line, skipping anything the host did not report. */
export function hostSpecLine(host: LiveHost): string {
  const hardware = host.hardware;
  if (!hardware) return "Hardware not reported yet";
  const parts = [
    hardware.cpuName,
    hardware.cpuCores ? `${hardware.cpuCores} cores` : null,
    hardware.ramTotalGb ? `${hardware.ramTotalGb} GB RAM` : null,
    hardware.gpuMemoryGb ? `${hardware.gpuMemoryGb} GB VRAM` : null,
    hardware.storageTotalGb ? `${Math.round(hardware.storageTotalGb)} GB storage` : null,
  ];
  return parts.filter((part): part is string => Boolean(part)).join(" · ");
}

/** A readable time, or a dash when the value is missing. */
export function formatWhen(ms: number | null | undefined): string {
  return ms ? new Date(ms).toLocaleString() : "—";
}

/** Dollars with two decimals. Host earnings and listing prices are in USD. */
export function formatUsd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  return `$${amount.toFixed(2)}`;
}
