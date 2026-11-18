import { describe, expect, it } from "vitest";
import { hostMetrics } from "./metrics";

describe("host metrics", () => {
  it("reports nothing in the browser preview, where there is no native side to measure", async () => {
    expect(await hostMetrics()).toBeNull();
  });
});
