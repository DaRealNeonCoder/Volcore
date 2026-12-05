import { invoke } from "@tauri-apps/api/core";
import { isNativeShell } from "./hardware";

export interface SandboxReport {
  wslVersion: string | null;
  installed: boolean;
  healthy: boolean;
  gpu: boolean;
  tamperEvents: number;
  problems: string[];
  error: string | null;
  signingKeyConfigured: boolean;
}

export interface ProviderCredentials {
  providerId: string;
  token: string;
}

const browserReport: SandboxReport = {
  wslVersion: null,
  installed: false,
  healthy: false,
  gpu: false,
  tamperEvents: 0,
  problems: [],
  error: "Sandbox checks run inside the Volcore Host desktop app.",
  signingKeyConfigured: false,
};

export const sandboxStatus = async () =>
  isNativeShell() ? invoke<SandboxReport>("sandbox_status") : browserReport;
export const installSandbox = () => invoke<void>("sandbox_install");
export const resetSandbox = () => invoke<void>("sandbox_reset");

export const getCredentials = () => invoke<ProviderCredentials | null>("get_provider_credentials");
export const saveCredentials = (c: ProviderCredentials) =>
  invoke<void>("save_provider_credentials", { providerId: c.providerId, token: c.token });
export const clearCredentials = () => invoke<void>("clear_provider_credentials");

/** One-line, user-facing summary of what is wrong (or null if ready). */
export function sandboxProblem(r: SandboxReport): string | null {
  if (!r.signingKeyConfigured) return "This build cannot verify jobs (missing signing key).";
  if (r.error) return r.error;
  if (!r.installed) return "The Volcore sandbox is not installed yet.";
  if (r.tamperEvents > 0) return "Someone opened a shell in the sandbox. It must be reset before sharing again.";
  if (!r.healthy) return `Sandbox check failed: ${r.problems.join("; ")}`;
  return null;
}
