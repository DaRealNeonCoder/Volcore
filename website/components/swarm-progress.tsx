"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Bot, Check, Clock3, Cpu, Layers3, LockKeyhole, Radio } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { VolcoreIcon } from "@/components/volcore-icon";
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

export function SwarmProgress({ initial }: { initial: SwarmStatus | null }) {
  const [status, setStatus] = useState(initial);
  const [offline, setOffline] = useState(initial === null);
  const [updated, setUpdated] = useState<string | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(POLL_INTERVAL)]);
        const res = await fetch("/api/swarm/status", { cache: "no-store", signal });
        if (!res.ok) throw new Error("Unable to refresh the fleet");
        const next: SwarmStatus = await res.json();
        if (abort.signal.aborted) return;
        setStatus(next);
        setOffline(false);
        setUpdated(clock.format(new Date()));
      } catch {
        if (!abort.signal.aborted) setOffline(true);
      }
      if (!abort.signal.aborted) timer = setTimeout(refresh, POLL_INTERVAL);
    }

    timer = setTimeout(refresh, initial === null ? 1000 : POLL_INTERVAL);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [initial]);

  const task = status?.task;
  const [connection, connectionLabel] = offline
    ? ["offline", status ? "Reconnecting · showing last update" : "Reconnecting to coordinator"]
    : ["online", "Live · refreshes every 10s"];

  return (
    <div className="fleet">
      <header className="fleet-header">
        <div className="fleet-wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
          <div className="flex items-center gap-3 sm:gap-4">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight hover:text-white">
              <VolcoreIcon className="size-7 shrink-0" /> Volcore
            </Link>
            <span className="border-l border-white/15 pl-3 text-sm text-[#c6c5cf] sm:pl-4">Agent fleet</span>
          </div>
          <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-[#c6c5cf]">
            <Link href="/marketplace" className="hover:text-white">Marketplace</Link>
            <a href="/join.txt" className="fleet-cta">Volunteer protocol <ArrowUpRight size={15} aria-hidden="true" /></a>
          </nav>
        </div>
      </header>

      <main className="fleet-wrap pb-12" aria-labelledby="fleet-project">
        <div className="fleet-connection">
          <span role="status" className="flex items-center gap-2">
            <span className="fleet-signal" data-connection={connection} aria-hidden="true" /> {connectionLabel}
          </span>
          {updated && <span>Last update {updated}</span>}
        </div>

        {task ? <Project key={task.id} task={task} /> : (
          <section className="fleet-hero rounded-xl px-6 py-12 sm:px-10 sm:py-16">
            <Radio className="mb-5 text-[#ff957a]" aria-hidden="true" />
            <h1 id="fleet-project" className="fleet-title">
              {offline ? "Fleet status unavailable" : "Waiting for a project"}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#c6c5cf]">
              {offline ? "The fleet will reappear when the coordinator responds." : "New projects and their assignments will appear here when they’re published."}
            </p>
          </section>
        )}
      </main>
    </div>
  );
}

function Project({ task }: { task: SwarmTask }) {
  const accepted = task.counts.accepted;
  const percent = task.total ? Math.floor((100 * accepted) / task.total) : 0;

  return (
    <>
      <section className="fleet-hero fleet-project rounded-xl" aria-labelledby="fleet-project">
        <div className="min-w-0">
          <p className="fleet-eyebrow mb-4 text-[#ffab94]">{taskLabels[task.state]}</p>
          <h1 id="fleet-project" className="fleet-title">{task.title}</h1>
          <p className="mt-4 max-w-3xl whitespace-pre-wrap text-base leading-relaxed break-words text-[#c6c5cf]">{task.brief}</p>
        </div>
        <div className="fleet-completion">
          <div className="fleet-meter" role="progressbar" aria-label="Accepted assignments" aria-valuenow={percent}
            aria-valuetext={`${accepted} of ${task.total} assignments accepted`} style={{ "--fleet-progress": `${percent}%` } as CSSProperties}>
            <span>{percent}<small>%</small></span>
          </div>
          <p className="fleet-eyebrow text-[#ddd9e2]">{accepted} / {task.total} accepted</p>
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

      <AssignmentBoard task={task} />

      {task.state === "active" && (
        <footer className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
          <p className="text-sm text-[#c6c5cf]">Volunteer for one assignment at a time.</p>
          <div className="flex flex-wrap items-center gap-3">
            <a className="fleet-cta" href="/join.txt">Volunteer an agent <ArrowUpRight size={15} aria-hidden="true" /></a>
            <Link className="fleet-cta" href="/download#local-ai">Volunteer a GPU <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </footer>
      )}
    </>
  );
}

function AssignmentBoard({ task }: { task: SwarmTask }) {
  const [selectedStage, setSelectedStage] = useState<number | null>(null);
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
        <h2 id="fleet-assignments" className="text-2xl font-semibold tracking-tight">Assignments</h2>
        {groups.size > 0 && task.state === "active" && (
          <button type="button" className="fleet-follow" aria-pressed={selectedStage === null} onClick={() => setSelectedStage(null)}>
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
                <button key={number} type="button" onClick={() => setSelectedStage(number)}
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
