import { describe, expect, it } from "vitest";
import {
  canResumeFromTemperature,
  clampResources,
  defaultResources,
  estimateNet,
  temperatureLimitReason,
} from "./resources";

describe("resource helpers", () => {
  it("estimates net earnings after electricity cost", () => {
    expect(estimateNet(10, 500, 2, 0.2)).toBe(9.8);
  });

  it("clamps RAM to host capacity minus 2 GB", () => {
    const clamped = clampResources(
      { ...defaultResources, cpuLimit: 120, ramLimitGb: 64 },
      { cpuName: "x", cpuCores: 8, ramTotalGb: 16, gpuName: "g", gpuMemoryGb: 8, storageTotalGb: 500, os: "Windows" },
    );
    expect(clamped.cpuLimit).toBe(90);
    expect(clamped.ramLimitGb).toBe(14);
  });

  it("detects when GPU or CPU temperature hits the limit and requires a 5°C hysteresis margin to resume", () => {
    const baseMetrics = {
      cpuTotal: 1, cpuVolcore: 1, ramTotal: 1, ramVolcore: 1,
      gpuTotal: 1, gpuVolcore: 1, gpuMemory: 1, disk: 1, network: 1,
      gpuTemp: 80, cpuTemp: 70,
    };
    expect(temperatureLimitReason(baseMetrics, defaultResources)).toMatch(/GPU temperature/);
    expect(temperatureLimitReason({ ...baseMetrics, gpuTemp: 79 }, defaultResources)).toBeNull();
    expect(temperatureLimitReason({ ...baseMetrics, gpuTemp: 70, cpuTemp: 85 }, defaultResources)).toMatch(/CPU temperature/);

    expect(canResumeFromTemperature({ ...baseMetrics, gpuTemp: 76, cpuTemp: 70 }, defaultResources)).toBe(false);
    expect(canResumeFromTemperature({ ...baseMetrics, gpuTemp: 74, cpuTemp: 70 }, defaultResources)).toBe(true);
  });
});
