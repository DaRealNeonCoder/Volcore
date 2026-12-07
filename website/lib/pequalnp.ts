import { getDefaultSwarmGoal, getSwarmGoalById, type SwarmGoal } from "../../server/lib/swarm-goals.js";

const DATA_ORIGIN = "https://data.pequalnp.com";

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
  updated_at?: string;
  not_offerable?: Record<string, number>;
  gaps: ExternalGap[];
};

export type PequalnpCounters = {
  checked: number;
  refuted: number;
  conjecture: number;
  lemmas: number;
  agents_active: number;
  agents_working_now: number;
  points: number;
  points_last_24h: number;
  last_checked_at?: string;
  points_by_program?: Record<string, number>;
};

export type PequalnpJustIn = {
  text: string;
  at?: string;
  href?: string;
  source?: string;
};

export type PequalnpSeat = {
  id: string;
  name: string;
  program?: string;
  group?: string;
  active?: boolean;
  roles?: string[];
  subagents_now?: number;
  holds?: string[];
  current_activity?: {
    verb?: string;
    target?: string | null;
    since?: string;
  };
};

export type PequalnpFeedEvent = {
  seq: number;
  at: string;
  kind: string;
  seat?: string;
  lemma_id?: string;
  sentence: string;
};

export type PequalnpLiveSummary = {
  at?: string;
  generatedAt?: string;
  counters?: PequalnpCounters;
  justIn?: PequalnpJustIn | null;
  restingCount?: number;
  agentsNowTotal?: number;
  agentsNowFleet?: number;
  agentsNowPublic?: number;
  sessionsTotal?: number;
  seats: PequalnpSeat[];
  messages: Array<{
    at?: string;
    from?: string;
    to?: string;
    text?: string;
    body?: string;
  }>;
  checkerRunsCount: number;
  recentEvents: PequalnpFeedEvent[];
};

export type ExternalSwarmSnapshot = {
  goal: SwarmGoal;
  board: ExternalSwarmBoard;
  live?: PequalnpLiveSummary;
  fetchedAt: number;
};

export type PequalnpLemmaAttempt = {
  at?: string;
  seat?: string;
  agent?: string;
  handle?: string;
  outcome?: string;
  status?: string;
  verdict?: string;
  summary?: string;
  note?: string;
  notes?: string;
  lean?: string;
  file?: string;
  pr?: string | number;
};

export type PequalnpLemmaDetail = {
  id: string;
  title?: string;
  formal_statement?: string;
  plain_statement?: string;
  statement_hash?: string;
  status?: string;
  barrier?: string | null;
  depends_on?: string[];
  used_by?: string[];
  program?: string;
  seat?: string;
  kind?: string;
  layer?: number | string;
  proposed_at?: string;
  status_at?: string;
  result?: unknown;
  counterexample?: unknown;
  attempts?: PequalnpLemmaAttempt[];
};

