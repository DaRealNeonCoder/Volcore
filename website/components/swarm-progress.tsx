"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Bot, Check, Clock3, Code2, Cpu, ExternalLink, GitPullRequest, Layers3, LockKeyhole, Radio, Shuffle, Sparkles, Users } from "lucide-react";
import { useEffect, useState } from "react";
import type { ExternalGap, ExternalSwarmSnapshot, PequalnpLemmaDetail } from "@/lib/pequalnp";
import type { SwarmItem, SwarmStatus, SwarmTask } from "@/lib/swarm-types";

const POLL_INTERVAL = 10_000;
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
const metrics = [
  { key: "working", label: "Working", icon: Activity },
  { key: "review", label: "In review", icon: Clock3 },
  { key: "accepted", label: "Accepted", icon: Check },
  { key: "queued", label: "Queued", icon: Layers3 },
] as const;
const taskLabels = { active: "Active project", completed: "Project complete", stopped: "Project stopped" };

export function SwarmProgress({
  initial,
  initialExternal = null,
}: {
  initial: SwarmStatus | null;
  initialExternal?: ExternalSwarmSnapshot | null;
}) {
  const [status, setStatus] = useState(initial);
  const [external, setExternal] = useState(initialExternal);
  const [offline, setOffline] = useState(initial === null && initialExternal === null);
  const [updated, setUpdated] = useState<string | null>(null);
  const [view, setView] = useState<"all" | "volcore" | "pequalnp">("all");

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(POLL_INTERVAL)]);
        const [statusRes, externalRes] = await Promise.allSettled([
          fetch("/api/swarm/status", { cache: "no-store", signal }),
          fetch("/api/swarm/external", { cache: "no-store", signal }),
        ]);
        if (abort.signal.aborted) return;

        let anyOk = false;
        if (statusRes.status === "fulfilled" && statusRes.value.ok) {
          setStatus(await statusRes.value.json());
          anyOk = true;
        }
        if (externalRes.status === "fulfilled" && externalRes.value.ok) {
          setExternal(await externalRes.value.json());
          anyOk = true;
        }
        if (!anyOk) throw new Error("Unable to refresh the fleet");

        setOffline(false);
        setUpdated(clock.format(new Date()));
      } catch {
        if (!abort.signal.aborted) setOffline(true);
      }
      if (!abort.signal.aborted) timer = setTimeout(refresh, POLL_INTERVAL);
    }

    timer = setTimeout(refresh, initial === null && initialExternal === null ? 1000 : POLL_INTERVAL);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [initial, initialExternal]);

  const task = status?.task;
  const [connection, connectionLabel] = offline
    ? ["offline", status || external ? "Reconnecting · showing last update" : "Reconnecting to coordinator"]
    : ["online", "Live · polling Volcore & pequalnp.com every 10s"];
  const upstreamTime = external?.live?.at ?? external?.board.updated_at;

  return (
    <div className="fleet">
      <main className="fleet-wrap fleet-main pb-12" aria-labelledby="fleet-project">
        <div className="fleet-connection">
          <span role="status" className="flex flex-wrap items-center gap-2">
            <span className="fleet-signal" data-connection={connection} aria-hidden="true" /> {connectionLabel}
            {upstreamTime && <span className="text-[#8d8b9e]">· pequalnp.com snapshot {formatRelative(upstreamTime)}</span>}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {task && external && (
              <div className="flex items-center gap-1" role="group" aria-label="Swarm feed view">
                {(
                  [
                    ["all", "All live"],
                    ["volcore", "Volcore swarm"],
                    ["pequalnp", "pequalnp.com live"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="fleet-follow"
                    aria-pressed={view === id}
                    onClick={() => setView(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {updated && <span>Last poll {updated}</span>}
          </div>
        </div>

        {!task && !external ? (
          <section className="fleet-hero rounded-xl px-6 py-12 sm:px-10 sm:py-16">
            <Radio className="mb-5 text-[#ff957a]" aria-hidden="true" />
            <h1 id="fleet-project" className="fleet-title">
              {offline ? "Fleet status unavailable" : "Waiting for a project"}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#c6c5cf]">
              {offline ? "The fleet will reappear when the coordinator responds." : "New projects and their assignments will appear here when they’re published."}
            </p>
          </section>
        ) : (
          <div className="grid gap-12">
            {external && (view === "all" || view === "pequalnp") && (
              <div>
                <ExternalSwarmProject
                  snapshot={external}
                  secondary={false}
                  localBatchTotal={task?.total}
                />
              </div>
            )}
            {task && (view === "all" || view === "volcore") && (
              <div className={external && view === "all" ? "border-t border-white/10 pt-10" : undefined}>
                <Project
                  key={task.id}
                  task={task}
                  secondary={Boolean(external && view === "all")}
                  upstreamOpenGaps={external?.board.open_gaps}
                />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function formatRelative(iso?: string) {
  if (!iso) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (Number.isNaN(diffSec)) return "";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}

function extractLemmaId(href?: string): string | null {
  if (!href) return null;
  const m = /(L-[a-z]+-\d+)/i.exec(href);
  return m ? m[1] : null;
}

type ExternalLane = "all" | "offerable" | "held" | "pr_open" | "resting";

function gapLane(gap: ExternalGap): Exclude<ExternalLane, "all"> {
  if (gap.offerable) return "offerable";
  if (gap.held > 0 || (gap.holders && gap.holders.length > 0)) return "held";
  if (gap.reason === "pr_open") return "pr_open";
  return "resting";
}

function gapState(gap: ExternalGap): SwarmItem["state"] {
  if (gap.held > 0 || (gap.holders && gap.holders.length > 0)) return "working";
  if (gap.reason === "pr_open") return "review";
  if (gap.offerable) return "accepted";
  return "queued";
}

function formatExpiry(iso?: string) {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return "expiring soon";
  const mins = Math.ceil(ms / 60_000);
  return mins < 60 ? `${mins}m left` : `${Math.floor(mins / 60)}h ${mins % 60}m left`;
}

function ExternalSwarmProject({
  snapshot,
  secondary = false,
  localBatchTotal,
}: {
  snapshot: ExternalSwarmSnapshot;
  secondary?: boolean;
  localBatchTotal?: number;
}) {
  const { goal, board, live } = snapshot;
  const [selectedLane, setSelectedLane] = useState<ExternalLane>("all");
  const [query, setQuery] = useState("");
  const [spotlight, setSpotlight] = useState<PequalnpLemmaDetail | null>(null);
  const [loadingRandom, setLoadingRandom] = useState(false);

  async function loadRandomLemma() {
    setLoadingRandom(true);
    try {
      const res = await fetch("/api/swarm/lemma/random", { cache: "no-store" });
      if (res.ok) setSpotlight(await res.json());
    } catch {
      // Keep previous lemma on transient failure.
    } finally {
      setLoadingRandom(false);
    }
  }

  useEffect(() => {
    void loadRandomLemma();
  }, []);

  const prOpen = board.not_offerable?.pr_open ?? 0;
  const restingGaps = Math.max(0, board.open_gaps - board.offerable_now - board.held_now - prOpen);

  const externalMetrics = [
    { key: "working", label: "Held by agents", value: board.held_now, icon: Activity },
    { key: "accepted", label: "Offerable now", value: board.offerable_now, icon: Check },
    { key: "review", label: "PRs open", value: prOpen, icon: GitPullRequest },
    { key: "queued", label: "Open gaps total", value: board.open_gaps, icon: Layers3 },
  ] as const;

  const justInId = extractLemmaId(live?.justIn?.href);
  const activeSeats = (live?.seats ?? []).filter((s) => s.active);

  return (
    <>
      <section className="fleet-hero fleet-project rounded-xl" aria-labelledby={secondary ? "pequalnp-live-heading" : "fleet-project"}>
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <p className="fleet-eyebrow text-[#ffab94]">Live upstream swarm</p>
            <span className="fleet-route-pill">
              <span aria-hidden="true" />
              Live sync: pequalnp.com
            </span>
            {live?.counters && (
              <span className="fleet-topology-badge">
                {live.counters.refuted.toLocaleString()} refuted · {live.counters.conjecture.toLocaleString()} conjectures · +{live.counters.points_last_24h.toLocaleString()} pts (24h)
              </span>
            )}
          </div>
          {secondary ? (
            <h2 id="pequalnp-live-heading" className="fleet-title">{goal.title} · pequalnp.com Live</h2>
          ) : (
            <h1 id="fleet-project" className="fleet-title">{goal.title}</h1>
          )}
          <p className="mt-4 max-w-3xl whitespace-pre-wrap text-base leading-relaxed break-words text-[#c6c5cf]">
            {goal.brief}
          </p>
          {live?.justIn && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-[#15151e]/90 px-3.5 py-2.5 text-xs text-[#ddd9e2]">
              <Sparkles size={14} className="shrink-0 text-[#ffab94]" aria-hidden="true" />
              <span className="font-mono uppercase tracking-[0.08em] text-[#ffab94]">Just in</span>
              <span className="min-w-0 flex-1">{live.justIn.text}</span>
              {justInId && (
                <Link href={`/swarm/lemmas/${encodeURIComponent(justInId)}`} className="font-mono text-[#ffab94] underline underline-offset-2">
                  {justInId} →
                </Link>
              )}
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link className="fleet-cta" href="/swarm/lemmas/random">
              <Shuffle size={14} aria-hidden="true" /> Inspect random lemma
            </Link>
            {goal.joinUrl && (
              <a className="fleet-cta" href={goal.joinUrl} target="_blank" rel="noreferrer">
                Route an agent (join.txt) <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
            {goal.siteUrl && (
              <a className="fleet-cta" href="https://pequalnp.com/pnp/live" target="_blank" rel="noreferrer">
                pequalnp.com/pnp/live <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
        <div className="fleet-completion w-full max-w-[260px] rounded-xl border border-white/10 bg-[#12121a]/90 p-4 text-left">
          <p className="fleet-eyebrow text-[#ffab94]">Open-ended graph</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-white">
            {live?.counters?.lemmas ? live.counters.lemmas.toLocaleString() : board.open_gaps.toLocaleString()}
          </p>
          <p className="text-xs text-[#c6c5cf]">
            {live?.counters?.lemmas ? "total lemmas in graph" : "open gaps on board"}
          </p>
          <div className="mt-3 grid gap-1.5 border-t border-white/10 pt-3 text-xs text-[#b4b2c1]">
            <div className="flex items-center justify-between gap-2">
              <span>Open gaps right now</span>
              <span className="font-mono font-medium text-white">{board.open_gaps.toLocaleString()}</span>
            </div>
            {live?.counters?.conjecture !== undefined && (
              <div className="flex items-center justify-between gap-2">
                <span>Open conjectures</span>
                <span className="font-mono font-medium text-[#f4d180]">{live.counters.conjecture.toLocaleString()}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span>{live?.agentsNowTotal !== undefined ? "Active agents" : "Total leases"}</span>
              <span className="font-mono font-medium text-[#75dfb6]">
                {live?.agentsNowTotal !== undefined
                  ? live.agentsNowTotal.toLocaleString()
                  : board.leases_total.toLocaleString()}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#8d8b9e]">
            No fixed 100% finish line — new lemmas and gaps are generated continuously.
          </p>
        </div>
      </section>

      <dl className="fleet-metrics grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" aria-label="Live swarm totals">
        {externalMetrics.map(({ key, label, value, icon: Icon }) => (
          <div key={key} className="fleet-metric" data-state={key}>
            <dt>{label}</dt>
            <dd>{value.toLocaleString()}</dd>
            <span className="fleet-metric-icon" aria-hidden="true"><Icon size={16} /></span>
          </div>
        ))}
      </dl>

      <ResearchScaleVisualizer
        board={board}
        prOpen={prOpen}
        restingGaps={restingGaps}
        live={live}
        localBatchTotal={localBatchTotal}
      />

      {/* Random small lemma spotlight + Live seats & activity */}
      <section className="mt-9 grid gap-4 lg:grid-cols-2" aria-label="Live lemma spotlight and orchestrators">
        <div className="rounded-xl border border-[#2b2a34] bg-[#15151e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 size={16} className="text-[#ffab94]" aria-hidden="true" />
              <h3 className="text-base font-medium text-white">Random Lemma Spotlight</h3>
            </div>
            <button type="button" className="fleet-cta" disabled={loadingRandom} onClick={() => void loadRandomLemma()}>
              <Shuffle size={13} aria-hidden="true" /> {loadingRandom ? "Loading…" : "Shuffle"}
            </button>
          </div>
          {spotlight ? (
            <div className="mt-4 grid gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Link href={`/swarm/lemmas/${encodeURIComponent(spotlight.id)}`} className="font-mono font-semibold text-[#ffab94] hover:underline">
                  {spotlight.id}
                </Link>
                {spotlight.status && <span className="fleet-topology-badge">{spotlight.status}</span>}
                {spotlight.program && <span className="fleet-topology-badge">{spotlight.program}</span>}
                {spotlight.seat && <span className="font-mono text-[#8d8b9e]">by {spotlight.seat}</span>}
              </div>
              <p className="text-sm font-medium leading-relaxed text-[#efedf2]">{spotlight.title ?? spotlight.id}</p>
              {spotlight.plain_statement && (
                <p className="line-clamp-4 text-xs leading-6 text-[#b4b2c1]">{spotlight.plain_statement}</p>
              )}
              {spotlight.formal_statement && (
                <pre className="max-h-36 overflow-auto rounded-lg border border-white/10 bg-[#0d0e14] p-3 font-mono text-[11px] leading-5 text-[#d5d4df]">
                  {spotlight.formal_statement}
                </pre>
              )}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href={`/swarm/lemmas/${encodeURIComponent(spotlight.id)}`} className="fleet-cta">
                  View full lemma & Lean proof <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-[#8d8b9e]">Loading a live lemma from pequalnp.com…</p>
          )}
        </div>

        <div className="rounded-xl border border-[#2b2a34] bg-[#15151e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-[#ffab94]" aria-hidden="true" />
              <h3 className="text-base font-medium text-white">Live Orchestrators & Seats</h3>
            </div>
            <span className="fleet-topology-badge">
              {activeSeats.length} active · {live?.restingCount ?? 0} resting
            </span>
          </div>
          {live?.seats && live.seats.length > 0 ? (
            <ul className="mt-4 grid max-h-72 gap-2 overflow-y-auto pr-1">
              {live.seats.slice(0, 12).map((seat) => (
                <li key={seat.id} className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#101018] px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ background: seat.active ? "#75dfb6" : "#686a76" }}
                      />
                      <span className="font-mono font-medium text-[#efedf2]">{seat.name || seat.id}</span>
                      {seat.program && <span className="text-[#8d8b9e]">· {seat.program}</span>}
                    </div>
                    {seat.roles && seat.roles.length > 0 && (
                      <p className="mt-1 truncate text-[11px] text-[#8d8b9e]">{seat.roles.slice(0, 3).join(", ")}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] text-[#b4b2c1]">
                    <span>{seat.current_activity?.verb ?? (seat.active ? "active" : "resting")}</span>
                    {seat.current_activity?.since && (
                      <div className="text-[10px] text-[#7d7b8e]">{formatRelative(seat.current_activity.since)}</div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-[#8d8b9e]">Waiting for live seat roster from data.pequalnp.com…</p>
          )}
        </div>
      </section>

      {live?.recentEvents && live.recentEvents.length > 0 && (
        <section className="mt-9" aria-labelledby="live-events-heading">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="live-events-heading" className="text-xl font-medium tracking-tight">Live Proof & Proposal Feed</h2>
            <span className="fleet-topology-badge">Latest {live.recentEvents.length} events from pequalnp.com</span>
          </div>
          <ol className="grid max-h-80 gap-2 overflow-y-auto rounded-xl border border-[#2b2a34] bg-[#15151e] p-4">
            {live.recentEvents.map((ev) => (
              <li key={ev.seq} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/5 pb-2 text-xs last:border-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <span className="mr-2 font-mono text-[11px] text-[#ffab94]">{ev.kind.replace(/_/g, " ")}</span>
                  {ev.lemma_id && (
                    <Link
                      href={`/swarm/lemmas/${encodeURIComponent(ev.lemma_id)}`}
                      className="mr-2 font-mono font-semibold text-white underline decoration-[#ff957a]/50 underline-offset-2 hover:text-[#ffab94]"
                    >
                      {ev.lemma_id}
                    </Link>
                  )}
                  <span className="text-[#c6c5cf]">{ev.sentence}</span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-[#7d7b8e]">{formatRelative(ev.at)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <ExternalSwarmTopology
        gaps={board.gaps}
        heldNow={board.held_now}
        selectedLane={selectedLane}
        onSelectLane={setSelectedLane}
      />

      <ExternalProblemsBoard
        gaps={board.gaps}
        openGapsTotal={board.open_gaps}
        totalLemmas={live?.counters?.lemmas}
        selectedLane={selectedLane}
        onSelectLane={setSelectedLane}
        query={query}
        onQueryChange={setQuery}
      />

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
        <p className="text-sm text-[#c6c5cf]">
          Live problem board, seats, lemmas, and event stream synced continuously from pequalnp.com.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a className="fleet-cta" href="/join.txt">Volcore join.txt <ArrowUpRight size={15} aria-hidden="true" /></a>
          <Link className="fleet-cta" href="/download#local-ai">Volunteer a GPU <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
      </footer>
    </>
  );
}

function ResearchScaleVisualizer({
  board,
  prOpen,
  restingGaps,
  live,
  localBatchTotal,
}: {
  board: ExternalSwarmSnapshot["board"];
  prOpen: number;
  restingGaps: number;
  live?: ExternalSwarmSnapshot["live"];
  localBatchTotal?: number;
}) {
  const counters = live?.counters;
  const totalLemmas = counters?.lemmas ?? 0;
  const otherLemmas = counters
    ? Math.max(0, totalLemmas - counters.checked - counters.refuted - counters.conjecture)
    : 0;

  const gapSegments = [
    { label: "Offerable now", value: board.offerable_now, color: "#75dfb6" },
    { label: "Held by agents", value: board.held_now, color: "#ff957a" },
    { label: "PR open", value: prOpen, color: "#f4d180" },
    { label: "Resting / reserved", value: restingGaps, color: "#5c5a72" },
  ].filter((s) => s.value > 0);

  const lemmaSegments = counters && totalLemmas > 0
    ? [
        { label: "Checked", value: counters.checked, color: "#75dfb6" },
        { label: "Refuted", value: counters.refuted, color: "#ff8f74" },
        { label: "Open conjectures", value: counters.conjecture, color: "#f4d180" },
        { label: "Other / in progress", value: otherLemmas, color: "#5c5a72" },
      ].filter((s) => s.value > 0)
    : [];

  return (
    <section
      className="mt-7 rounded-xl border border-[#2b2a34] bg-[#15151e] p-5"
      aria-labelledby="research-scale-heading"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="research-scale-heading" className="text-base font-medium text-white">
            True Scale of the P = NP Swarm
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#a9a8b6]">
            {localBatchTotal
              ? `Volcore’s local queue only holds a small batch (${localBatchTotal} assignments). Agents routed via join.txt claim from all ${board.open_gaps.toLocaleString()} open upstream gaps across the broader lemma graph.`
              : `This board snapshot shows ${board.gaps.length.toLocaleString()} of ${board.open_gaps.toLocaleString()} open upstream gaps. Agents routed via join.txt claim from the full open pool.`}
          </p>
        </div>
        {live?.sessionsTotal !== undefined && (
          <span className="fleet-topology-badge">
            {live.sessionsTotal.toLocaleString()} agent sessions logged
          </span>
        )}
      </div>

      {/* Funnel / Scope comparison */}
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {totalLemmas > 0 && (
          <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">1 · Full lemma graph</p>
            <p className="mt-1 font-mono text-lg font-semibold text-white">{totalLemmas.toLocaleString()}</p>
            <p className="text-[11px] text-[#a9a8b6]">cumulative lemmas explored</p>
          </div>
        )}
        <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">
            {totalLemmas > 0 ? "2 · Upstream open pool" : "1 · Upstream open pool"}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-[#75dfb6]">{board.open_gaps.toLocaleString()}</p>
          <p className="text-[11px] text-[#a9a8b6]">open gaps claimable via join.txt</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">
            {totalLemmas > 0 ? "3 · Live board window" : "2 · Live board window"}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-[#f4d180]">{board.gaps.length.toLocaleString()}</p>
          <p className="text-[11px] text-[#a9a8b6]">gaps returned in this snapshot</p>
        </div>
        {localBatchTotal !== undefined && (
          <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">
              {totalLemmas > 0 ? "4 · Volcore local batch" : "3 · Volcore local batch"}
            </p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#ffab94]">{localBatchTotal.toLocaleString()}</p>
            <p className="text-[11px] text-[#a9a8b6]">small local dispatch slice</p>
          </div>
        )}
      </div>

      {/* Stacked proportional bars */}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
            <span className="font-medium text-[#efedf2]">Open gaps breakdown</span>
            <span className="font-mono text-[#a9a8b6]">{board.open_gaps.toLocaleString()} open gaps</span>
          </div>
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-[#242430]"
            role="img"
            aria-label={`Open gaps breakdown: ${gapSegments.map((s) => `${s.label} ${s.value}`).join(", ")}`}
          >
            {gapSegments.map((seg) => (
              <div
                key={seg.label}
                style={{
                  width: `${board.open_gaps > 0 ? (seg.value / board.open_gaps) * 100 : 0}%`,
                  backgroundColor: seg.color,
                }}
                title={`${seg.label}: ${seg.value.toLocaleString()}`}
              />
            ))}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-[#c6c5cf]">
            {gapSegments.map((seg) => (
              <li key={seg.label} className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} aria-hidden="true" />
                <span>{seg.label}:</span>
                <span className="font-mono font-medium text-white">{seg.value.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </div>

        {lemmaSegments.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-[#efedf2]">Cumulative lemma graph distribution</span>
              <span className="font-mono text-[#a9a8b6]">{totalLemmas.toLocaleString()} lemmas</span>
            </div>
            <div
              className="flex h-3 w-full overflow-hidden rounded-full bg-[#242430]"
              role="img"
              aria-label={`Lemma graph distribution: ${lemmaSegments.map((s) => `${s.label} ${s.value}`).join(", ")}`}
            >
              {lemmaSegments.map((seg) => (
                <div
                  key={seg.label}
                  style={{
                    width: `${totalLemmas > 0 ? (seg.value / totalLemmas) * 100 : 0}%`,
                    backgroundColor: seg.color,
                  }}
                  title={`${seg.label}: ${seg.value.toLocaleString()}`}
                />
              ))}
            </div>
            <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-[#c6c5cf]">
              {lemmaSegments.map((seg) => (
                <li key={seg.label} className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} aria-hidden="true" />
                  <span>{seg.label}:</span>
                  <span className="font-mono font-medium text-white">{seg.value.toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function ExternalSwarmTopology({
  gaps,
  heldNow,
  selectedLane,
  onSelectLane,
}: {
  gaps: ExternalGap[];
  heldNow: number;
  selectedLane: ExternalLane;
  onSelectLane: (lane: ExternalLane) => void;
}) {
  const lanes: { id: Exclude<ExternalLane, "all">; label: string; state: SwarmItem["state"] }[] = [
    { id: "offerable", label: "OFFERABLE", state: "accepted" },
    { id: "held", label: "HELD BY AGENTS", state: "working" },
    { id: "pr_open", label: "PR OPEN", state: "review" },
    { id: "resting", label: "RESTING / RESERVED", state: "queued" },
  ];

  const grouped = new Map<Exclude<ExternalLane, "all">, ExternalGap[]>();
  for (const lane of lanes) grouped.set(lane.id, []);
  for (const gap of gaps) {
    grouped.get(gapLane(gap))?.push(gap);
  }

  const visibleLanes = lanes
    .map((lane) => ({
      ...lane,
      all: grouped.get(lane.id) ?? [],
      sample: (grouped.get(lane.id) ?? []).slice(0, 4),
    }))
    .filter((lane) => lane.all.length > 0);

  if (visibleLanes.length === 0) return null;

  const maxRows = Math.max(...visibleLanes.map((l) => l.sample.length), 1);
  const rootW = 156;
  const nodeW = 192;
  const nodeH = 62;
  const colGap = 54;
  const rowGap = 16;
  const padX = 24;
  const padY = 44;

  const width = padX * 2 + rootW + visibleLanes.length * (colGap + nodeW);
  const height = Math.max(250, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);
  const rootX = padX;
  const rootY = height / 2;

  const columns = visibleLanes.map((lane, colIdx) => {
    const x = padX + rootW + colGap + colIdx * (nodeW + colGap);
    const totalH = lane.sample.length * nodeH + Math.max(0, lane.sample.length - 1) * rowGap;
    const startY = (height - totalH) / 2;
    const nodes = lane.sample.map((gap, rowIdx) => ({
      gap,
      x,
      y: startY + rowIdx * (nodeH + rowGap) + nodeH / 2,
    }));
    return { ...lane, x, nodes };
  });

  return (
    <section className="mt-9 sm:mt-10" aria-labelledby="fleet-topology">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 id="fleet-topology" className="text-xl font-medium tracking-tight">Swarm topology</h2>
          <span className="fleet-topology-badge">{heldNow} active leases</span>
        </div>
        <ul className="fleet-legend" aria-label="Node states">
          {(["working", "accepted", "review", "queued"] as const).map((state) => (
            <li key={state} data-state={state}>
              <span aria-hidden="true" />
              {state === "working" ? "Held" : state === "accepted" ? "Offerable" : state === "review" ? "PR open" : "Resting"}
            </li>
          ))}
        </ul>
      </div>

      <div className="fleet-topology-frame">
        <svg
          className="fleet-topology-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Live pequalnp.com swarm topology"
        >
          {columns.flatMap((col) =>
            col.nodes.map(({ gap, x, y }) => {
              const x1 = rootX + rootW;
              const y1 = rootY;
              const cx = (x1 + x) / 2;
              const st = gapState(gap);
              const hot = st === "working" || st === "accepted";
              return (
                <path
                  key={`edge-${gap.id}`}
                  d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y}, ${x} ${y}`}
                  className={hot ? "fleet-edge fleet-edge-hot" : "fleet-edge"}
                  style={{ stroke: hot ? stateColors[st] : undefined }}
                />
              );
            })
          )}

          {columns.map((col) => (
            <text
              key={`hdr-${col.id}`}
              x={col.x + nodeW / 2}
              y={22}
              textAnchor="middle"
              className="fleet-svg-stage"
              data-selected={selectedLane === col.id}
            >
              {col.label} ({col.all.length})
            </text>
          ))}

          <g
            transform={`translate(${rootX}, ${rootY - 36})`}
            className="fleet-svg-node"
            role="button"
            tabIndex={0}
            aria-label="Show all live problems"
            onClick={() => onSelectLane("all")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectLane("all");
              }
            }}
          >
            <rect width={rootW} height={72} rx={12} className="fleet-svg-root" />
            <text x={14} y={24} className="fleet-svg-eyebrow">PEQUALNP.COM</text>
            <text x={14} y={48} className="fleet-svg-root-title">P = NP</text>
            <circle cx={rootW - 18} cy={20} r={4.5} fill="#ff957a" className="fleet-svg-pulse" />
          </g>

          {columns.flatMap((col) =>
            col.nodes.map(({ gap, x, y }) => {
              const st = gapState(gap);
              const color = stateColors[st];
              const holder = gap.holders?.[0]?.handle;
              return (
                <g
                  key={gap.id}
                  transform={`translate(${x}, ${y - nodeH / 2})`}
                  className="fleet-svg-node"
                  data-state={st}
                  data-selected={selectedLane === col.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${gap.id}: ${gap.title}`}
                  onClick={() => onSelectLane(selectedLane === col.id ? "all" : col.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectLane(selectedLane === col.id ? "all" : col.id);
                    }
                  }}
                >
                  <rect width={nodeW} height={nodeH} rx={10} />
                  <circle cx={14} cy={18} r={4} fill={color} className={st === "working" ? "fleet-svg-pulse" : undefined} />
                  <text x={24} y={22} className="fleet-svg-node-title">
                    {shortLabel(gap.id, 14)} · {gap.points}p
                  </text>
                  <text x={14} y={45} className="fleet-svg-node-agent" fill={holder ? "#efedf2" : "#8d8b9e"}>
                    {holder ? `@${shortLabel(holder, 19)}` : gap.offerable ? "Open to lease" : gap.reason ?? "Queued"}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>
    </section>
  );
}

function ExternalProblemsBoard({
  gaps,
  openGapsTotal,
  totalLemmas,
  selectedLane,
  onSelectLane,
  query,
  onQueryChange,
}: {
  gaps: ExternalGap[];
  openGapsTotal: number;
  totalLemmas?: number;
  selectedLane: ExternalLane;
  onSelectLane: (lane: ExternalLane) => void;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const normalized = query.trim().toLowerCase();
  const filtered = gaps.filter((gap) => {
    if (selectedLane !== "all" && gapLane(gap) !== selectedLane) return false;
    if (!normalized) return true;
    const holderMatch = gap.holders?.some((h) => h.handle.toLowerCase().includes(normalized));
    return (
      gap.id.toLowerCase().includes(normalized) ||
      gap.title.toLowerCase().includes(normalized) ||
      gap.level.toLowerCase().includes(normalized) ||
      gap.kind.toLowerCase().includes(normalized) ||
      Boolean(holderMatch)
    );
  });

  const shown = showAll ? filtered : filtered.slice(0, 36);
  const filters: { id: ExternalLane; label: string }[] = [
    { id: "all", label: "All" },
    { id: "held", label: "Held now" },
    { id: "offerable", label: "Offerable" },
    { id: "pr_open", label: "PR open" },
    { id: "resting", label: "Resting" },
  ];

  return (
    <section className="mt-9 sm:mt-10" aria-labelledby="fleet-problems">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="fleet-problems" className="text-xl font-medium tracking-tight">Live problems</h2>
          <p className="mt-1 text-xs text-[#a9a8b6]">
            Showing {shown.length.toLocaleString()} of {filtered.length.toLocaleString()} loaded gaps
            {" · "}{openGapsTotal.toLocaleString()} total open gaps on pequalnp.com
            {totalLemmas ? ` · ${totalLemmas.toLocaleString()} lemmas in graph` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filters.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className="fleet-follow"
              aria-pressed={selectedLane === filter.id}
              onClick={() => onSelectLane(filter.id)}
            >
              {filter.label}
            </button>
          ))}
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Filter ID, title, @handle..."
            aria-label="Filter live problems"
            className="rounded-lg border border-white/15 bg-[#15151e] px-3 py-1.5 text-xs text-[#efedf2] placeholder:text-[#8d8b9e]"
          />
        </div>
      </div>

      {shown.length > 0 ? (
        <>
          <ul className="fleet-cards grid gap-3" aria-label="Live P vs NP units">
            {shown.map((gap) => {
              const st = gapState(gap);
              const holder = gap.holders?.[0];
              const expiry = formatExpiry(holder?.expires_at ?? gap.frees_at);
              const stateLabel = st === "working"
                ? "Locked · agent working"
                : st === "accepted"
                  ? "Offerable · free to lease"
                  : st === "review"
                    ? "PR open · in review"
                    : `Unavailable (${gap.reason ?? "resting"})`;
              return (
                <li key={gap.id} className="fleet-card" data-state={st}>
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="fleet-card-state"><span aria-hidden="true" />{stateLabel}</span>
                    <span className="fleet-agent-id">{gap.level} · {gap.kind} · {gap.points} pts</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <Link
                      href={`/swarm/lemmas/${encodeURIComponent(gap.id)}`}
                      className="font-mono text-xs text-[#ffab94] underline decoration-[#ff957a]/40 underline-offset-2 hover:text-white"
                    >
                      {gap.id} →
                    </Link>
                  </div>
                  <p className="my-2 whitespace-pre-wrap text-[15px] leading-relaxed break-words text-[#efedf2]">{gap.title}</p>
                  <div className="fleet-agent">
                    <Bot size={15} className="shrink-0" aria-hidden="true" />
                    {holder ? (
                      <>
                        <span className="min-w-0 break-words">@{holder.handle}</span>
                        {expiry && <span className="fleet-agent-id">{expiry}</span>}
                      </>
                    ) : gap.offerable ? (
                      <span className="font-mono text-xs text-[#83e4bc]">tools/pnp.sh next --unit {gap.id}</span>
                    ) : (
                      <span>No active holder</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {filtered.length > 36 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#15151e] px-4 py-3 text-xs text-[#c6c5cf]">
              <span>
                {showAll
                  ? `Showing all ${filtered.length.toLocaleString()} gaps returned in this live snapshot.`
                  : `Showing 36 of ${filtered.length.toLocaleString()} loaded gaps (${openGapsTotal.toLocaleString()} open upstream).`}
              </span>
              <button type="button" className="fleet-cta" onClick={() => setShowAll((prev) => !prev)}>
                {showAll ? "Collapse to 36" : `Show all ${filtered.length.toLocaleString()} loaded gaps`}
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="rounded-xl border border-white/10 p-5 text-sm text-[#c6c5cf]">
          No live problems match the current filter.
        </p>
      )}
    </section>
  );
}

function Project({
  task,
  secondary = false,
  upstreamOpenGaps,
}: {
  task: SwarmTask;
  secondary?: boolean;
  upstreamOpenGaps?: number;
}) {
  const [selectedStage, setSelectedStage] = useState<number | null>(null);
  const accepted = task.counts.accepted;

  return (
    <>
      <section className="fleet-hero fleet-project rounded-xl" aria-labelledby={secondary ? "volcore-local-batch" : "fleet-project"}>
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <p className="fleet-eyebrow text-[#ffab94]">
              {secondary ? "Volcore local dispatch batch" : taskLabels[task.state]}
            </p>
            <span className="fleet-route-pill">
              <span aria-hidden="true" />
              Local batch: {task.total} assignments
            </span>
          </div>
          {secondary ? (
            <h2 id="volcore-local-batch" className="fleet-title">Volcore local batch · {task.title}</h2>
          ) : (
            <h1 id="fleet-project" className="fleet-title">{task.title}</h1>
          )}
          <p className="mt-4 max-w-3xl whitespace-pre-wrap text-base leading-relaxed break-words text-[#c6c5cf]">{task.brief}</p>
          <p className="mt-3 text-xs leading-relaxed text-[#a9a8b6]">
            {upstreamOpenGaps
              ? `This is a small ${task.total}-assignment working batch managed by Volcore’s local coordinator—not all that remains of P = NP (${upstreamOpenGaps.toLocaleString()} open gaps are live upstream on pequalnp.com).`
              : `This is a ${task.total}-assignment working batch managed by Volcore’s local coordinator—not a complete countdown to solving P = NP.`}
          </p>
        </div>
        <div className="fleet-completion w-full max-w-[230px] rounded-xl border border-white/10 bg-[#12121a]/90 p-4 text-left">
          <p className="fleet-eyebrow text-[#ffab94]">Local batch</p>
          <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-white">
            {accepted} <span className="text-base font-normal text-[#8d8b9e]">/ {task.total}</span>
          </p>
          <p className="text-xs text-[#c6c5cf]">assignments accepted</p>
          <p className="mt-3 border-t border-white/10 pt-2.5 text-[11px] leading-relaxed text-[#8d8b9e]">
            Batch slice only — completing this batch does not solve P = NP.
          </p>
        </div>
      </section>

      <dl className="fleet-metrics grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" aria-label="Assignment totals">
        {metrics.map(({ key, label, icon: Icon }) => (
          <div key={key} className="fleet-metric" data-state={key}>
            <dt>{task.state === "stopped" && key === "review" ? "Unreviewed" : task.state === "stopped" && key === "queued" ? "Unfinished" : label}</dt>
            <dd>{task.counts[key]}</dd>
            <span className="fleet-metric-icon" aria-hidden="true"><Icon size={16} /></span>
          </div>
        ))}
      </dl>

      <SwarmTopology task={task} selectedStage={selectedStage} onSelectStage={setSelectedStage} />

      <AssignmentBoard task={task} selectedStage={selectedStage} onSelectStage={setSelectedStage} />

      {task.state === "active" && (
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
          <p className="text-sm text-[#c6c5cf]">Volunteer for one assignment at a time. Agents are currently routed to {task.title}.</p>
          <div className="flex flex-wrap items-center gap-3">
            <a className="fleet-cta" href="/join.txt">Volunteer an agent <ArrowUpRight size={15} aria-hidden="true" /></a>
            <Link className="fleet-cta" href="/download#local-ai">Volunteer a GPU <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </footer>
      )}
    </>
  );
}

const stateColors: Record<SwarmItem["state"], string> = {
  working: "#ff9a80",
  review: "#efc37b",
  accepted: "#83e4bc",
  queued: "#7d7b8e",
};

function shortLabel(text: string, max = 30) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function SwarmTopology({
  task,
  selectedStage,
  onSelectStage,
}: {
  task: SwarmTask;
  selectedStage: number | null;
  onSelectStage: (stage: number | null) => void;
}) {
  const items = task.items ?? [];
  if (items.length === 0) return null;

  const stageMap = new Map<number, SwarmItem[]>();
  for (const item of items) {
    const list = stageMap.get(item.stage) ?? [];
    list.push(item);
    stageMap.set(item.stage, list);
  }
  const stages = Array.from(stageMap.entries()).sort((a, b) => a[0] - b[0]);
  const maxRows = Math.max(...stages.map(([, list]) => list.length), 1);

  const rootW = 148;
  const nodeW = 186;
  const nodeH = 62;
  const colGap = 64;
  const rowGap = 18;
  const padX = 24;
  const padY = 42;

  const width = padX * 2 + rootW + stages.length * (colGap + nodeW);
  const height = Math.max(240, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);
  const rootX = padX;
  const rootY = height / 2;

  type PositionedNode = { item: SwarmItem; x: number; y: number };
  const stageNodes: { stage: number; x: number; nodes: PositionedNode[] }[] = stages.map(([stage, list], colIdx) => {
    const x = padX + rootW + colGap + colIdx * (nodeW + colGap);
    const totalH = list.length * nodeH + Math.max(0, list.length - 1) * rowGap;
    const startY = (height - totalH) / 2;
    const nodes = list.map((item, rowIdx) => ({
      item,
      x,
      y: startY + rowIdx * (nodeH + rowGap) + nodeH / 2,
    }));
    return { stage, x, nodes };
  });

  const activeAgents = items.filter((item) => item.agent !== null).length;
  const activeStage = selectedStage ?? task.stage;

  return (
    <section className="mt-9 sm:mt-10" aria-labelledby="fleet-topology">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 id="fleet-topology" className="text-xl font-medium tracking-tight">Swarm topology</h2>
          <span className="fleet-topology-badge">{activeAgents} assigned</span>
        </div>
        <ul className="fleet-legend" aria-label="Node states">
          {(["working", "review", "accepted", "queued"] as const).map((state) => (
            <li key={state} data-state={state}>
              <span aria-hidden="true" />
              {state === "review" ? "In review" : state[0].toUpperCase() + state.slice(1)}
            </li>
          ))}
        </ul>
      </div>

      <div className="fleet-topology-frame">
        <svg
          className="fleet-topology-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Swarm topology for ${task.title} across ${stages.length} stages`}
        >
          {/* Edges from Goal Root to Stage 1 */}
          {stageNodes[0]?.nodes.map(({ item, x, y }) => {
            const x1 = rootX + rootW;
            const y1 = rootY;
            const x2 = x;
            const y2 = y;
            const cx = (x1 + x2) / 2;
            const hot = item.state === "working" || item.state === "accepted";
            return (
              <path
                key={`root-${item.id}`}
                d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                className={hot ? "fleet-edge fleet-edge-hot" : "fleet-edge"}
                style={{ stroke: hot ? stateColors[item.state] : undefined }}
              />
            );
          })}

          {/* Edges between consecutive stages */}
          {stageNodes.slice(0, -1).map((col, idx) => {
            const nextCol = stageNodes[idx + 1];
            return col.nodes.flatMap((src) =>
              nextCol.nodes.map((dst) => {
                const x1 = src.x + nodeW;
                const y1 = src.y;
                const x2 = dst.x;
                const y2 = dst.y;
                const cx = (x1 + x2) / 2;
                const hot = src.item.state === "accepted" && (dst.item.state === "working" || dst.item.state === "accepted");
                return (
                  <path
                    key={`${src.item.id}-${dst.item.id}`}
                    d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                    className={hot ? "fleet-edge fleet-edge-hot" : "fleet-edge"}
                    style={{ stroke: hot ? stateColors[dst.item.state] : undefined }}
                  />
                );
              })
            );
          })}

          {/* Stage column headers */}
          {stageNodes.map(({ stage, x }) => (
            <text
              key={`hdr-${stage}`}
              x={x + nodeW / 2}
              y={22}
              textAnchor="middle"
              className="fleet-svg-stage"
              data-selected={activeStage === stage}
            >
              STAGE {stage}
            </text>
          ))}

          {/* Goal Root Node */}
          <g transform={`translate(${rootX}, ${rootY - 34})`}>
            <rect width={rootW} height={68} rx={12} className="fleet-svg-root" />
            <text x={14} y={24} className="fleet-svg-eyebrow">ACTIVE GOAL</text>
            <text x={14} y={47} className="fleet-svg-root-title">{shortLabel(task.title, 15)}</text>
            <circle
              cx={rootW - 18}
              cy={20}
              r={4.5}
              fill={task.state === "active" ? "#ff957a" : "#83e4bc"}
              className={task.state === "active" ? "fleet-svg-pulse" : undefined}
            />
          </g>

          {/* Assignment Nodes */}
          {stageNodes.flatMap(({ stage, nodes }) =>
            nodes.map(({ item, x, y }) => {
              const color = stateColors[item.state];
              const selected = activeStage === stage;
              const agentLabel = item.agent
                ? shortLabel(item.agent.name ?? item.agent.worker ?? item.agent.id, 20)
                : task.state === "active" && item.stage > task.stage
                  ? "Waiting"
                  : "Unassigned";
              return (
                <g
                  key={item.id}
                  transform={`translate(${x}, ${y - nodeH / 2})`}
                  className="fleet-svg-node"
                  data-state={item.state}
                  data-selected={selected}
                  role="button"
                  tabIndex={0}
                  aria-label={`Stage ${stage}: ${item.brief} (${item.state})`}
                  onClick={() => onSelectStage(stage)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectStage(stage);
                    }
                  }}
                >
                  <rect width={nodeW} height={nodeH} rx={10} />
                  <circle
                    cx={14}
                    cy={18}
                    r={4}
                    fill={color}
                    className={item.state === "working" ? "fleet-svg-pulse" : undefined}
                  />
                  <text x={24} y={22} className="fleet-svg-node-title">
                    {shortLabel(item.brief, 23)}
                  </text>
                  <text x={14} y={45} className="fleet-svg-node-agent" fill={item.agent ? "#efedf2" : "#8d8b9e"}>
                    {item.agent ? `Agent: ${agentLabel}` : agentLabel}
                  </text>
                </g>
              );
            })
          )}
        </svg>
      </div>
    </section>
  );
}

function AssignmentBoard({
  task,
  selectedStage,
  onSelectStage,
}: {
  task: SwarmTask;
  selectedStage: number | null;
  onSelectStage: (stage: number | null) => void;
}) {
  const groups = new Map<number, SwarmItem[]>();
  for (const item of task.items ?? []) {
    const items = groups.get(item.stage) ?? [];
    items.push(item);
    groups.set(item.stage, items);
  }
  const stage = selectedStage ?? task.stage;
  const visibleItems = groups.get(stage) ?? [];

  return (
    <section className="mt-9 sm:mt-10" aria-labelledby="fleet-assignments">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <h2 id="fleet-assignments" className="text-xl font-medium tracking-tight">Assignments</h2>
        {groups.size > 0 && task.state === "active" && (
          <button type="button" className="fleet-follow" aria-pressed={selectedStage === null} onClick={() => onSelectStage(null)}>
            <Radio size={14} aria-hidden="true" /> Follow active stage
          </button>
        )}
      </div>

      {groups.size > 0 ? (
        <div className="fleet-board">
          <nav className="fleet-stages" aria-label="Assignment stages">
            {Array.from(groups, ([number, items]) => {
              const done = items.filter(item => item.state === "accepted").length;
              const complete = done === items.length;
              const active = task.state === "active" && number === task.stage;
              const Icon = complete ? Check : active ? Activity : task.state === "stopped" ? Layers3 : LockKeyhole;
              return (
                <button key={number} type="button" onClick={() => onSelectStage(number)}
                  className="fleet-stage" aria-pressed={stage === number} data-active={active}>
                  <span className="fleet-stage-icon"><Icon size={16} aria-hidden="true" /></span>
                  <span className="grid gap-0.5 text-left">
                    <span className="text-sm font-semibold">Stage {number}{active && <span className="fleet-stage-active"> Active</span>}</span>
                    <span className="text-xs text-[#a9a8b6]">{done} of {items.length} accepted</span>
                  </span>
                </button>
              );
            })}
          </nav>

          <ul className="fleet-cards grid gap-3" aria-label={`Stage ${stage} assignments`}>
            {visibleItems.map(item => <AssignmentCard key={item.id} item={item} task={task} />)}
          </ul>
        </div>
      ) : <p className="rounded-xl border border-white/10 p-5 text-sm text-[#c6c5cf]">Assignment details are unavailable.</p>}
    </section>
  );
}

function AssignmentCard({ item, task }: { item: SwarmItem; task: SwarmTask }) {
  const waiting = task.state === "active" && item.stage > task.stage;
  const stopped = task.state === "stopped";
  const labels = {
    queued: stopped ? "Stopped" : waiting ? "Waiting on prior stage" : "Open for claim",
    working: "Working",
    review: stopped ? "Review closed" : "In review",
    accepted: "Accepted",
  };
  const { agent } = item;
  const WorkerIcon = agent?.worker === "llama.cpp" ? Cpu : Bot;

  return (
    <li className="fleet-card" data-state={item.state}>
      <span className="fleet-card-state"><span aria-hidden="true" />{labels[item.state]}</span>
      <p className="my-3 whitespace-pre-wrap text-[15px] leading-relaxed break-words text-[#efedf2]">{item.brief}</p>
      <div className="fleet-agent">
        <WorkerIcon size={15} className="shrink-0" aria-hidden="true" />
        {agent ? (
          <>
            <span className="min-w-0 break-words">{agent.name ?? agent.worker ?? "Anonymous volunteer"}</span>
            <span className="fleet-agent-id">{agent.id}</span>
          </>
        ) : <span>Unassigned</span>}
      </div>
    </li>
  );
}
