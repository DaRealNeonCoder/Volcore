import { describe, expect, it } from "vitest";
import { evaluateHardware, sharingBlockReason } from "./hardwareCheck";

describe("hardware verification", () => {
  it("accepts the current reading as the baseline when nothing is saved yet", () => {
    expect(evaluateHardware(null, "abc")).toEqual({ status: "verified", stored: "abc", current: "abc" });
  });

  it("verifies when the fingerprint matches the saved one", () => {
    expect(evaluateHardware("abc", "abc").status).toBe("verified");
  });

  it("reports a change when the fingerprint differs", () => {
    expect(evaluateHardware("abc", "def").status).toBe("changed");
  });

  it("never treats unreadable hardware as a match, even when a fingerprint is saved", () => {
    expect(evaluateHardware("abc", null).status).toBe("unavailable");
    expect(evaluateHardware(null, null).status).toBe("unavailable");
  });
});

describe("sharing gate", () => {
  it("allows sharing only when verified", () => {
    expect(sharingBlockReason(evaluateHardware("abc", "abc"))).toBeNull();
  });

  it("blocks sharing while the check is still running", () => {
    expect(sharingBlockReason(null)).not.toBeNull();
  });

  it("blocks sharing after a change or an unreadable machine", () => {
    expect(sharingBlockReason(evaluateHardware("abc", "def"))).toMatch(/Re-verify/);
    expect(sharingBlockReason(evaluateHardware("abc", null))).toMatch(/Could not read/);
  });
});
