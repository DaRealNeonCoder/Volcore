import type { HardwareSnapshot } from "../types";
import {
  cancelJob,
  onJobFinished,
  setProviderPolicy,
  submitJobOffer,
  takeJobOutputs,
  type Job,
  type ProviderPolicy,
  type SignedJobOffer,
} from "./jobs";
import { clearCredentials, getCredentials, sandboxStatus, saveCredentials, sandboxProblem, type ProviderCredentials, type SandboxReport } from "./sandbox";
import type { ServerEarnings } from "./earnings";

const SERVER_URL = (import.meta.env.VITE_VOLCORE_SERVER_URL as string | undefined) || "http://localhost:3001";
const WS_URL = SERVER_URL.replace(/^http/, "ws");
const HEARTBEAT_MS = 30_000;
const SANDBOX_REPORT_MS = 5 * 60_000;
/** Close codes from the server that mean "do not reconnect". */
const FATAL_CLOSE = new Set([4401, 4403]);

if (import.meta.env.PROD && !SERVER_URL.startsWith("https://")) {
  console.error("VITE_VOLCORE_SERVER_URL must use https:// in production builds");
}

export interface ProviderResources {
  cpuLimit: number;
  ramLimitGb: number;
  gpuEnabled: boolean;
  storageLimitGb: number;
  electricityRate: number;
  pauseOnInput: boolean;
  pauseOnFullscreen: boolean;
  maxGpuTemp: number;
  maxCpuTemp: number;
}

type MessageHandler = (message: { event: string; data: unknown }) => void;

let ws: WebSocket | null = null;
let credentials: ProviderCredentials | null = null;
let hardware: HardwareSnapshot | null = null;
let policy: ProviderPolicy | null = null;
let lastSandbox: SandboxReport | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let sandboxTimer: ReturnType<typeof setInterval> | null = null;
let unlistenJobs: (() => void) | null = null;
let stopped = true;
const handlers: MessageHandler[] = [];
let earningsWaiters: Array<(data: ServerEarnings) => void> = [];
const payoutWaiters: Array<(data: PayoutAccountReply) => void> = [];
const inviteWaiters: Array<(data: InviteResult) => void> = [];
const linkCodeWaiters: Array<(data: LinkCodeReply) => void> = [];

/** The server's answer to a request for a website link code. */
export type LinkCodeReply =
  | { ok: true; code: string; expiresAt: number }
  | { ok: false; error: string };

/** The server's answer about this machine's payout account. */
export type PayoutAccountReply =
  | { status: "ready" }
  | { status: "onboarding"; url: string; expiresAt: number | null }
  | { status: "unavailable" | "error"; message: string };

export interface InviteResult {
  ok: boolean;
  tier?: string;
  error?: string;
}

export function addMessageHandler(handler: MessageHandler) {
  handlers.push(handler);
}

export function removeMessageHandler(handler: MessageHandler) {
  const i = handlers.indexOf(handler);
  if (i >= 0) handlers.splice(i, 1);
}

/** What this machine will accept, derived from the user's sharing settings.
 *  Job scratch space lives in RAM, so memory and scratch split the RAM budget. */
export function policyFrom(resources: ProviderResources, hw: HardwareSnapshot, sandbox: SandboxReport): ProviderPolicy {
  const ramMb = Math.max(0, Math.floor(resources.ramLimitGb * 1024));
  return {
    maxCpusMilli: Math.max(0, Math.floor((hw.cpuCores * resources.cpuLimit) / 100) * 1000),
    maxMemoryMb: Math.floor(ramMb * 0.75),
    maxScratchMb: Math.min(65536, Math.floor(ramMb * 0.25)),
    maxTimeoutSecs: 24 * 3600,
    allowGpu: resources.gpuEnabled && sandbox.gpu,
    allowEgress: true,
  };
}

function send(event: string, data: unknown) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event, data }));
}

