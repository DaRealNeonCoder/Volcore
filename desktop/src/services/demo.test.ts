import { describe, expect, it } from "vitest";
import { canResumeFromTemperature, defaultResources, estimateNet } from "./demo";

describe("demo host logic", () => {
  it("estimates net earnings after electricity cost", () => {
    expect(estimateNet(10, 500, 2, 0.2)).toBe(9.8);
  });

  it("requires a hysteresis margin before resuming", () => {
    expect(
      canResumeFromTemperature(
        { cpuTotal: 1, cpuVolcore: 1, ramTotal: 1, ramVolcore: 1, gpuTotal: 1, gpuVolcore: 1, gpuMemory: 1, disk: 1, network: 1, gpuTemp: 76, cpuTemp: 70 },
        defaultResources,
      ),
    ).toBe(false);
    expect(
      canResumeFromTemperature(
        { cpuTotal: 1, cpuVolcore: 1, ramTotal: 1, ramVolcore: 1, gpuTotal: 1, gpuVolcore: 1, gpuMemory: 1, disk: 1, network: 1, gpuTemp: 74, cpuTemp: 70 },
        defaultResources,
      ),
    ).toBe(true);
  });
});
