import { describe, expect, it } from "vitest";
import {
  bestFitDevice,
  daysLabel,
  idleSchedule,
  newRule,
  parseTime,
  releaseSchedule,
  ruleActive,
  ruleProblem,
  runSchedule,
  scheduleSummary,
  windowOpen,
  winningRule,
  type AutomationRule,
  type ScheduleIo,
  type ScheduleLog,
} from "./automation";

// Nov 22, 2026 is a Sunday, so weekday 0 is Sunday and weekday 6 is Saturday.
const at = (weekday: number, hour: number, minute = 0, second = 0) => new Date(2026, 10, 22 + weekday, hour, minute, second);

function rule(patch: Partial<AutomationRule> = {}): AutomationRule {
  return { ...newRule("r1"), ...patch };
}

interface World {
  sharing: boolean;
  localAi: boolean;
  /** What the host says about local AI, such as why the last session ended. */
  message: string;
  starts: string[];
  stops: string[];
  log: ScheduleLog[];
}

function fakeIo(options: { localAiError?: string } = {}) {
  const world: World = { sharing: false, localAi: false, message: "", starts: [], stops: [], log: [] };
  const io: ScheduleIo = {
    sharingOn: () => world.sharing,
    startSharing: async () => {
      world.starts.push("marketplace");
      world.sharing = true;
      return true;
    },
    stopSharing: async () => {
      world.stops.push("marketplace");
      world.sharing = false;
    },
    localAiStatus: async () => ({ active: world.localAi, message: world.message }),
    startLocalAi: async () => {
      world.starts.push("local-ai");
      if (options.localAiError) throw new Error(options.localAiError);
      world.localAi = true;
    },
    stopLocalAi: async () => {
      world.stops.push("local-ai");
      world.localAi = false;
    },
    log: (entry) => world.log.push(entry),
  };
  return { io, world };
}

describe("parseTime", () => {
  it("reads HH:MM and rejects anything else", () => {
    expect(parseTime("22:30")).toBe(1350);
    expect(parseTime("00:00")).toBe(0);
    expect(parseTime("7:00")).toBeNull();
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("")).toBeNull();
  });
});