async function enroll(): Promise<ProviderCredentials> {
  const res = await fetch(`${SERVER_URL}/api/providers/enroll`, { method: "POST" });
  if (!res.ok) throw new Error(`Could not register this machine with Volcore (${res.status})`);
  const body = (await res.json()) as ProviderCredentials;
  await saveCredentials(body);
  return body;
}

async function reportSandbox() {
  lastSandbox = await sandboxStatus();
  // "integrity: false" quarantines the machine, so only claim it when the VM
  // exists and its security files differ (not when it is merely absent/off).
  const integrity = !lastSandbox.installed || lastSandbox.problems.every((p) => !/modified|missing|runner version/.test(p));
  send("sandbox_report", {
    ok: sandboxProblem(lastSandbox) === null,
    integrity,
    problems: lastSandbox.problems,
    tamperEvents: lastSandbox.tamperEvents,
    gpu: lastSandbox.gpu,
  });
  return lastSandbox;
}

async function handleOffer(data: { jobId: string; offer: SignedJobOffer }) {
  try {
    // The native side verifies the signature, the manifest, this machine's
    // limits and the sandbox's integrity before anything runs.
    await submitJobOffer(data.offer);
    send("job_start", { jobId: data.jobId });
  } catch (error) {
    send("job_decline", { jobId: data.jobId, reason: String(error).slice(0, 300) });
    // A failed integrity check must reach the server right away.
    void reportSandbox();
  }
}

async function reportResult(job: Job) {
  // Output files are read once the job has ended. If that fails, the result
  // still goes to the server, with a note saying so.
  const outputs = await takeJobOutputs(job.id).catch(() => ({
    files: [],
    notes: ["the output files could not be read on this machine"],
  }));
  send("job_result", {
    jobId: job.id,
    exitCode: job.exitCode,
    stdout: job.stdout,
    stderr: job.error ? `${job.stderr}\n${job.error}` : job.stderr,
    timedOut: job.timedOut,
    outputTruncated: job.outputTruncated,
    outputs: outputs.files,
    outputNotes: outputs.notes,
  });
}

function connect() {
  if (stopped || !credentials) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  const socket = new WebSocket(`${WS_URL}/ws/provider`);
  ws = socket;

  socket.onopen = () => {
    // Credentials go in the first message, never the URL (URLs end up in logs).
    socket.send(JSON.stringify({ event: "auth", data: credentials }));
  };

  socket.onmessage = (event) => {
    let message: { event: string; data: any };
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    handlers.forEach((h) => h(message));
    switch (message.event) {
      case "auth_ok":
        send("provider_register", { hardware, policy });
        void reportSandbox();
        break;
      case "job_offer":
        void handleOffer(message.data);
        break;
      case "provider_earnings": {
        const waiters = earningsWaiters;
        earningsWaiters = [];
        waiters.forEach((resolve) => resolve(message.data as ServerEarnings));
        break;
      }
      case "payout_account": {
        const waiters = payoutWaiters.splice(0);
        waiters.forEach((resolve) => resolve(message.data as PayoutAccountReply));
        break;
      }
      case "invite_result": {
        const waiters = inviteWaiters.splice(0);
        waiters.forEach((resolve) => resolve(message.data as InviteResult));
        break;
      }
      case "link_code": {
        const waiters = linkCodeWaiters.splice(0);
        waiters.forEach((resolve) => resolve(message.data as LinkCodeReply));
        break;
      }
      case "job_cancel":
        void cancelJob(message.data.jobId).catch(() => undefined);
        break;
    }
  };

  socket.onclose = (event) => {
    if (ws === socket) ws = null;
    if (event.code === 4401) {
      // Credentials rejected: forget them so the next start re-enrolls.
      void clearCredentials();
      credentials = null;
    }
    if (!stopped && !FATAL_CLOSE.has(event.code)) scheduleReconnect();
  };
}

function scheduleReconnect() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, 5000);
}

/**
 * Start sharing: requires a healthy sandbox, enrolls the machine on first use,
 * then connects. Throws with a user-facing message if anything is not ready.
 */
