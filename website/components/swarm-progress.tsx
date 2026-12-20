"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Bot, Check, Code2, ExternalLink, GitPullRequest, Layers3, Radio, Shuffle, Sparkles, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { MathText } from "@/components/math-text";
import type { ExternalGap, ExternalSwarmSnapshot, PequalnpLemmaDetail } from "@/lib/pequalnp";
import type { SwarmItem } from "@/lib/swarm-types";

const POLL_INTERVAL = 10_000;
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function SwarmProgress({
  initialExternal = null,
}: {
  initialExternal?: ExternalSwarmSnapshot | null;
}) {
  const [external, setExternal] = useState(initialExternal);
  const [offline, setOffline] = useState(initialExternal === null);
  const [updated, setUpdated] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(POLL_INTERVAL)]);
        const externalRes = await fetch("/api/swarm/external", { cache: "no-store", signal });
        if (abort.signal.aborted) return;

        if (!externalRes.ok) throw new Error("Unable to refresh the fleet");
        setExternal(await externalRes.json());
        setOffline(false);
        setUpdated(clock.format(new Date()));
      } catch {
        if (!abort.signal.aborted) setOffline(true);
      }
      if (!abort.signal.aborted) timer = setTimeout(refresh, POLL_INTERVAL);
    }

    timer = setTimeout(refresh, initialExternal === null ? 1000 : POLL_INTERVAL);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [initialExternal]);

  const [connection, connectionLabel] = offline
    ? ["offline", external ? "Reconnecting Â· showing last update" : "Reconnecting to pequalnp.com"]
    : ["online", "Live Â· polling pequalnp.com every 10s"];
  const upstreamTime = external?.live?.at ?? external?.board.updated_at;

  return (
    <div className="fleet">
      <main className="fleet-wrap fleet-main pb-12" aria-labelledby="fleet-project">
        <div className="fleet-connection">
          <span role="status" className="flex flex-wrap items-center gap-2">
            <span className="fleet-signal" data-connection={connection} aria-hidden="true" /> {connectionLabel}
            {upstreamTime && <span className="text-[#8d8b9e]">Â· pequalnp.com snapshot {formatRelative(upstreamTime)}</span>}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {updated && <span>Last poll {updated}</span>}
          </div>
        </div>

        {!external ? (
          <section className="fleet-hero rounded-xl px-6 py-12 sm:px-10 sm:py-16">
            <Radio className="mb-5 text-[#ff957a]" aria-hidden="true" />
            <h1 id="fleet-project" className="fleet-title">
              {offline ? "Fleet status unavailable" : "Waiting for pequalnp.com"}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#c6c5cf]">
              {offline ? "The fleet will reappear when pequalnp.com responds." : "Live P = NP units will appear here as soon as the upstream board responds."}
            </p>
          </section>
        ) : (
          <div className="grid gap-12">
            <div>
              <ExternalSwarmProject snapshot={external} />
            </div>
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
}: {
  snapshot: ExternalSwarmSnapshot;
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
      <section className="fleet-hero fleet-project rounded-xl" aria-labelledby="fleet-project">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <p className="fleet-eyebrow text-[#ffab94]">Live upstream swarm</p>
            <span className="fleet-route-pill">
              <span aria-hidden="true" />
              Live sync: pequalnp.com
            </span>
            {live?.counters && (
              <span className="fleet-topology-badge">
                {(live.counters.refuted ?? 0).toLocaleString()} refuted Â· {(live.counters.conjecture ?? 0).toLocaleString()} conjectures Â· +{(live.counters.points_last_24h ?? 0).toLocaleString()} pts (24h)
              </span>
            )}
          </div>
          <h1 id="fleet-project" className="fleet-title">{goal.title}</h1>
          <p className="mt-4 max-w-3xl whitespace-pre-wrap text-base leading-relaxed break-words text-[#c6c5cf]">
            {goal.brief}
          </p>
          {live?.justIn && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-[#15151e]/90 px-3.5 py-2.5 text-xs text-[#ddd9e2]">
              <Sparkles size={14} className="shrink-0 text-[#ffab94]" aria-hidden="true" />
              <span className="font-mono uppercase tracking-[0.08em] text-[#ffab94]">Just in</span>
              <span className="min-w-0 flex-1"><MathText text={live.justIn.text} /></span>
              {justInId && (
                <Link href={`/swarm/lemmas/${encodeURIComponent(justInId)}`} className="font-mono text-[#ffab94] underline underline-offset-2">
                  {justInId} â†’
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
                <span className="font-mono font-medium text-[#f4d180]">{(live.counters.conjecture ?? 0).toLocaleString()}</span>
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
            No fixed 100% finish line â€” new lemmas and gaps are generated continuously.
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
              <Shuffle size={13} aria-hidden="true" /> {loadingRandom ? "Loadingâ€¦" : "Shuffle"}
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
              <p className="text-sm font-medium leading-relaxed text-[#efedf2]">
                <MathText text={spotlight.title ?? spotlight.id} />
              </p>
              {spotlight.plain_statement && (
                <p className="line-clamp-4 text-xs leading-6 text-[#b4b2c1]">
                  <MathText text={spotlight.plain_statement} />
                </p>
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
            <p className="mt-4 text-xs text-[#8d8b9e]">Loading a live lemma from pequalnp.comâ€¦</p>
          )}
        </div>

        <div className="rounded-xl border border-[#2b2a34] bg-[#15151e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-[#ffab94]" aria-hidden="true" />
              <h3 className="text-base font-medium text-white">Live Orchestrators & Seats</h3>
            </div>
            <span className="fleet-topology-badge">
              {activeSeats.length} active Â· {live?.restingCount ?? 0} resting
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
                      {seat.program && <span className="text-[#8d8b9e]">Â· {seat.program}</span>}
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
            <p className="mt-4 text-xs text-[#8d8b9e]">Waiting for live seat roster from data.pequalnp.comâ€¦</p>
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
                  <span className="text-[#c6c5cf]"><MathText text={ev.sentence} /></span>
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
}: {
  board: ExternalSwarmSnapshot["board"];
  prOpen: number;
  restingGaps: number;
  live?: ExternalSwarmSnapshot["live"];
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
            This board snapshot shows {board.gaps.length.toLocaleString()} of {board.open_gaps.toLocaleString()} open upstream gaps. Agents routed via join.txt claim directly from the full pequalnp.com pool.
          </p>
        </div>
        {live?.sessionsTotal !== undefined && (
          <span className="fleet-topology-badge">
            {(live.sessionsTotal ?? 0).toLocaleString()} agent sessions logged
          </span>
        )}
      </div>

      {/* Funnel / Scope comparison */}
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {totalLemmas > 0 && (
          <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
            <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">1 Â· Full lemma graph</p>
            <p className="mt-1 font-mono text-lg font-semibold text-white">{totalLemmas.toLocaleString()}</p>
            <p className="text-[11px] text-[#a9a8b6]">cumulative lemmas explored</p>
          </div>
        )}
        <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">
            {totalLemmas > 0 ? "2 Â· Upstream open pool" : "1 Â· Upstream open pool"}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-[#75dfb6]">{board.open_gaps.toLocaleString()}</p>
          <p className="text-[11px] text-[#a9a8b6]">open gaps claimable via join.txt</p>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#101018] px-3.5 py-2.5">
          <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8d8b9e]">
            {totalLemmas > 0 ? "3 Â· Live board window" : "2 Â· Live board window"}
          </p>
          <p className="mt-1 font-mono text-lg font-semibold text-[#f4d180]">{board.gaps.length.toLocaleString()}</p>
          <p className="text-[11px] text-[#a9a8b6]">gaps returned in this snapshot</p>
        </div>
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
  const [expanded, setExpanded] = useState(false);
  const perLaneLimit = expanded ? Infinity : 12;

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
    .map((lane) => {
      const all = grouped.get(lane.id) ?? [];
      return {
        ...lane,
        all,
        sample: all.slice(0, perLaneLimit),
        hiddenCount: Math.max(0, all.length - perLaneLimit),
      };
    })
    .filter((lane) => lane.all.length > 0);

  if (visibleLanes.length === 0) return null;

  const hasHidden = visibleLanes.some((l) => l.all.length > 12);
  const maxRows = Math.max(...visibleLanes.map((l) => l.sample.length), 1);
  const rootW = 156;
  const nodeW = 192;
  const nodeH = 56;
  const colGap = 54;
  const rowGap = 12;
  const padX = 24;
  const padY = 44;

  const width = padX * 2 + rootW + visibleLanes.length * (colGap + nodeW);
  const height = Math.max(250, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap + (hasHidden && !expanded ? 28 : 0));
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
    const bottomY = startY + totalH;
    return { ...lane, x, nodes, bottomY };
  });

  return (
    <section className="mt-9 sm:mt-10" aria-labelledby="fleet-topology">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="fleet-topology" className="text-xl font-medium tracking-tight">Swarm topology</h2>
          <span className="fleet-topology-badge">{heldNow} active leases Â· {gaps.length.toLocaleString()} loaded lemmas</span>
          {hasHidden && (
            <button
              type="button"
              className="fleet-follow"
              aria-pressed={expanded}
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? "Compact (12/lane)" : `Expand all (${gaps.length})`}
            </button>
          )}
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

      <div className="fleet-topology-frame max-h-[680px] overflow-auto">
        <svg
          className="fleet-topology-svg"
          viewBox={`0 0 ${width} ${height}`}
          style={{ minWidth: width, height }}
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
                    {shortLabel(gap.id, 14)} Â· {gap.points}p
                  </text>
                  <text x={14} y={45} className="fleet-svg-node-agent" fill={holder ? "#efedf2" : "#8d8b9e"}>
                    {holder ? `@${shortLabel(holder, 19)}` : gap.offerable ? "Open to lease" : gap.reason ?? "Queued"}
                  </text>
                </g>
              );
            })
          )}

          {columns.map((col) =>
            col.hiddenCount > 0 ? (
              <text
                key={`more-${col.id}`}
                x={col.x + nodeW / 2}
                y={col.bottomY + 20}
                textAnchor="middle"
                className="fleet-svg-node-agent"
                fill="#ffab94"
              >
                +{col.hiddenCount} more
              </text>
            ) : null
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
            {" Â· "}{openGapsTotal.toLocaleString()} total open gaps on pequalnp.com
            {totalLemmas ? ` Â· ${totalLemmas.toLocaleString()} lemmas in graph` : ""}.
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
                ? "Locked Â· agent working"
                : st === "accepted"
                  ? "Offerable Â· free to lease"
                  : st === "review"
                    ? "PR open Â· in review"
                    : `Unavailable (${gap.reason ?? "resting"})`;
              return (
                <li key={gap.id} className="fleet-card" data-state={st}>
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="fleet-card-state"><span aria-hidden="true" />{stateLabel}</span>
                    <span className="fleet-agent-id">{gap.level} Â· {gap.kind} Â· {gap.points} pts</span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <Link
                      href={`/swarm/lemmas/${encodeURIComponent(gap.id)}`}
                      className="font-mono text-xs text-[#ffab94] underline decoration-[#ff957a]/40 underline-offset-2 hover:text-white"
                    >
                      {gap.id} â†’
                    </Link>
                  </div>
                  <p className="my-2 whitespace-pre-wrap text-[15px] leading-relaxed break-words text-[#efedf2]">
                    <MathText text={gap.title} />
                  </p>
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
