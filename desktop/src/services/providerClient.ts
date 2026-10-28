import { invoke } from "@tauri-apps/api/core";
import type { HardwareSnapshot } from "../types";
import { listJobs, startJob, stopJob, getJobStatus } from "./jobs";

const SERVER_URL = import.meta.env.VITE_VOLCORE_SERVER_URL || "http://localhost:3001";
const WS_URL = SERVER_URL.replace("http", "ws");

export interface ProviderHardware extends HardwareSnapshot {
  providerId: string;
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

export interface JobMessage {
  jobId: string;
  script: string;
  gpuEnabled: boolean;
  payoutAmount: number;
}

type MessageHandler = (message: any) => void;

let ws: WebSocket | null = null;
let providerId: string | null = null;
let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
const messageHandlers: MessageHandler[] = [];
let currentHardware: ProviderHardware | null = null;
let currentResources: ProviderResources | null = null;

function generateProviderId(): string {
  // Generate a consistent ID based on hardware fingerprint
  return `provider_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

export function addMessageHandler(handler: MessageHandler) {
  messageHandlers.push(handler);
}

export function removeMessageHandler(handler: MessageHandler) {
  const index = messageHandlers.indexOf(handler);
  if (index >= 0) messageHandlers.splice(index, 1);
}

function notifyHandlers(message: any) {
  messageHandlers.forEach(handler => handler(message));
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  ws = new WebSocket(`${WS_URL}/?type=provider&id=${providerId}`);

  ws.onopen = () => {
    console.log("Connected to Volcore server");
    // Register with hardware info
    if (currentHardware && currentResources) {
      registerProvider();
    }
  };

  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      notifyHandlers(message);

      switch (message.event) {
        case 'job_received':
          handleJobReceived(message.data);
          break;
        case 'job_cancel':
          handleJobCancel(message.data);
          break;
      }
    } catch (e) {
      console.error("Failed to parse message:", e);
    }
  };

  ws.onclose = () => {
    console.log("Disconnected from Volcore server");
    scheduleReconnect();
  };

  ws.onerror = (error) => {
    console.error("WebSocket error:", error);
  };
}

function scheduleReconnect() {
  if (reconnectTimeout) clearTimeout(reconnectTimeout);
  reconnectTimeout = setTimeout(() => {
    console.log("Attempting to reconnect...");
    connect();
  }, 5000);
}

function registerProvider() {
  if (ws && ws.readyState === WebSocket.OPEN && currentHardware && currentResources) {
    ws.send(JSON.stringify({
      event: 'provider_register',
      data: {
        hardware: currentHardware,
        resources: currentResources
      }
    }));
  }
}

async function handleJobReceived(data: JobMessage) {
  console.log("Received job:", data.jobId);

  // Create job in Tauri backend
  const tauriJob = await invoke("create_job", {
    name: `Job ${data.jobId}`,
    script: data.script,
    gpu_enabled: data.gpuEnabled,
    cpu_limit: currentResources?.cpuLimit || 50,
    memory_limit_mb: currentResources?.ramLimitGb ? currentResources.ramLimitGb * 1024 : 4096,
    payout_amount: data.payoutAmount
  });

  // Start the job
  await startJob(tauriJob.id);

  // Notify server job started
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      event: 'job_start',
      data: { jobId: data.jobId }
    }));
  }

  // Poll for job completion
  pollJobCompletion(data.jobId, tauriJob.id);
}

async function pollJobCompletion(serverJobId: string, tauriJobId: string) {
  const checkStatus = async () => {
    try {
      const job = await getJobStatus(tauriJobId);
      if (job.status === "completed" || job.status === "failed") {
        // Send result to server
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            event: 'job_result',
            data: {
              jobId: serverJobId,
              stdout: job.stdout,
              stderr: job.stderr,
              exitCode: job.exitCode || (job.status === "completed" ? 0 : 1)
            }
          }));
        }
      } else if (job.status === "running") {
        // Continue polling
        setTimeout(checkStatus, 2000);
      }
    } catch (e) {
      console.error("Error polling job:", e);
      setTimeout(checkStatus, 5000);
    }
  };

  setTimeout(checkStatus, 2000);
}

function handleJobCancel(data: { jobId: string }) {
  // TODO: Implement job cancellation
  console.log("Cancel job:", data.jobId);
}

export async function initializeProvider(hardware: HardwareSnapshot, resources: ProviderResources) {
  providerId = generateProviderId();
  currentHardware = { ...hardware, providerId };
  currentResources = resources;

  // Add heartbeat
  setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event: 'provider_heartbeat', data: {} }));
    }
  }, 30000);

  connect();
}

export function disconnectProvider() {
  if (reconnectTimeout) clearTimeout(reconnectTimeout);
  if (ws) {
    ws.close();
    ws = null;
  }
}

export function getProviderId(): string | null {
  return providerId;
}

export function isConnected(): boolean {
  return ws?.readyState === WebSocket.OPEN;
}

export function updateResources(resources: ProviderResources) {
  currentResources = resources;
  registerProvider();
}