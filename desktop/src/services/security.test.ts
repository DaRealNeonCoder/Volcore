import { describe, expect, it } from "vitest";
import { policyFrom, zeroPolicy } from "./providerClient";
import { sandboxProblem, type SandboxReport } from "./sandbox";

const healthy: SandboxReport = {
  wslVersion: "2.7.14", installed: true, healthy: true, gpu: true,
  tamperEvents: 0, problems: [], error: null, signingKeyConfigured: true,
};
const hw = { cpuName: "x", cpuCores: 8, ramTotalGb: 32, gpuName: "g", gpuMemoryGb: 8, storageTotalGb: 500, os: "Windows" };
const resources = {
  cpuLimit: 50, ramLimitGb: 8, gpuEnabled: true, electricityRate: 0.1,
  pauseOnFullscreen: true, maxGpuTemp: 80, maxCpuTemp: 85,
};

describe("sharing policy", () => {
  it("splits shared RAM between job memory and RAM-backed scratch", () => {
    const p = policyFrom(resources, hw, healthy);
    expect(p.maxCpusMilli).toBe(4000);
    expect(p.maxMemoryMb + p.maxScratchMb).toBeLessThanOrEqual(8 * 1024);
    expect(p.allowGpu).toBe(true);
  });

  it("never offers a GPU the sandbox cannot expose", () => {
    expect(policyFrom(resources, hw, { ...healthy, gpu: false }).allowGpu).toBe(false);
    expect(policyFrom({ ...resources, gpuEnabled: false }, hw, healthy).allowGpu).toBe(false);
  });

  it("builds a zeroed policy when temporarily paused for temperature or fullscreen", () => {
    expect(zeroPolicy()).toEqual({
      maxCpusMilli: 0,
      maxMemoryMb: 0,
      maxScratchMb: 0,
      maxTimeoutSecs: 0,
      allowGpu: false,
      allowEgress: false,
    });
  });
});

describe("sandbox status", () => {
  it("is ready only when everything checks out", () => {
    expect(sandboxProblem(healthy)).toBeNull();
    expect(sandboxProblem({ ...healthy, signingKeyConfigured: false })).toMatch(/signing key/);
    expect(sandboxProblem({ ...healthy, installed: false })).toMatch(/not installed/);
    expect(sandboxProblem({ ...healthy, tamperEvents: 1, healthy: false })).toMatch(/shell/);
    expect(sandboxProblem({ ...healthy, healthy: false, problems: ["/etc/wsl.conf was modified"] })).toMatch(/modified/);
  });
});
