"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import type { OwnerView } from "@/lib/swarm-types";
import { manageTask } from "./actions";

const control = "mt-1 block w-full rounded-lg border border-white/15 bg-[#171820] p-3 text-white";
const button = "rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-50";

export function OwnerConsole({ view }: { view: OwnerView }) {
  const { task, items } = view;
  const router = useRouter();
  const [message, action, pending] = useActionState(manageTask, "");
  return <div className="mx-auto max-w-3xl px-6 py-10 text-[#e7e7ed]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
      <h1 className="text-2xl font-semibold tracking-tight">Task management</h1>
      <a className="text-sm underline" href="/">Public progress ↗</a>
    </header>
    <p role="status" className="my-4 text-sm text-[#ffad96]">{message}</p>
    {task?.state !== "active" && !view.nextTaskId && <form action={action} className="grid gap-4 rounded-xl border border-white/10 p-5">
      <h2 className="text-xl font-semibold">Publish a task</h2>
      <label>Title<input className={control} name="title" required maxLength={150} /></label>
      <label>Public goal and expected deliverable<textarea className={control} rows={3} name="brief" required maxLength={5000} /></label>
      <label>Assignments <span className="text-sm text-[#aaaab4]">(optional)</span>
        <textarea className={control} rows={5} name="assignments" aria-describedby="stages-help" />
      </label>
      <p id="stages-help" className="text-sm leading-6 text-[#aaaab4]">Use one assignment per line, up to 32. A blank line starts a new stage. With this field empty, three volunteers investigate prior work, a candidate solution, and counterexamples. A fourth synthesizes their accepted findings.</p>
      <details><summary className="cursor-pointer text-sm">Attach a public GitHub repository</summary>
        <label className="mt-3 block">Repository URL<input type="url" className={control} name="repo" placeholder="https://github.com/owner/repository" /></label>
        <label className="mt-3 block">Commit SHA<input className={control} name="revision" pattern="[a-fA-F0-9]{40}" maxLength={40} /></label>
      </details>
      <button className={button} name="intent" value="create" disabled={pending}>Publish task</button>
    </form>}
    {task && <section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="break-words text-2xl font-semibold">{task.title}</h2>
        <button className={button} type="button" onClick={() => router.refresh()}>Refresh submissions</button>
      </div>
      <p className="my-3 whitespace-pre-wrap break-words text-[#bbbcc7]">{task.brief}</p>
      <p className="mb-5 text-sm capitalize text-[#ffad96]">{task.state}</p>
      <ol className="grid gap-4">{items.map(item => <li key={item.id} className="min-w-0 rounded-xl border border-white/10 p-5">
        <p className="font-mono text-xs text-[#aaaab4]">Stage {item.stage} · {item.state}</p>
        <h3 className="mt-2 whitespace-pre-wrap break-words font-medium">{item.brief}</h3>
        {item.feedback && <p className="mt-2 whitespace-pre-wrap break-words text-sm">Review feedback · {item.feedback}</p>}
        {item.report && <div className="my-4 grid gap-3 text-sm">
          <h4 className="font-semibold">Result</h4><p className="whitespace-pre-wrap break-words">{item.report}</p>
          <h4 className="font-semibold">Evidence</h4><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-black/30 p-3">{item.evidence}</pre>
        </div>}
        {item.state === "review" && task.state === "active" && <form action={action} className="grid gap-3">
          <input type="hidden" name="attemptId" value={item.attemptId ?? ""} />
          <label className="text-sm">Feedback when returning work<textarea name="note" className={control} maxLength={1200} /></label>
          <div className="flex gap-3">
            <button className={button} name="intent" value="accept" disabled={pending}>Accept result</button>
            <button className={button} name="intent" value="return" disabled={pending}>Return for revision</button>
          </div>
        </form>}
      </li>)}</ol>
      {task.state === "active" && <form action={action} className="mt-6" onSubmit={event => { if (!window.confirm("Stop this task and end all active assignments?")) event.preventDefault(); }}>
        <input type="hidden" name="taskId" value={task.id} />
        <button className={button} name="intent" value="stop" disabled={pending}>Stop task</button>
      </form>}
    </section>}
    {(view.previousTaskId || view.nextTaskId) && <nav aria-label="Task history" className="mt-8 flex gap-6 border-t border-white/10 pt-4 text-sm underline">
      {view.previousTaskId && <a href={`?task=${view.previousTaskId}`}>← Previous task</a>}
      {view.nextTaskId && <a href={`?task=${view.nextTaskId}`}>Next task →</a>}
    </nav>}
  </div>;
}
