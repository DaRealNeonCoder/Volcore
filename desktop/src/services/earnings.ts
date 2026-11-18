import type { EarningsSnapshot } from "../types";

/** Earnings as the coordination server reports them (`provider_earnings`). USD. */
export interface ServerEarnings {
  pending: number;
  held: number;
  batched: number;
  paid: number;
  recorded: number;
  lifetime: number;
  /** Most recent jobs first. The server returns at most 50. */
  entries: Array<{
    jobId: string;
    amount: number;
    status: "pending" | "held" | "batched" | "paid" | "recorded";
    at: number;
  }>;
}

const DAY_MS = 86_400_000;

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function startOfToday(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Maps server earnings onto the dashboard snapshot.
 * - `pending` is everything earned but not yet sent (lifetime minus paid),
 *   including held and batched amounts.
 * - today / week / month sum the jobs the server returned. Only the 50 most
 *   recent are sent, so a very busy host can see an undercount for week and month.
 */
export function toEarningsSnapshot(s: ServerEarnings, now: number = Date.now()): EarningsSnapshot {
  const earnedSince = (since: number) =>
    round6(s.entries.filter((e) => e.at >= since && e.at <= now).reduce((sum, e) => sum + e.amount, 0));
  return {
    today: earnedSince(startOfToday(now)),
    week: earnedSince(now - 7 * DAY_MS),
    month: earnedSince(now - 30 * DAY_MS),
    lifetime: round6(s.lifetime),
    pending: round6(s.lifetime - s.paid),
    chart: [],
  };
}

/** Per-job lines. Only money that has actually been sent is "finalized". */
export function toEarningTransactions(s: ServerEarnings): Array<{
  id: string;
  description: string;
  amount: number;
  status: "estimated" | "finalized";
}> {
  return s.entries.map((e) => ({
    id: e.jobId,
    description: `Job ${e.jobId.slice(0, 8)}`,
    amount: e.amount,
    status: e.status === "paid" ? "finalized" : "estimated",
  }));
}
