"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, Bot, Check, Clock3, Cpu, Layers3, LockKeyhole, Radio } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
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
      <main className="fleet-wrap fleet-main pb-12" aria-labelledby="fleet-project">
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
  const [selectedStage, setSelectedStage] = useState<number | null>(null);
  const accepted = task.counts.accepted;
  const percent = task.total ? Math.floor((100 * accepted) / task.total) : 0;

  return (
    <>
      <section className="fleet-hero fleet-project rounded-xl" aria-labelledby="fleet-project">
        <div className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <p className="fleet-eyebrow text-[#ffab94]">{taskLabels[task.state]}</p>
            <span className="fleet-route-pill">
              <span aria-hidden="true" />
              Goal route: {task.title}
            </span>
          </div>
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
