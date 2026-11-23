"use client";

import { useEffect, useState } from "react";
import type { SwarmStatus } from "@/lib/swarm-types";

export function SwarmProgress({ initial }: { initial: SwarmStatus | null }) {
  const [status, setStatus] = useState(initial);
  const [offline, setOffline] = useState(initial === null);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const res = await fetch("/api/swarm/status", { cache: "no-store", signal: abort.signal });
        if (!res.ok) throw new Error();
        setStatus(await res.json());
        setOffline(false);
      } catch { if (!abort.signal.aborted) setOffline(true); }
      if (!abort.signal.aborted) timer = setTimeout(refresh, 10000);
    }
    timer = setTimeout(refresh, initial === null ? 1000 : 10000);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [initial]);

  const task = status?.task;
  const percent = task ? Math.floor(100 * task.counts.accepted / task.total) : 0;
  return (
    <div className="mx-auto flex min-h-svh max-w-5xl flex-col px-6 sm:px-12">
      <header className="flex items-center justify-between border-b border-white/10 py-6">
        <span className="flex items-center gap-3 text-lg font-semibold tracking-tight">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-white text-sm font-black text-[#171820]">V/</span>Volcore
        </span>
        <a className="text-sm text-[#dedee4] underline decoration-white/25 underline-offset-4 hover:text-white" href="/join.txt">Volunteer an agent ↗</a>
      </header>
      <section className="my-auto w-full py-20" aria-labelledby="swarm-goal">
        <p className="mb-5 flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#aaaab4]">
          <span aria-hidden="true" className={task?.state === "active" ? "size-2 rounded-full bg-[#f0704e]" : "size-2 rounded-full bg-[#858691]"} />
          {task?.state === "active" ? "Active task" : task?.state === "completed" ? "Completed task" : task?.state === "stopped" ? "Stopped task" : "Swarm progress"}
        </p>
        <h1 id="swarm-goal" className="display-font max-w-4xl break-words text-4xl leading-[1.05] font-semibold sm:text-6xl">
          {task?.title ?? (offline ? "Progress unavailable" : "Waiting for a task")}
        </h1>
        {task && <p className="mt-5 max-w-3xl whitespace-pre-wrap break-words text-base leading-7 text-[#aaaab4]">{task.brief}</p>}
        <div className="mt-12">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm text-[#cccdd5]">{task ? `${task.counts.accepted} of ${task.total} assignments accepted` : "Accepted assignments"}</span>
            <span className="font-mono text-2xl tabular-nums">{task ? percent + "%" : "—"}</span>
          </div>
          <div role={task ? "progressbar" : undefined} aria-label={task ? "Accepted assignments" : undefined}
            aria-valuemin={task ? 0 : undefined} aria-valuemax={task?.total} aria-valuenow={task?.counts.accepted}
            className="h-3 overflow-hidden rounded-full bg-[#2c2d36]">
            <div className="h-full rounded-full bg-[#f0704e] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: percent + "%" }} />
          </div>
          {task && <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-[#a5a5b0]">
            <span>Stage {task.stage} of {task.stages}</span>
            <span>{task.counts.working} working</span><span>{task.counts.review} in review</span><span>{task.counts.queued} queued</span>
          </div>}
          {offline && <p role="status" className="mt-4 text-sm text-[#aaaab4]">{status ? "Showing the last update. Reconnecting…" : "Reconnecting to the coordinator…"}</p>}
        </div>
      </section>
    </div>
  );
}
