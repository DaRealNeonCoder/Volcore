import { describe, expect, it } from "vitest";
import {
  defaultInferenceProfile,
  formatBytes,
  formatMib,
  placementLabels,
} from "./localAiPlan";

describe("localAiPlan defaults and formatters", () => {
  it("starts with safe defaults: Auto placement, 4096 ctx, 1 slot, prompt cache off", () => {
    expect(defaultInferenceProfile.version).toBe(1);
    expect(defaultInferenceProfile.placement).toBe("auto");
    expect(defaultInferenceProfile.ctxSize).toBe(4096);
    expect(defaultInferenceProfile.slots).toBe(1);
    expect(defaultInferenceProfile.promptCache.enabled).toBe(false);
    expect(defaultInferenceProfile.ssd.allowOversizeMmap).toBe(false);
  });

  it("formats MiB and bytes consistently", () => {
    expect(formatMib(512)).toBe("512 MiB");
    expect(formatMib(2048)).toBe("2.00 GiB");
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10.0 MiB");
    expect(formatBytes(4 * 1024 ** 3)).toBe("4.00 GiB");
  });

  it("provides human-readable labels for all placement modes", () => {
    expect(placementLabels.auto).toContain("Auto");
    expect(placementLabels.gpuRam).toContain("GPU");
    expect(placementLabels.cpuOnly).toContain("CPU");
    expect(placementLabels.ssdWeights).toContain("SSD");
  });
});
