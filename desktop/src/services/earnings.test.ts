import { describe, expect, it } from "vitest";
import { toEarningTransactions, toEarningsSnapshot, type ServerEarnings } from "./earnings";

const DAY = 86_400_000;
// 18 Nov 2026, 15:00 local time.
const now = new Date(2026, 10, 18, 15, 0, 0).getTime();

const empty: ServerEarnings = { pending: 0, held: 0, batched: 0, paid: 0, recorded: 0, lifetime: 0, entries: [] };

describe("toEarningsSnapshot", () => {
  it("is all zeros with no jobs", () => {
    expect(toEarningsSnapshot(empty, now)).toEqual({ today: 0, week: 0, month: 0, lifetime: 0, pending: 0, chart: [] });
  });

  it("sums earnings into today, week and month windows", () => {
    const s: ServerEarnings = {
      ...empty,
      paid: 0.5,
      lifetime: 1.4,
      entries: [
        { jobId: "a", amount: 0.2, status: "pending", at: now - 2 * 3_600_000 }, // earlier today
        { jobId: "b", amount: 0.3, status: "pending", at: now - 2 * DAY },       // within a week
        { jobId: "c", amount: 0.4, status: "pending", at: now - 20 * DAY },      // within a month
        { jobId: "d", amount: 0.5, status: "paid", at: now - 40 * DAY },         // older than a month
      ],
    };
    const snap = toEarningsSnapshot(s, now);
    expect(snap.today).toBeCloseTo(0.2, 6);
    expect(snap.week).toBeCloseTo(0.5, 6);
    expect(snap.month).toBeCloseTo(0.9, 6);
    expect(snap.lifetime).toBeCloseTo(1.4, 6);
  });

  it("treats everything not yet paid out as pending, including held and batched", () => {
    const s: ServerEarnings = { ...empty, lifetime: 1.4, paid: 0.5, held: 0.25, batched: 0.1 };
    expect(toEarningsSnapshot(s, now).pending).toBeCloseTo(0.9, 6);
  });
});

describe("toEarningTransactions", () => {
  it("marks only paid jobs as finalized", () => {
    const s: ServerEarnings = {
      ...empty,
      entries: [
        { jobId: "job-aaaaaaaaaaaa", amount: 0.1, status: "paid", at: now },
        { jobId: "job-bbbbbbbbbbbb", amount: 0.2, status: "recorded", at: now },
        { jobId: "job-cccccccccccc", amount: 0.3, status: "held", at: now },
      ],
    };
    expect(toEarningTransactions(s).map((t) => t.status)).toEqual(["finalized", "estimated", "estimated"]);
    expect(toEarningTransactions(s)[0]).toEqual({ id: "job-aaaaaaaaaaaa", description: "Job job-aaaa", amount: 0.1, status: "finalized" });
  });
});
