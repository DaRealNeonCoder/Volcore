import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { HardwareSnapshot, ResourceConfig } from "../types";
import { serverConfigError, volcoreServerUrl } from "./config";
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
import {
  clearCredentials,
  getCredentials,
  sandboxStatus,
  saveCredentials,
  sandboxProblem,
  type ProviderCredentials,
  type SandboxReport,
} from "./sandbox";
import type { ServerEarnings } from "./earnings";

const WS_URL = volcoreServerUrl.replace(/^http/, "ws");
const HEARTBEAT_MS = 30_000;
const SANDBOX_REPORT_MS = 5 * 60_000;
const CONNECT_TIMEOUT_MS = 10_000;
/** Close codes from the server that mean "do not reconnect". */
const FATAL_CLOSE = new Set([4401, 4403, 4409]);

export interface ConnectionState {
  connected: boolean;
  quarantined: boolean;
  fatalError: string | null;
}

export interface InferenceOffer {
  modelId: string;
  displayName: string;
  quant: string | null;
  contextLength: number;
  maxOutputTokens: number;
  maxConcurrent: number;
  inputPerMillion: number;
  outputPerMillion: number;
}

export interface InferenceActivity {
  connected: boolean;
  served: number;
  active: number;
  lastError: string | null;
}

type ConnectionListener = (state: ConnectionState) => void;
type InferenceListener = (activity: InferenceActivity) => void;

let ws: WebSocket | null = null;
let credentials: ProviderCredentials | null = null;
let hardware: HardwareSnapshot | null = null;
let policy: ProviderPolicy | null = null;
let acceptingJobs = true;
let lastSandbox: SandboxReport | null = null;
let inferenceOffer: InferenceOffer | null = null;
let inferenceOnly = false;
let inferenceServed = 0;
let inferenceActive = 0;
let inferenceLastError: string | null = null;
let unlistenInferenceChunks: (() => void) | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let sandboxTimer: ReturnType<typeof setInterval> | null = null;
let unlistenJobs: (() => void) | null = null;
let stopped = true;
let connectionState: ConnectionState = { connected: false, quarantined: false, fatalError: null };

const connectionListeners = new Set<ConnectionListener>();
const inferenceListeners = new Set<InferenceListener>();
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

function emitInferenceActivity() {
  const snapshot: InferenceActivity = {
    connected: connectionState.connected && inferenceOffer !== null,
    served: inferenceServed,
    active: inferenceActive,
    lastError: inferenceLastError,
  };
  inferenceListeners.forEach((listener) => listener(snapshot));
}

function setConnectionState(next: ConnectionState) {
  connectionState = next;
  connectionListeners.forEach((listener) => listener(next));
  emitInferenceActivity();
}

export function onConnectionChange(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

export function onInferenceActivity(listener: InferenceListener): () => void {
  inferenceListeners.add(listener);
  listener({
    connected: connectionState.connected && inferenceOffer !== null,
    served: inferenceServed,
    active: inferenceActive,
    lastError: inferenceLastError,
  });
  return () => inferenceListeners.delete(listener);
}

/** What this machine will accept, derived from the user's sharing settings.
 *  Job scratch space lives in RAM, so memory and scratch split the RAM budget. */
export function policyFrom(resources: ResourceConfig, hw: HardwareSnapshot, sandbox: SandboxReport): ProviderPolicy {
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

/** Policy that refuses all new jobs while keeping the connection open for in-flight jobs. */
export function zeroPolicy(): ProviderPolicy {
  return {
    maxCpusMilli: 0,
    maxMemoryMb: 0,
    maxScratchMb: 0,
    maxTimeoutSecs: 0,
    allowGpu: false,
    allowEgress: false,
  };
}

function activePolicy(): ProviderPolicy | null {
  if (!policy) return null;
  return acceptingJobs ? policy : zeroPolicy();
}

function send(event: string, data: unknown) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event, data }));
}

