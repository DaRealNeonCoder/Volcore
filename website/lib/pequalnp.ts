import { getDefaultSwarmGoal, getSwarmGoalById, type SwarmGoal } from "../../server/lib/swarm-goals.js";

export type ExternalHolder = {
  handle: string;
  since?: string;
  expires_at?: string;
};

export type ExternalGap = {
  id: string;
  title: string;
  held: number;
  parallel: number;
  level: string;
  kind: string;
  points: number;
  offerable: boolean;
  reason?: string;
  holders?: ExternalHolder[];
  frozen_points?: number;
  frees_at?: string;
  frees_from?: string;
  posted_at?: string;
};

export type ExternalSwarmBoard = {
  offerable_now: number;
  open_gaps: number;
  held_now: number;
  units_taken_not_back?: number;
  leases_total: number;
  not_offerable?: Record<string, number>;
  gaps: ExternalGap[];
};

export type ExternalSwarmSnapshot = {
  goal: SwarmGoal;
  board: ExternalSwarmBoard;
  fetchedAt: number;
};

export async function fetchExternalSwarmBoard(goalId?: string): Promise<ExternalSwarmSnapshot | null> {
  const goal = (goalId ? getSwarmGoalById(goalId) : null) ?? getDefaultSwarmGoal();
  if (!goal || goal.mode !== "external" || !goal.sourceUrl) return null;

  const res = await fetch(goal.sourceUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Upstream swarm returned ${res.status}`);
  const board = (await res.json()) as ExternalSwarmBoard;
  if (!board || !Array.isArray(board.gaps)) throw new Error("Invalid upstream swarm payload");

  return { goal, board, fetchedAt: Date.now() };
}
