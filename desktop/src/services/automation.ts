// Schedules for the desktop host. When a schedule window opens, Volcore starts the
// chosen workload; when the window closes, it stops only what the schedule started.
// Everything here is pure or takes its side effects as an argument, so it can be tested
// without the native side.

import catalog from "../local-ai-models.json";
import type { ActivityCategory } from "../types";
import { fits } from "./localAiSource";

export type AutomationAction = "marketplace" | "local-ai";

export interface AutomationRule {
  id: string;
  enabled: boolean;
  action: AutomationAction;
  /** Days the window opens on: 0 = Sunday through 6 = Saturday. */
  days: number[];
  /** Local time as "HH:MM". An end earlier than the start runs past midnight. */
  start: string;
  end: string;
  /** Run only after this many minutes without keyboard or mouse input. 0 means no requirement. */
  idleMinutes: number;
  /** Local AI only: the catalog model and quantization to run. */
  model: string;
  quant: string;
}

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** A local AI session that ended on its own waits this long before the schedule starts it again. */
export const RESTART_COOLDOWN_MS = 60_000;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];

/** Minutes since midnight for an "HH:MM" string, or null when it is not a valid time. */
export function parseTime(text: string): number | null {
  const match = TIME.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function newRule(id: string): AutomationRule {
  const first = catalog[0];
  return {
    id,
    enabled: true,
    action: "marketplace",
    days: [0, 1, 2, 3, 4, 5, 6],
    start: "22:00",
    end: "07:00",
    idleMinutes: 0,
    model: first.name,
    quant: first.variants[0].quant,
  };
}

/** The first thing wrong with a rule, phrased for the owner, or null when the rule can be saved and run. */
export function ruleProblem(rule: AutomationRule): string | null {
  const start = parseTime(rule.start);
  const end = parseTime(rule.end);
  if (rule.days.length === 0) return "Choose at least one day.";
  if (start === null || end === null) return "Enter both a start and an end time.";
  if (start === end) return "The start and end times must be different.";
  if (!Number.isInteger(rule.idleMinutes) || rule.idleMinutes < 0 || rule.idleMinutes > 1440) {
    return "Idle time must be a whole number of minutes from 0 to 1440.";
  }
  if (rule.action === "local-ai") {
    const model = catalog.find((entry) => entry.name === rule.model);
    if (!model) return "Choose a model from the list.";
    if (!model.variants.some((variant) => variant.quant === rule.quant)) return "Choose a quantization for that model.";
  }
  return null;
}

/** True while the rule's time window is open, ignoring the idle requirement and the enabled flag. */
export function windowOpen(rule: AutomationRule, now: Date): boolean {
  const start = parseTime(rule.start);
  const end = parseTime(rule.end);
  if (start === null || end === null || start === end) return false;
  const minute = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  if (start < end) return rule.days.includes(today) && minute >= start && minute < end;
  // An overnight window: the evening part belongs to today, the morning part to yesterday's window.
  if (minute >= start) return rule.days.includes(today);
  return minute < end && rule.days.includes((today + 6) % 7);
}

/** Whether the rule wants its workload running right now. */
export function ruleActive(rule: AutomationRule, now: Date, idleSeconds: number | null): boolean {
  if (!rule.enabled || ruleProblem(rule) !== null || !windowOpen(rule, now)) return false;
  if (rule.idleMinutes === 0) return true;
  // If Windows cannot report idle time, the rule waits rather than guess that the PC is idle.
  return idleSeconds !== null && idleSeconds >= rule.idleMinutes * 60;
}

/** The first active rule in the list. Order is priority, so it decides overlapping windows. */
export function winningRule(rules: AutomationRule[], now: Date, idleSeconds: number | null): AutomationRule | null {
  return rules.find((rule) => ruleActive(rule, now, idleSeconds)) ?? null;
}

export function actionLabel(action: AutomationAction): string {
  return action === "marketplace" ? "Share GPU to the marketplace" : "Work on swarm tasks with local AI";
}

export function daysLabel(days: number[]): string {
  const unique = new Set(days);
  const same = (set: number[]) => set.length === unique.size && set.every((day) => unique.has(day));
  if (same([0, 1, 2, 3, 4, 5, 6])) return "Every day";
  if (same([1, 2, 3, 4, 5])) return "Weekdays";
  if (same([0, 6])) return "Weekends";
  return MONDAY_FIRST.filter((day) => unique.has(day)).map((day) => DAY_NAMES[day]).join(", ");
}

export function scheduleSummary(rule: AutomationRule): string {
  const overnight = (parseTime(rule.end) ?? 0) < (parseTime(rule.start) ?? 0);
  const past = overnight ? " (past midnight)" : "";
  const idle = rule.idleMinutes > 0 ? `, after ${rule.idleMinutes} min idle` : "";
  return `${daysLabel(rule.days)}, ${rule.start} to ${rule.end}${past}${idle}`;
}

/** The GPU with the most free memory that holds the model, or null when none does. */
export function bestFitDevice<T extends { freeMib: number }>(devices: T[], bytes: number): T | null {
  return devices.filter((device) => fits(bytes, device.freeMib)).sort((a, b) => b.freeMib - a.freeMib)[0] ?? null;
}

/**
 * What the schedule has done. It owns a workload only when it started it, and it
 * stops only what it owns. The owner's own Start or Stop releases ownership.
 */
export interface ScheduleState {
  ruleId: string | null;
  action: AutomationAction | null;
  owned: boolean;
  /** When the schedule last started the workload, in ms since the epoch. */
  startedAt: number;
  /** The last reason local AI gave for ending, so the same reason is reported only once. */
  note: string | null;
}

export const idleSchedule: ScheduleState = { ruleId: null, action: null, owned: false, startedAt: 0, note: null };

export interface LocalAiStatus {
  active: boolean;
  message: string;
}

export interface ScheduleLog {
  category: ActivityCategory;
  title: string;
  detail: string;
  tone: "positive" | "neutral" | "warning";
}

/** The side effects a schedule needs. The app supplies the real ones. */
export interface ScheduleIo {
  sharingOn(): boolean;
  /** Resolves true when sharing is on afterwards. */
  startSharing(): Promise<boolean>;
  stopSharing(): Promise<void>;
  localAiStatus(): Promise<LocalAiStatus>;
  /** Rejects with a reason the owner can read. */
  startLocalAi(rule: AutomationRule): Promise<void>;
  stopLocalAi(): Promise<void>;
  log(entry: ScheduleLog): void;
}

/** The owner started, paused or stopped this workload, so the schedule no longer owns it. */
export function releaseSchedule(state: ScheduleState, action: AutomationAction): ScheduleState {
  return state.owned && state.action === action ? { ...state, owned: false } : state;
}

async function startRule(rule: AutomationRule, io: ScheduleIo, quiet: boolean): Promise<boolean> {
  if (rule.action === "marketplace") {
    // Already sharing means the owner started it, so the schedule leaves it alone.
    if (io.sharingOn()) return false;
    const started = await io.startSharing();
    if (started && !quiet) io.log({ category: "sharing", title: "Scheduled sharing started", detail: scheduleSummary(rule), tone: "positive" });
    return started;
  }
  if (io.sharingOn()) {
    if (!quiet) {
      io.log({
        category: "system",
        title: "Scheduled swarm work skipped",
        detail: "Marketplace sharing is on. Local AI and sharing take turns on the GPU, so pause sharing to let it run.",
        tone: "warning",
      });
    }
    return false;
  }
  try {
    await io.startLocalAi(rule);
    if (!quiet) io.log({ category: "system", title: "Scheduled swarm work started", detail: scheduleSummary(rule), tone: "positive" });
    return true;
  } catch (error) {
    io.log({
      category: "system",
      title: "Scheduled swarm work did not start",
      detail: error instanceof Error ? error.message : String(error),
      tone: "warning",
    });
    return false;
  }
}

async function stopOwned(action: AutomationAction, io: ScheduleIo): Promise<void> {
  if (action === "marketplace") {
    if (!io.sharingOn()) return;
    await io.stopSharing();
    io.log({ category: "sharing", title: "Scheduled sharing stopped", detail: "The schedule window closed.", tone: "neutral" });
    return;
  }
  if (!(await io.localAiStatus()).active) return;
  await io.stopLocalAi();
  io.log({ category: "system", title: "Scheduled swarm work stopped", detail: "The schedule window closed.", tone: "neutral" });
}

/**
 * One pass of the schedule. It acts only when the winning window changes, so the
 * owner's own Start and Stop in the middle of a window are respected.
 */
export async function runSchedule(
  state: ScheduleState,
  rules: AutomationRule[],
  io: ScheduleIo,
  now: Date,
  idleSeconds: number | null,
): Promise<ScheduleState> {
  const winner = winningRule(rules, now, idleSeconds);
  const ms = now.getTime();
  const changed = (winner?.id ?? null) !== state.ruleId || (winner?.action ?? null) !== state.action;

  if (!changed) {
    // Same window as before. Only local AI that ended on its own is started again.
    if (!winner || !state.owned || state.action !== "local-ai") return state;
    if (ms - state.startedAt < RESTART_COOLDOWN_MS) return state;
    const status = await io.localAiStatus();
    if (status.active) return state;
    // Say why the last session ended, once per distinct reason, so the owner can see it.
    if (status.message && status.message !== state.note) {
      io.log({ category: "system", title: "Scheduled swarm work ended", detail: status.message, tone: "neutral" });
    }
    // A quiet restart: only a failure is logged, and it drops ownership so the schedule stops retrying.
    const restarted = await startRule(winner, io, true);
    return { ...state, owned: restarted, startedAt: ms, note: status.message || null };
  }

  if (state.owned && state.action) {
    // Same kind of work in the next window carries on without a restart.
    if (winner && winner.action === state.action) return { ...state, ruleId: winner.id };
    await stopOwned(state.action, io);
  }
  if (!winner) return idleSchedule;
  const owned = await startRule(winner, io, false);
  return { ruleId: winner.id, action: winner.action, owned, startedAt: ms, note: null };
}