async function enroll(): Promise<ProviderCredentials> {
  const cfgError = serverConfigError();
  if (cfgError) throw new Error(cfgError);
  const res = await fetch(`${volcoreServerUrl}/api/providers/enroll`, { method: "POST" });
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

async function handleInferenceOffer(data: { requestId: string; payload: unknown; stream: boolean }) {
  const requestId = typeof data?.requestId === "string" ? data.requestId : "";
  if (!requestId) return;
  inferenceActive += 1;
  inferenceLastError = null;
  emitInferenceActivity();
  try {
    const result = await invoke<{ response?: unknown; usage?: unknown }>("local_ai_proxy_chat", {
      requestId,
      payload: data.payload,
      stream: Boolean(data.stream),
    });
    send("inference_done", {
      requestId,
      response: result.response ?? null,
      usage: result.usage ?? null,
    });
    inferenceServed += 1;
  } catch (error) {
    const message = String(error).slice(0, 300);
    inferenceLastError = message;
    send("inference_error", { requestId, message });
  } finally {
    inferenceActive = Math.max(0, inferenceActive - 1);
    emitInferenceActivity();
  }
}

async function ensureInferenceChunkListener() {
  if (unlistenInferenceChunks) return;
  unlistenInferenceChunks = await listen<{ requestId: string; chunk: unknown }>(
    "local-ai-marketplace-chunk",
    (event) => {
      const { requestId, chunk } = event.payload;
      if (requestId && chunk) {
        send("inference_chunk", { requestId, chunk });
      }
    },
  );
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

function connect(onHandshake?: { resolve: () => void; reject: (err: Error) => void }) {
  if (stopped || !credentials) {
    onHandshake?.reject(new Error("Host credentials are missing."));
    return;
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    if (connectionState.connected) onHandshake?.resolve();
    return;
  }

  let settled = false;
  const finishOk = () => {
    if (settled) return;
    settled = true;
    onHandshake?.resolve();
  };
  const finishErr = (message: string) => {
    if (settled) return;
    settled = true;
    onHandshake?.reject(new Error(message));
  };

  let socket: WebSocket;
  try {
    socket = new WebSocket(`${WS_URL}/ws/provider`);
  } catch (error) {
    finishErr(error instanceof Error ? error.message : "Could not open connection to Volcore.");
    return;
  }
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
    switch (message.event) {
      case "auth_ok": {
        const quarantined = Boolean(message.data?.quarantined);
        setConnectionState({ connected: true, quarantined, fatalError: null });
        send("provider_register", { hardware, policy: activePolicy() ?? zeroPolicy(), inference: inferenceOffer });
        if (!inferenceOnly) void reportSandbox();
        finishOk();
        break;
      }
      case "job_offer":
        void handleOffer(message.data);
        break;
      case "inference_offer":
        void handleInferenceOffer(message.data);
        break;
      case "inference_cancel":
        void invoke("local_ai_cancel_chat", { requestId: String(message.data?.requestId ?? "") }).catch(() => undefined);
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
      stopped = true;
      const errMsg = "Host credentials were rejected by Volcore. Try starting sharing again to re-enroll.";
      setConnectionState({ connected: false, quarantined: false, fatalError: errMsg });
      finishErr(errMsg);
      return;
    }
    if (event.code === 4403) {
      stopped = true;
      const errMsg = "This host has been revoked by Volcore and cannot accept jobs.";
      setConnectionState({ connected: false, quarantined: false, fatalError: errMsg });
      finishErr(errMsg);
      return;
    }
    setConnectionState({ connected: false, quarantined: false, fatalError: null });
    finishErr("Could not reach the Volcore coordination server.");
    if (!stopped && !FATAL_CLOSE.has(event.code)) scheduleReconnect();
  };
}

function connectAndWait(timeoutMs = CONNECT_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Timed out connecting to the Volcore coordination server."));
    }, timeoutMs);
    connect({
      resolve: () => {
        clearTimeout(timer);
        resolve();
      },
      reject: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
  });
}

function scheduleReconnect() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => connect(), 5000);
}

/**
 * Start sharing: requires valid server config and a healthy sandbox, enrolls
 * the machine on first use, then connects and waits for authentication.
 */
