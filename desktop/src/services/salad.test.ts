import { describe, expect, it } from "vitest";
import { saladActivityFor, saladBadge, type SaladStatus } from "./salad";

const base: SaladStatus = {
  installed: true,
  backupOn: true,
  saladRunning: true,
  gpuUsedMib: 2500,
  gpuIdle: false,
  jobRunning: false,
  phase: "earning",
  message: "Salad runs whenever no Volcore job needs the GPU.",
};

const withChanges = (patch: Partial<SaladStatus>): SaladStatus => ({ ...base, ...patch });

describe("saladBadge", () => {
  it("says checking until the first status arrives", () => {
    expect(saladBadge(null)).toBe("Checking");
  });

  it("says not installed when Salad is neither installed nor running", () => {
    expect(saladBadge(withChanges({ installed: false, saladRunning: false, phase: "off" }))).toBe("Not installed");
  });

  it("says off when the backup is switched off", () => {
    expect(saladBadge(withChanges({ backupOn: false, saladRunning: false, phase: "off" }))).toBe("Off");
  });

  it("shows a running Salad process when the backup is off", () => {
    expect(saladBadge(withChanges({ backupOn: false, phase: "off" }))).toBe("Running");
  });

  it("shows earning, pausing and attention states", () => {
    expect(saladBadge(base)).toBe("Earning");
    expect(saladBadge(withChanges({ phase: "paused-for-job", jobRunning: true }))).toBe("Paused for job");
    expect(saladBadge(withChanges({ phase: "error" }))).toBe("Needs attention");
  });

  it("says starting while the backup is on but Salad is not up yet", () => {
    expect(saladBadge(withChanges({ saladRunning: false }))).toBe("Starting");
  });
});

describe("saladActivityFor", () => {
  it("logs when a Volcore job pauses Salad", () => {
    const entry = saladActivityFor(base, withChanges({ phase: "paused-for-job", jobRunning: true }));
    expect(entry?.title).toBe("Salad paused for a Volcore job");
    expect(entry?.tone).toBe("neutral");
  });

  it("logs when Salad earns again after a pause", () => {
    const paused = withChanges({ phase: "paused-for-job", jobRunning: true });
    expect(saladActivityFor(paused, base)?.title).toBe("Salad is earning again");
  });

  it("logs errors as warnings with the reason", () => {
    const entry = saladActivityFor(base, withChanges({ phase: "error", message: "Salad keeps closing." }));
    expect(entry).toEqual({ title: "Salad backup needs attention", detail: "Salad keeps closing.", tone: "warning" });
  });

  it("stays quiet when the phase does not change", () => {
    expect(saladActivityFor(base, withChanges({ gpuUsedMib: 3000 }))).toBeNull();
  });

  it("logs the first status when it is already paused", () => {
    expect(saladActivityFor(null, withChanges({ phase: "paused-for-job", jobRunning: true }))?.title).toBe(
      "Salad paused for a Volcore job",
    );
  });
});