export async function initializeProvider(hw: HardwareSnapshot, resources: ProviderResources) {
  const report = await sandboxStatus();
  const problem = sandboxProblem(report);
  if (problem) throw new Error(problem);

  hardware = hw;
  lastSandbox = report;
  policy = policyFrom(resources, hw, report);
  await setProviderPolicy(policy);
  credentials = (await getCredentials()) ?? (await enroll());

  stopped = false;
  unlistenJobs?.();
  unlistenJobs = await onJobFinished(reportResult);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => send("provider_heartbeat", {}), HEARTBEAT_MS);
  if (sandboxTimer) clearInterval(sandboxTimer);
  sandboxTimer = setInterval(() => void reportSandbox(), SANDBOX_REPORT_MS);
  connect();
}

export function disconnectProvider() {
  stopped = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (sandboxTimer) clearInterval(sandboxTimer);
  unlistenJobs?.();
  unlistenJobs = null;
  ws?.close();
  ws = null;
}

/** Makes sure this machine has credentials, enrolling it once if needed. Does not start sharing. */
export async function ensureEnrolled(): Promise<string> {
  const creds = credentials ?? (await getCredentials()) ?? (await enroll());
  credentials = creds;
  return creds.providerId;
}

/** Stops sharing and forgets this machine's credentials. The server keeps the old record, which stays offline. */
export async function forgetMachine(): Promise<void> {
  disconnectProvider();
  await clearCredentials();
  credentials = null;
}

/** Asks the server for this machine's earnings. Rejects when not connected or when there is no reply. */
export function requestEarnings(timeoutMs = 8_000): Promise<ServerEarnings> {
  if (ws?.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error("Not connected to Volcore right now."));
  }
  return new Promise((resolve, reject) => {
    const waiter = (data: ServerEarnings) => {
      clearTimeout(timer);
      resolve(data);
    };
    const timer = setTimeout(() => {
      earningsWaiters = earningsWaiters.filter((w) => w !== waiter);
      reject(new Error("Volcore did not answer the earnings request."));
    }, timeoutMs);
    earningsWaiters.push(waiter);
    send("provider_earnings_request", {});
  });
}

/** Sends a request over the live connection and waits for the server's reply. */
function askServer<T>(
  event: string,
  data: unknown,
  waiters: Array<(value: T) => void>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  if (ws?.readyState !== WebSocket.OPEN) {
    return Promise.reject(new Error("Start sharing first. Volcore must be connected for this."));
  }
  return new Promise<T>((resolve, reject) => {
    const waiter = (value: T) => {
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      const i = waiters.indexOf(waiter);
      if (i >= 0) waiters.splice(i, 1);
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    waiters.push(waiter);
    send(event, data);
  });
}

/** Asks the server whether this machine's payout account is ready, or gives a link to finish setting it up. */
export function requestPayoutAccount(timeoutMs = 15_000): Promise<PayoutAccountReply> {
  return askServer<PayoutAccountReply>(
    "payout_account_request", {}, payoutWaiters, timeoutMs, "Volcore did not answer the payout request.",
  );
}

/** Redeems an invite code from a partner. A valid code makes this machine a verified host. */
export function redeemInvite(code: string, timeoutMs = 8_000): Promise<InviteResult> {
  return askServer<InviteResult>(
    "redeem_invite", { code: code.trim() }, inviteWaiters, timeoutMs, "Volcore did not answer the invite request.",
  );
}

/** Asks the server for a one-time code that links this machine to a website account. */
export function requestLinkCode(timeoutMs = 8_000): Promise<LinkCodeReply> {
  return askServer<LinkCodeReply>(
    "link_code_request", {}, linkCodeWaiters, timeoutMs, "Volcore did not answer the link code request.",
  );
}

export function getProviderId(): string | null {
  return credentials?.providerId ?? null;
}

export function isConnected(): boolean {
  return ws?.readyState === WebSocket.OPEN;
}

export async function updateResources(resources: ProviderResources) {
  if (!hardware || !lastSandbox) return;
  policy = policyFrom(resources, hardware, lastSandbox);
  await setProviderPolicy(policy);
  send("provider_register", { hardware, policy });
}