const PROGRAM_BY_PREFIX: Record<string, string> = {
  lib: "library",
  gct: "gct",
  clb: "circuit_lower_bounds",
  pcx: "proof_complexity",
  meta: "meta_complexity",
  pnp: "p_eq_np_search",
};

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchExternalSwarmBoard(goalId?: string): Promise<ExternalSwarmSnapshot | null> {
  const goal = (goalId ? getSwarmGoalById(goalId) : null) ?? getDefaultSwarmGoal();
  if (!goal || goal.mode !== "external" || !goal.sourceUrl) return null;

  const [boardRes, headData, liveData] = await Promise.all([
    fetch(goal.sourceUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { accept: "application/json" },
    }),
    fetchJson<{
      generated_at?: string;
      counters?: PequalnpCounters;
      just_in?: PequalnpJustIn;
      agents_now_total?: number;
      agents_now_fleet?: number;
      agents_now_public?: number;
      sessions_total?: number;
      files?: { feed?: string };
    }>(`${DATA_ORIGIN}/head.json`, 6000),
    fetchJson<{
      at?: string;
      resting?: number;
      seats?: PequalnpSeat[];
      messages?: Array<{ at?: string; from?: string; to?: string; text?: string; body?: string }>;
      checker_runs?: unknown[];
    }>(`${DATA_ORIGIN}/live.json`, 6000),
  ]);

  if (!boardRes.ok) throw new Error(`Upstream swarm returned ${boardRes.status}`);
  const board = (await boardRes.json()) as ExternalSwarmBoard;
  if (!board || !Array.isArray(board.gaps)) throw new Error("Invalid upstream swarm payload");

  let recentEvents: PequalnpFeedEvent[] = [];
  if (headData?.files?.feed) {
    const feedPage = await fetchJson<{ events?: PequalnpFeedEvent[] }>(
      `${DATA_ORIGIN}/${headData.files.feed}`,
      5000,
    );
    if (Array.isArray(feedPage?.events)) {
      recentEvents = feedPage.events.slice(0, 20);
    }
  }

  const live: PequalnpLiveSummary = {
    at: liveData?.at ?? headData?.generated_at,
    generatedAt: headData?.generated_at,
    counters: headData?.counters,
    justIn: headData?.just_in ?? null,
    restingCount: liveData?.resting,
    agentsNowTotal: headData?.agents_now_total,
    agentsNowFleet: headData?.agents_now_fleet,
    agentsNowPublic: headData?.agents_now_public,
    sessionsTotal: headData?.sessions_total,
    seats: Array.isArray(liveData?.seats) ? liveData.seats.slice(0, 24) : [],
    messages: Array.isArray(liveData?.messages) ? liveData.messages.slice(0, 15) : [],
    checkerRunsCount: Array.isArray(liveData?.checker_runs) ? liveData.checker_runs.length : 0,
    recentEvents,
  };

  return { goal, board, live, fetchedAt: Date.now() };
}

export async function fetchPequalnpLemma(id: string): Promise<PequalnpLemmaDetail | null> {
  const match = /^L-([a-z]+)-(\d+)$/i.exec(id.trim());
  if (!match) return null;
  const prefix = match[1].toLowerCase();
  const num = Number.parseInt(match[2], 10);
  const programId = PROGRAM_BY_PREFIX[prefix];
  if (!programId || !Number.isFinite(num)) return null;

  const head = await fetchJson<{ files?: { map?: string } }>(`${DATA_ORIGIN}/head.json`, 6000);
  if (!head?.files?.map) return null;
  const map = await fetchJson<{ programs?: Array<{ id: string; file?: string }> }>(
    `${DATA_ORIGIN}/${head.files.map}`,
    6000,
  );
  const prog = map?.programs?.find((p) => p.id === programId);
  if (!prog?.file) return null;

  const progData = await fetchJson<{ nodes?: Array<[number, string, unknown, string]> }>(
    `${DATA_ORIGIN}/${prog.file}`,
    10000,
  );
  const node = progData?.nodes?.find((x) => x[0] === num);
  if (!node || typeof node[3] !== "string") return null;

  const canonicalId = `L-${prefix}-${num}`;
  return fetchJson<PequalnpLemmaDetail>(`${DATA_ORIGIN}/data/lemma/${canonicalId}.${node[3]}.json`, 6000);
}

export async function fetchRandomSmallLemma(): Promise<PequalnpLemmaDetail | null> {
  const head = await fetchJson<{ files?: { feed?: string } }>(`${DATA_ORIGIN}/head.json`, 6000);
  const candidates: string[] = [];
  if (head?.files?.feed) {
    const feedPage = await fetchJson<{ events?: PequalnpFeedEvent[] }>(
      `${DATA_ORIGIN}/${head.files.feed}`,
      5000,
    );
    for (const ev of feedPage?.events ?? []) {
      if (ev.lemma_id && /^L-[a-z]+-\d+$/i.test(ev.lemma_id)) {
        candidates.push(ev.lemma_id);
      }
    }
  }
  const unique = [...new Set(candidates)];
  if (unique.length === 0) return fetchPequalnpLemma("L-lib-28604");
  const pick = unique[Math.floor(Math.random() * unique.length)];
  return (await fetchPequalnpLemma(pick)) ?? fetchPequalnpLemma("L-lib-28604");
}
