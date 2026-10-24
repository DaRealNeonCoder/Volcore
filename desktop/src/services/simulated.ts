import { demoEarnings, demoJobs, demoMetrics } from "./demo";
import type { SimulatedProvider } from "./contracts";
import type { SharingState } from "../types";

let sharingState: SharingState = "ready";

export const simulatedProvider: SimulatedProvider = {
  mode: "demo",
  account: {
    getAccount: async () => ({ name: "Demo Host", connected: false, demo: true }),
    signIn: async () => undefined,
    signOut: async () => undefined,
    status: async () => "unavailable",
  },
  host: {
    register: async () => undefined,
    status: async () => sharingState,
    reportResources: async () => undefined,
    updateConfig: async () => undefined,
    reportOperationalStatus: async (state) => { sharingState = state; },
  },
  jobs: {
    listAvailable: async () => demoJobs.filter((job) => job.status === "queued"),
    listAssigned: async () => demoJobs.filter((job) => job.status === "running"),
    accept: async () => undefined,
    decline: async () => undefined,
    reportState: async () => undefined,
    submitCompletion: async () => undefined,
    requestCancel: async () => undefined,
    history: async () => demoJobs,
  },
  metrics: {
    snapshot: async () => demoMetrics(),
    subscribe: () => () => undefined,
  },
  earnings: {
    summary: async () => demoEarnings,
    transactions: async () => [
      { id: "job_2B84A", description: "Protein folding sample", amount: 4.12, status: "finalized" },
      { id: "job_7F3A2", description: "Llama 3.1 batch inference", amount: 1.84, status: "estimated" },
    ],
    payoutInfo: async () => ({ supported: false, message: "Payouts are unavailable in demo mode." }),
  },
  updates: {
    version: async () => "0.1.0",
    check: async () => ({ available: false, version: null }),
  },
};
