"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { OwnerView, SwarmCounts } from "@/lib/swarm-types";
import { SWARM_GOALS } from "../../../../server/lib/swarm-goals.js";
import { manageTask } from "./actions";

type Count = keyof SwarmCounts;

const control = "mt-1 block w-full rounded-lg border border-white/15 bg-[#171820] p-3 text-white";
const button = "rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50";
const primary = "rounded-lg bg-white px-4 py-2 text-sm font-medium text-[#171820] hover:bg-white/90 disabled:opacity-50";
const chip: Record<Count, string> = {
  queued: "border-white/15 text-[#c9c9d3]",
  working: "border-[#f3bb63]/40 text-[#f3bb63]",
  review: "border-[#f0704e]/50 text-[#ffb19c]",
  accepted: "border-[#54d99a]/40 text-[#9ff0c6]",
};
const label: Record<Count, string> = { queued: "queued", working: "working", review: "in review", accepted: "accepted" };

export function OwnerConsole({ view }: { view: OwnerView }) {
  const { task, items } = view;
  const router = useRouter();
  const [result, action, pending] = useActionState(manageTask, null);
  const [titleDraft, setTitleDraft] = useState("");
  const [briefDraft, setBriefDraft] = useState("");
  const [assignmentsDraft, setAssignmentsDraft] = useState("");
  const active = task?.state === "active";

  function applyGoalPreset(goalId: string) {
    const goal = SWARM_GOALS.find((entry) => entry.id === goalId);
    if (!goal) return;
    setTitleDraft(goal.title);
    setBriefDraft(goal.brief);
    setAssignmentsDraft(goal.stages.map((stage) => stage.join("\n")).join("\n\n"));
  }
  const counts: Record<Count, number> = { queued: 0, working: 0, review: 0, accepted: 0 };
  for (const item of items) counts[item.state] += 1;

  // Pick up new submissions while the task is open. Pause while feedback is being typed.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (!(document.activeElement instanceof HTMLTextAreaElement)) router.refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [active, router]);

  return <main className="mx-auto max-w-3xl px-6 py-10 text-[#e7e7ed]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
      <h1 className="text-2xl font-semibold tracking-tight">Task management</h1>
      <a className="text-sm underline underline-offset-4" href="/swarm">Public fleet ↗</a>
    </header>

    {result && <p role="status" aria-live="polite"
      className={`my-4 rounded-lg border px-4 py-3 text-sm ${result.ok ? "border-[#54d99a]/30 text-[#9ff0c6]" : "border-[#f0704e]/40 text-[#ffb19c]"}`}>
      {result.message}
    </p>}

    {task?.state !== "active" && !view.nextTaskId && <form action={action} className="mt-6 grid gap-4 rounded-xl border border-white/10 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Publish a task</h2>
        {SWARM_GOALS.some((goal) => goal.mode === "internal" && goal.stages.length > 0) && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#aaaab4]">Goal presets:</span>
            {SWARM_GOALS.filter((goal) => goal.mode === "internal" && goal.stages.length > 0).map((goal) => (
              <button key={goal.id} type="button" className={button} onClick={() => applyGoalPreset(goal.id)}>
                {goal.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <label>Title<input className={control} name="title" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} required maxLength={150} /></label>
      <label>Public goal and expected deliverable<textarea className={control} rows={3} name="brief" value={briefDraft} onChange={(e) => setBriefDraft(e.target.value)} required maxLength={5000} /></label>
      <label>Public assignments <span className="text-sm text-[#aaaab4]">(optional)</span>
        <textarea className={control} rows={5} name="assignments" value={assignmentsDraft} onChange={(e) => setAssignmentsDraft(e.target.value)} aria-describedby="stages-help" />
      </label>
      <p id="stages-help" className="text-sm leading-6 text-[#aaaab4]">
        One assignment per line, up to 32. A blank line starts a new stage. With this field empty, three volunteers investigate prior work, a candidate solution, and counterexamples, then a fourth synthesizes their accepted findings.
      </p>
      <details><summary className="cursor-pointer text-sm">Attach a public GitHub repository</summary>
        <label className="mt-3 block">Repository URL<input type="url" className={control} name="repo" placeholder="https://github.com/owner/repository" /></label>
        <label className="mt-3 block">Commit SHA<input className={control} name="revision" pattern="[a-fA-F0-9]{40}" maxLength={40} /></label>
      </details>
      <p className="text-sm leading-6 text-[#aaaab4]">
        Start an assignment with <code className="rounded bg-white/10 px-1">[local] </code> to let a local model take it. Local models receive text only, with no browsing, repository, or shell access.
      </p>
      <div><button className={primary} name="intent" value="create" disabled={pending}>Publish task</button></div>
    </form>}

    {task && <section className="mt-8" aria-labelledby="current-task">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-widest text-[#aaaab4]">{active ? "Active task" : `${task.state} task`}</p>
          <h2 id="current-task" className="mt-1 break-words text-2xl font-semibold">{task.title}</h2>
        </div>
        <button className={button} type="button" onClick={() => router.refresh()}>Refresh</button>
      </div>
      <p className="my-3 whitespace-pre-wrap break-words text-[#bbbcc7]">{task.brief}</p>
      <ul className="mb-6 flex flex-wrap gap-2 text-sm" aria-label="Assignment counts">
        {(Object.keys(counts) as Count[]).map(key => <li key={key} className={`rounded-full border px-3 py-1 ${chip[key]}`}>
          {counts[key]} {label[key]}
        </li>)}
      </ul>
      {active && <p className="mb-4 text-xs text-[#858691]">Refreshes every 30 seconds. Paused while you write feedback.</p>}

      <ol className="grid gap-4">{items.map(item => <li key={item.id} className="min-w-0 rounded-xl border border-white/10 p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-[#aaaab4]">Stage {item.stage}</span>
          <span className={`rounded-full border px-2 py-0.5 ${chip[item.state]}`}>{label[item.state]}</span>
          {item.localOk && item.state === "queued" && <span className="rounded-full border border-white/15 px-2 py-0.5 text-[#c9c9d3]">Local models allowed</span>}
        </div>
        <h3 className="mt-3 whitespace-pre-wrap break-words font-medium">{item.brief}</h3>
        {item.feedback && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-white/5 p-3 text-sm">
          <span className="text-[#aaaab4]">Last feedback · </span>{item.feedback}
        </p>}
        {item.state === "queued" && active && <form action={action} className="mt-3">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="allowed" value={item.localOk ? "no" : "yes"} />
          <button className={button} name="intent" value="local" disabled={pending}>{item.localOk ? "Turn off local models" : "Allow local models"}</button>
        </form>}
        {item.report && <div className="my-4 grid gap-3 text-sm">
          <h4 className="font-semibold">Result</h4>
          <p className="whitespace-pre-wrap break-words">{item.report}</p>
          <h4 className="font-semibold">Evidence</h4>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-3">{item.evidence}</pre>
        </div>}
        {item.state === "review" && active && <form action={action} className="mt-4 grid gap-3">
          <input type="hidden" name="attemptId" value={item.attemptId ?? ""} />
          <label className="text-sm">Feedback <span className="text-[#aaaab4]">(required to return work)</span>
            <textarea name="note" className={control} rows={3} maxLength={1200} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button className={primary} name="intent" value="accept" disabled={pending}>Accept result</button>
            <button className={button} name="intent" value="return" disabled={pending}>Return for revision</button>
          </div>
        </form>}
      </li>)}</ol>

      {active && <form action={action} className="mt-8 border-t border-white/10 pt-6"
        onSubmit={event => { if (!window.confirm("Stop this task and end all active assignments?")) event.preventDefault(); }}>
        <input type="hidden" name="taskId" value={task.id} />
        <button className={button} name="intent" value="stop" disabled={pending}>Stop task</button>
        <p className="mt-2 text-xs text-[#858691]">Stopping ends every active assignment. Accepted results stay in this task&apos;s record.</p>
      </form>}
    </section>}

    {(view.previousTaskId || view.nextTaskId) && <nav aria-label="Task history" className="mt-8 flex gap-6 border-t border-white/10 pt-4 text-sm">
      {view.previousTaskId && <a className="underline underline-offset-4" href={`?task=${view.previousTaskId}`}>← Previous task</a>}
      {view.nextTaskId && <a className="underline underline-offset-4" href={`?task=${view.nextTaskId}`}>Next task →</a>}
    </nav>}
  </main>;
}
