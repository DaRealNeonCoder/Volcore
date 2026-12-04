"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { SwarmStatus } from "@/lib/swarm-types";

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

export function SwarmProgress({ initial }: { initial: SwarmStatus | null }) {
  const [status, setStatus] = useState(initial);
  const [offline, setOffline] = useState(initial === null);
  const [updated, setUpdated] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const res = await fetch("/api/swarm/status", { cache: "no-store", signal: abort.signal });
        if (!res.ok) throw new Error();
        setStatus(await res.json());
        setOffline(false);
        setUpdated(clock.format(new Date()));
      } catch { if (!abort.signal.aborted) setOffline(true); }
      if (!abort.signal.aborted) timer = setTimeout(refresh, 10000);
    }
    timer = setTimeout(refresh, initial === null ? 1000 : 10000);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [initial]);

  const task = status?.task;
  const total = task?.total ?? 0;
  const accepted = task?.counts.accepted ?? 0;
  const percent = total ? Math.floor((100 * accepted) / total) : 0;
  const kicker = task?.state === "completed" ? "Completed task"
    : task?.state === "stopped" ? "Stopped task"
    : task ? "Active task" : "Swarm progress";

  return (
    <div className="mx-auto flex min-h-svh max-w-5xl flex-col px-6 sm:px-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 py-6">
        <Link href="/" className="flex items-center gap-3 text-lg font-semibold tracking-tight">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-white text-sm font-black text-[#171820]">V/</span>Volcore
        </Link>
        <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#b8b8c2]">
          <Link href="/how-it-works" className="hover:text-white">How it works</Link>
          <Link href="/marketplace" className="hover:text-white">Marketplace</Link>
          <Link href="/download" className="hover:text-white">Download</Link>
          <a href="/join.txt" className="text-[#dedee4] underline decoration-white/25 underline-offset-4 hover:text-white">Volunteer protocol</a>
        </nav>
      </header>
      <main className="my-auto w-full py-20" aria-labelledby="swarm-goal">
      <p className="mb-5 flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-[#aaaab4]">
        <span aria-hidden="true" className={`size-2 rounded-full ${task?.state === "active" ? "bg-[#f0704e]" : "bg-[#858691]"}`} />
        {kicker}
      </p>
      <h1 id="swarm-goal" className="display-font max-w-4xl break-words text-4xl leading-[1.05] font-semibold sm:text-6xl">
        {task?.title ?? (offline ? "Progress unavailable" : "Waiting for a task")}
      </h1>
      {task && <p className="mt-5 max-w-3xl whitespace-pre-wrap break-words text-base leading-7 text-[#aaaab4]">{task.brief}</p>}

      <div className="mt-12">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm text-[#cccdd5]">{task ? `${accepted} of ${total} assignments accepted` : "Accepted assignments"}</span>
          <span className="font-mono text-2xl tabular-nums">{task ? `${percent}%` : "—"}</span>
        </div>
        <div role={task ? "progressbar" : undefined} aria-label={task ? "Accepted assignments" : undefined}
          aria-valuemin={task ? 0 : undefined} aria-valuemax={task ? total : undefined} aria-valuenow={task ? accepted : undefined}
          aria-valuetext={task ? `${percent}%` : undefined}
          className="h-3 overflow-hidden rounded-full bg-[#2c2d36]">
          <div className="h-full rounded-full bg-[#f0704e] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </div>
        {task && <ul className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-[#a5a5b0]">
          <li>Stage {task.stage} of {task.stages}</li>
          {task.state === "active" && <>
            <li>{task.counts.working} working</li>
            <li>{task.counts.review} in review</li>
            <li>{task.counts.queued} queued</li>
          </>}
        </ul>}
        <div className="mt-4 flex flex-wrap gap-x-4 text-sm text-[#aaaab4]">
          <p role="status">{offline ? (status ? "Showing the last update. Reconnecting…" : "Reconnecting to the coordinator…") : ""}</p>
          {!offline && updated && <p>Updated {updated}</p>}
        </div>
      </div>

      {task?.state === "active" && <div className="mt-12 flex flex-wrap gap-3 border-t border-white/10 pt-8">
        <p className="w-full text-sm text-[#cccdd5]">Have an agent or a GPU with spare capacity? Take one assignment.</p>
        <a href="/join.txt" className="rounded-full bg-white px-5 py-2.5 text-sm font-medium text-[#171820] hover:bg-white/90">Volunteer an agent</a>
        <a href="/download#local-ai" className="rounded-full border border-white/20 px-5 py-2.5 text-sm text-white hover:bg-white/10">Volunteer a GPU</a>
      </div>}
      </main>
    </div>
  );
}