describe("windowOpen", () => {
  it("opens inside a same-day window on its days, and closes at the end time", () => {
    const weekdays = rule({ days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" });
    expect(windowOpen(weekdays, at(1, 10))).toBe(true);
    expect(windowOpen(weekdays, at(1, 8, 59))).toBe(false);
    expect(windowOpen(weekdays, at(1, 17))).toBe(false);
    expect(windowOpen(weekdays, at(6, 10))).toBe(false);
  });

  it("attributes the morning of an overnight window to the day it started", () => {
    const monday = rule({ days: [1], start: "22:00", end: "06:00" });
    expect(windowOpen(monday, at(1, 23))).toBe(true);
    expect(windowOpen(monday, at(2, 3))).toBe(true);
    expect(windowOpen(monday, at(2, 6))).toBe(false);
    expect(windowOpen(monday, at(1, 3))).toBe(false);
    expect(windowOpen(monday, at(2, 23))).toBe(false);
  });

  it("never opens when the start and end are the same time", () => {
    expect(windowOpen(rule({ start: "08:00", end: "08:00" }), at(1, 8))).toBe(false);
  });
});

describe("ruleActive", () => {
  it("never runs a disabled rule", () => {
    expect(ruleActive(rule({ enabled: false, start: "00:00", end: "23:59" }), at(1, 12), null)).toBe(false);
  });

  it("waits for the idle time, and does not guess when idle time is unknown", () => {
    const idle = rule({ start: "00:00", end: "23:59", idleMinutes: 10 });
    expect(ruleActive(idle, at(1, 12), 599)).toBe(false);
    expect(ruleActive(idle, at(1, 12), 600)).toBe(true);
    expect(ruleActive(idle, at(1, 12), null)).toBe(false);
  });

  it("ignores idle time when the rule has no idle requirement", () => {
    expect(ruleActive(rule({ start: "00:00", end: "23:59" }), at(1, 12), null)).toBe(true);
  });
});

describe("winningRule", () => {
  const sharing = rule({ id: "sharing", action: "marketplace", start: "22:00", end: "07:00" });
  const swarm = rule({ id: "swarm", action: "local-ai", start: "01:00", end: "05:00" });

  it("gives the first active rule in the list the GPU when windows overlap", () => {
    expect(winningRule([sharing, swarm], at(1, 2), null)?.id).toBe("sharing");
    expect(winningRule([swarm, sharing], at(1, 2), null)?.id).toBe("swarm");
  });

  it("skips disabled rules and returns null when nothing is open", () => {
    expect(winningRule([{ ...sharing, enabled: false }, swarm], at(1, 2), null)?.id).toBe("swarm");
    expect(winningRule([swarm], at(1, 12), null)).toBeNull();
  });
});

describe("ruleProblem", () => {
  it("explains what must be fixed before a rule can be saved", () => {
    expect(ruleProblem(rule({ days: [] }))).toMatch(/day/);
    expect(ruleProblem(rule({ start: "08:00", end: "08:00" }))).toMatch(/different/);
    expect(ruleProblem(rule({ idleMinutes: -1 }))).toMatch(/Idle/);
    expect(ruleProblem(rule({ idleMinutes: 1441 }))).toMatch(/Idle/);
    expect(ruleProblem(rule({ action: "local-ai", model: "Not a model" }))).toMatch(/model/);
    expect(ruleProblem(rule({ action: "local-ai", quant: "Q2_K" }))).toMatch(/quantization/);
  });

  it("accepts a new rule as it comes from newRule", () => {
    expect(ruleProblem(newRule("a"))).toBeNull();
    expect(ruleProblem(rule({ action: "local-ai" }))).toBeNull();
  });
});

describe("labels", () => {
  it("names the days the way people say them", () => {
    expect(daysLabel([0, 1, 2, 3, 4, 5, 6])).toBe("Every day");
    expect(daysLabel([1, 2, 3, 4, 5])).toBe("Weekdays");
    expect(daysLabel([0, 6])).toBe("Weekends");
    expect(daysLabel([3, 1])).toBe("Mon, Wed");
  });

  it("summarises a rule with its idle condition", () => {
    expect(scheduleSummary(rule({ days: [1, 3], start: "22:00", end: "07:00", idleMinutes: 10 }))).toBe(
      "Mon, Wed, 22:00 to 07:00 (past midnight), after 10 min idle",
    );
  });

  it("says when a window runs past midnight", () => {
    expect(scheduleSummary(rule({ days: [1], start: "22:00", end: "07:00" }))).toBe("Mon, 22:00 to 07:00 (past midnight)");
    expect(scheduleSummary(rule({ days: [1], start: "09:00", end: "17:00" }))).toBe("Mon, 09:00 to 17:00");
  });
});

describe("bestFitDevice", () => {
  it("picks the GPU with the most free memory that holds the model", () => {
    const devices = [{ id: "small", freeMib: 4000 }, { id: "large", freeMib: 8000 }];
    expect(bestFitDevice(devices, 1e9)?.id).toBe("large");
    expect(bestFitDevice([{ id: "small", freeMib: 4000 }], 20e9)).toBeNull();
  });
});

describe("runSchedule", () => {
  it("starts sharing when the window opens and stops it when the window closes", async () => {
    const rules = [rule({ action: "marketplace", start: "22:00", end: "07:00" })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 21, 59), null);
    expect(world.starts).toEqual([]);

    state = await runSchedule(state, rules, io, at(1, 22), null);
    expect(world.starts).toEqual(["marketplace"]);
    expect(state.owned).toBe(true);

    state = await runSchedule(state, rules, io, at(1, 23, 30), null);
    expect(world.starts).toEqual(["marketplace"]);

    state = await runSchedule(state, rules, io, at(2, 7), null);
    expect(world.stops).toEqual(["marketplace"]);
    expect(world.sharing).toBe(false);
    expect(state).toEqual(idleSchedule);
  });

  it("does not bring back sharing the owner stopped in the middle of a window", async () => {
    const rules = [rule({ action: "marketplace", start: "22:00", end: "07:00" })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 22), null);
    world.sharing = false;
    state = releaseSchedule(state, "marketplace");
    state = await runSchedule(state, rules, io, at(1, 23), null);
    expect(world.starts).toEqual(["marketplace"]);

    await runSchedule(state, rules, io, at(2, 7), null);
    expect(world.stops).toEqual([]);
  });

  it("leaves sharing alone when the owner started it before the window", async () => {
    const rules = [rule({ action: "marketplace", start: "22:00", end: "07:00" })];
    const { io, world } = fakeIo();
    world.sharing = true;

    const state = await runSchedule(idleSchedule, rules, io, at(1, 22), null);
    expect(world.starts).toEqual([]);
    expect(state.owned).toBe(false);

    await runSchedule(state, rules, io, at(2, 7), null);
    expect(world.stops).toEqual([]);
    expect(world.sharing).toBe(true);
  });

  it("starts local AI again when it ended on its own, but not before the cooldown", async () => {
    const rules = [rule({ action: "local-ai", start: "01:00", end: "05:00" })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 1), null);
    expect(world.starts).toEqual(["local-ai"]);

    world.localAi = false;
    state = await runSchedule(state, rules, io, at(1, 1, 0, 30), null);
    expect(world.starts).toEqual(["local-ai"]);

    await runSchedule(state, rules, io, at(1, 1, 1), null);
    expect(world.starts).toEqual(["local-ai", "local-ai"]);
  });

  it("does not keep retrying a local AI start that failed", async () => {
    const rules = [rule({ action: "local-ai", start: "01:00", end: "05:00" })];
    const { io, world } = fakeIo({ localAiError: "Pause sharing first." });

    let state = await runSchedule(idleSchedule, rules, io, at(1, 1), null);
    expect(state.owned).toBe(false);
    expect(world.log.at(-1)).toMatchObject({ title: "Scheduled swarm work did not start", detail: "Pause sharing first." });

    await runSchedule(state, rules, io, at(1, 1, 5), null);
    expect(world.starts).toEqual(["local-ai"]);
  });

  it("waits for marketplace sharing to stop before local AI takes the GPU", async () => {
    const rules = [rule({ action: "local-ai", start: "01:00", end: "05:00" })];
    const { io, world } = fakeIo();
    world.sharing = true;

    const state = await runSchedule(idleSchedule, rules, io, at(1, 1), null);
    expect(world.starts).toEqual([]);
    expect(state.owned).toBe(false);
    expect(world.log[0].title).toBe("Scheduled swarm work skipped");
  });

  it("lets the first rule win an overlap, and the next rule take over when the first is turned off", async () => {
    const sharing = rule({ id: "sharing", action: "marketplace", start: "22:00", end: "07:00" });
    const swarm = rule({ id: "swarm", action: "local-ai", start: "01:00", end: "05:00" });
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, [sharing, swarm], io, at(1, 1), null);
    expect(state.ruleId).toBe("sharing");

    state = await runSchedule(state, [{ ...sharing, enabled: false }, swarm], io, at(1, 1, 10), null);
    expect(state.ruleId).toBe("swarm");
    expect(world.starts).toEqual(["marketplace", "local-ai"]);
    expect(world.stops).toEqual(["marketplace"]);
    expect(world.sharing).toBe(false);
    expect(world.localAi).toBe(true);
  });

  it("carries the same kind of work straight into the next window", async () => {
    const evening = rule({ id: "evening", action: "marketplace", start: "22:00", end: "07:00" });
    const day = rule({ id: "day", action: "marketplace", start: "07:00", end: "12:00" });
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, [evening, day], io, at(1, 6, 59), null);
    state = await runSchedule(state, [evening, day], io, at(1, 7), null);
    expect(state.ruleId).toBe("day");
    expect(world.starts).toEqual(["marketplace"]);
    expect(world.stops).toEqual([]);
  });

  it("starts after the idle time is reached and stops as soon as the owner returns", async () => {
    const rules = [rule({ action: "local-ai", start: "00:00", end: "23:59", idleMinutes: 10 })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 12), 100);
    expect(world.starts).toEqual([]);

    state = await runSchedule(state, rules, io, at(1, 12, 1), 700);
    expect(world.starts).toEqual(["local-ai"]);

    await runSchedule(state, rules, io, at(1, 12, 2), 5);
    expect(world.stops).toEqual(["local-ai"]);
  });

  it("stops what is running when its rule is deleted", async () => {
    const rules = [rule({ action: "marketplace", start: "22:00", end: "07:00" })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 23), null);
    state = await runSchedule(state, [], io, at(1, 23, 5), null);
    expect(world.stops).toEqual(["marketplace"]);
    expect(state).toEqual(idleSchedule);
  });

  it("reports why local AI ended once per distinct reason, and keeps restarting it", async () => {
    const rules = [rule({ action: "local-ai", start: "01:00", end: "05:00" })];
    const { io, world } = fakeIo();

    let state = await runSchedule(idleSchedule, rules, io, at(1, 1), null);
    world.localAi = false;
    world.message = "Stopped: not enough GPU memory.";
    state = await runSchedule(state, rules, io, at(1, 2, 1), null);
    world.localAi = false;
    state = await runSchedule(state, rules, io, at(1, 3, 5), null);
    expect(world.starts).toEqual(["local-ai", "local-ai", "local-ai"]);

    world.localAi = false;
    world.message = "Stopped: another app took the GPU.";
    await runSchedule(state, rules, io, at(1, 4, 10), null);
    expect(world.starts).toHaveLength(4);

    const endings = world.log.filter((entry) => entry.title === "Scheduled swarm work ended").map((entry) => entry.detail);
    expect(endings).toEqual(["Stopped: not enough GPU memory.", "Stopped: another app took the GPU."]);
  });

  it("does not restart or report local AI while its session is still running", async () => {
    const rules = [rule({ action: "local-ai", start: "01:00", end: "05:00" })];
    const { io, world } = fakeIo();

    const state = await runSchedule(idleSchedule, rules, io, at(1, 1), null);
    world.message = "Running Qwen2.5-1.5B-Instruct Q4_K_M.";
    await runSchedule(state, rules, io, at(1, 3), null);
    expect(world.starts).toEqual(["local-ai"]);
    expect(world.log.some((entry) => entry.title === "Scheduled swarm work ended")).toBe(false);
  });
});