export async function initializeProvider(hw: HardwareSnapshot, resources: ResourceConfig) {
  const cfgError = serverConfigError();
  if (cfgError) throw new Error(cfgError);

  const report = await sandboxStatus();
  const problem = sandboxProblem(report);
  if (problem) throw new Error(problem);

  inferenceOnly = false;
  hardware = hw;
  lastSandbox = report;
  acceptingJobs = true;
  policy = policyFrom(resources, hw, report);
  await setProviderPolicy(policy);

  const existing = await getCredentials();
  credentials = existing ?? (await enroll());

  stopped = false;
  unlistenJobs?.();
  unlistenJobs = await onJobFinished(reportResult);
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => send("provider_heartbeat", {}), HEARTBEAT_MS);
  if (sandboxTimer) clearInterval(sandboxTimer);
  sandboxTimer = setInterval(() => void reportSandbox(), SANDBOX_REPORT_MS);

  try {
    await connectAndWait();
  } catch (err) {
    // If stored credentials were rejected (e.g. server reset), re-enroll once and retry.
    if (existing && credentials === null) {
      credentials = await enroll();
      stopped = false;
      try {
        await connectAndWait();
        return;
      } catch (retryErr) {
        disconnectProvider();
        throw retryErr;
      }
    }
    disconnectProvider();
    throw err;
  }
}

export function disconnectProvider() {
  stopped = true;
  inferenceOnly = false;
  inferenceOffer = null;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  if (sandboxTimer) clearInterval(sandboxTimer);
  sandboxTimer = null;
  unlistenJobs?.();
  unlistenJobs = null;
  unlistenInferenceChunks?.();
  unlistenInferenceChunks = null;
  ws?.close();
  ws = null;
  setConnectionState({ connected: false, quarantined: false, fatalError: null });
}

/**
 * Connects (or updates the live provider connection) to advertise a locally
 * hosted OpenAI-compatible model on the Volcore marketplace. Does not require
 * the Docker/WSL compute sandbox.
 */
export async function connectForInference(hw: HardwareSnapshot, offer: InferenceOffer) {
  const cfgError = serverConfigError();
  if (cfgError) throw new Error(cfgError);

  hardware = hw;
  inferenceOffer = offer;
  inferenceLastError = null;
  await ensureInferenceChunkListener();

  if (ws?.readyState === WebSocket.OPEN && connectionState.connected) {
    send("inference_register", { offer });
    emitInferenceActivity();
    return;
  }

  inferenceOnly = true;
  const existing = await getCredentials();
  credentials = existing ?? (await enroll());
  stopped = false;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => send("provider_heartbeat", {}), HEARTBEAT_MS);

  try {
    await connectAndWait();
  } catch (err) {
    if (existing && credentials === null) {
      credentials = await enroll();
      stopped = false;
      try {
        await connectAndWait();
        return;
      } catch (retryErr) {
        disconnectProvider();
        throw retryErr;
      }
    }
    disconnectProvider();
    throw err;
  }
}

/** Stops advertising a locally hosted model on the marketplace. */
export function clearInferenceOffer() {
  inferenceOffer = null;
  inferenceLastError = null;
  if (ws?.readyState === WebSocket.OPEN && connectionState.connected) {
    send("inference_register", { offer: null });
  }
  if (inferenceOnly) {
    disconnectProvider();
  } else {
    emitInferenceActivity();
  }
}

/** Asks the server for this machine's earnings. Rejects when not connected or when there is no reply. */
export function requestEarnings(timeoutMs = 8_000): Promise<ServerEarnings> {
  if (ws?.readyState !== WebSocket.OPEN || !connectionState.connected) {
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
  if (ws?.readyState !== WebSocket.OPEN || !connectionState.connected) {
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
  return connectionState.connected && ws?.readyState === WebSocket.OPEN;
}

export async function setAcceptingJobs(accepting: boolean) {
  if (acceptingJobs === accepting) return;
  acceptingJobs = accepting;
  const pol = activePolicy();
  if (!pol) return;
  await setProviderPolicy(pol);
  if (connectionState.connected) {
    send("provider_register", { hardware, policy: pol });
  }
}

export async function updateResources(resources: ResourceConfig) {
  if (!hardware || !lastSandbox) return;
  policy = policyFrom(resources, hardware, lastSandbox);
  const pol = activePolicy();
  if (!pol) return;
  await setProviderPolicy(pol);
  if (connectionState.connected) {
    send("provider_register", { hardware, policy: pol });
  }
}
