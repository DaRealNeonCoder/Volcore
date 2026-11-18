"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Check, Clock, LoaderCircle, X } from "lucide-react";
import { ACTIVE_STATUSES, formatCredits, renterApi, type JobStatus, type LiveHost, type RenterJob } from "@/lib/renter-api";
import { RenterBilling } from "@/components/renter-billing";

// Mirrors the runtimes the coordination server accepts (server/lib/manifest.js).
const RUNTIMES = [
  { id: "python-3.12", label: "Python 3.12 (CPU)", gpu: false },
  { id: "node-22", label: "Node.js 22 (CPU)", gpu: false },
  { id: "pytorch-2.9-cuda12.8", label: "PyTorch 2.9 with CUDA 12.8 (GPU)", gpu: true },
] as const;
type RuntimeId = (typeof RUNTIMES)[number]["id"];

const DEFAULT_SCRIPTS: Record<RuntimeId, string> = {
  "python-3.12": 'import platform\nprint("Hello from Volcore on", platform.platform())\n',
  "node-22": 'console.log("Hello from Volcore on", process.platform);\n',
  "pytorch-2.9-cuda12.8": 'import torch\nprint("CUDA available:", torch.cuda.is_available())\n',
};

const STATUS_LABEL: Record<JobStatus, string> = {
  offered: "Waiting for a host to start it",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  declined: "Declined by the host",
  expired: "Host did not start it in time",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function StatusBadge({ status }: { status: JobStatus }) {
  const icon =
    status === "offered" ? <Clock size={14} aria-hidden />
      : status === "running" ? <LoaderCircle size={14} className="animate-spin" aria-hidden />
        : status === "completed" ? <Check size={14} aria-hidden />
          : status === "failed" ? <X size={14} aria-hidden />
            : <Ban size={14} aria-hidden />;
  const tone = status === "completed" ? "text-emerald-200 border-emerald-300/20 bg-emerald-300/5"
    : status === "running" || status === "offered" ? "text-[var(--volcano-bright)] border-[var(--volcano)]/30 bg-[var(--volcano)]/10"
      : "text-[#b8b8c2] border-white/10 bg-white/5";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${tone}`}>
      {icon}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function RenterCompute({ initialProviderId }: { initialProviderId?: string }) {
  const [jobs, setJobs] = useState<RenterJob[] | null>(null);
  const [hosts, setHosts] = useState<LiveHost[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [billingVersion, setBillingVersion] = useState(0);

  const [runtime, setRuntime] = useState<RuntimeId>("python-3.12");
  const [script, setScript] = useState(DEFAULT_SCRIPTS["python-3.12"]);
  const [hours, setHours] = useState("1");
  const [memoryMb, setMemoryMb] = useState("1024");
  const [cores, setCores] = useState("1");
  const [network, setNetwork] = useState<"none" | "egress">("none");
  // Preselected when the renter came from a marketplace card (?provider=...).
  const [providerId, setProviderId] = useState(initialProviderId ?? "");

  const refreshJobs = useCallback(async () => {
    try {
      setJobs(await renterApi<RenterJob[]>("/api/renter/jobs"));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load your jobs.");
    }
  }, []);

  useEffect(() => {
    void refreshJobs();
    renterApi<LiveHost[]>("/api/providers")
      .then((list) => setHosts(list))
      .catch(() => setHosts([]));
  }, [refreshJobs]);

  // Poll only while a job is still waiting or running.
  const anyActive = (jobs ?? []).some((job) => ACTIVE_STATUSES.has(job.status));
  useEffect(() => {
    if (!anyActive) return undefined;
    const timer = window.setInterval(() => {
      void refreshJobs();
      setBillingVersion((v) => v + 1);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [anyActive, refreshJobs]);

  function changeRuntime(next: RuntimeId) {
    // Swap the starter script only if the renter hasn't edited it.
    if (script === DEFAULT_SCRIPTS[runtime]) setScript(DEFAULT_SCRIPTS[next]);
    setRuntime(next);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    const hourCount = Number(hours);
    const memory = Number(memoryMb);
    const coreCount = Number(cores);
    if (!Number.isInteger(hourCount) || hourCount < 1 || hourCount > 24) return setSubmitError("Choose between 1 and 24 hours.");
    if (!Number.isInteger(memory) || memory < 512 || memory > 32768) return setSubmitError("Memory must be between 512 and 32768 MB.");
    if (!script.trim()) return setSubmitError("Add a script to run.");

    setSubmitting(true);
    try {
      await renterApi<RenterJob>("/api/renter/jobs", {
        method: "POST",
        body: JSON.stringify({
          runtime,
          script,
          network,
          limits: { cpusMilli: coreCount * 1000, memoryMb: memory, timeoutSecs: hourCount * 3600 },
          ...(providerId ? { providerId } : {}),
        }),
      });
      setBillingVersion((v) => v + 1);
      await refreshJobs();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "The job could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel(jobId: string) {
    setCancelling(jobId);
    try {
      await renterApi<RenterJob>(`/api/renter/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
      setBillingVersion((v) => v + 1);
      await refreshJobs();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "The job could not be cancelled.");
    } finally {
      setCancelling(null);
    }
  }

  const selectedRuntime = RUNTIMES.find((r) => r.id === runtime);
  const availableHosts = (hosts ?? []).filter((host) => host.status === "online");
  const gpuNeeded = selectedRuntime?.gpu ?? false;

  return (
    <div className="grid gap-6">
      <form onSubmit={submit} className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="new-job-heading">
        <h2 id="new-job-heading" className="text-xl font-medium text-white">Run a job</h2>
        <p className="mt-2 text-sm leading-6 text-[#858691]">
          Your script runs in a sandboxed container on a host that Volcore has verified. Each job reserves its maximum cost from your credits when a host accepts it, and only the time it actually used is charged.
        </p>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-xs text-[#858691]">
            Runtime
            <select value={runtime} onChange={(e) => changeRuntime(e.target.value as RuntimeId)} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white">
              {RUNTIMES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs text-[#858691]">
            Host
            <select value={providerId} onChange={(e) => setProviderId(e.target.value)} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white">
              <option value="">Automatic: best available host</option>
              {availableHosts.map((host) => (
                <option key={host.id} value={host.id} disabled={gpuNeeded && !host.gpuAvailable}>
                  {`${host.tier === "verified" ? "Verified" : "Community"} · ${host.hardware?.cpuName ?? "Host"}${host.hardware?.gpuName ? ` · ${host.hardware.gpuName}` : ""}${gpuNeeded && !host.gpuAvailable ? " (no GPU)" : ""}`}
                </option>
              ))}
            </select>
          </label>
        </div>
        {hosts === null ? <p className="mt-2 text-xs text-[#666772]">Loading live hosts…</p> : null}
        {hosts !== null && availableHosts.length === 0 ? <p className="mt-2 text-xs text-[#666772]">No hosts are online right now. Automatic placement will wait for one.</p> : null}

        <p className="mt-5 text-xs leading-5 text-[#666772]">
          Save results to <span className="font-mono text-[#b8b8c2]">/out</span>. When the job ends you can download up to 50 files from it, 2 MiB in total. Subfolders are not returned.
        </p>
        <label className="mt-2 grid gap-1.5 text-xs text-[#858691]">
          Script
          <textarea
            value={script}
            onChange={(e) => setScript(e.target.value)}
            spellCheck={false}
            rows={8}
            className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 font-mono text-xs leading-6 text-[#d7d9e0]"
          />
        </label>

        <div className="mt-5 grid gap-4 sm:grid-cols-4">
          <label className="grid gap-1.5 text-xs text-[#858691]">
            Hours (max 24)
            <input type="number" min={1} max={24} value={hours} onChange={(e) => setHours(e.target.value)} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white" />
          </label>
          <label className="grid gap-1.5 text-xs text-[#858691]">
            Memory (MB)
            <input type="number" min={512} max={32768} step={256} value={memoryMb} onChange={(e) => setMemoryMb(e.target.value)} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white" />
          </label>
          <label className="grid gap-1.5 text-xs text-[#858691]">
            CPU cores
            <select value={cores} onChange={(e) => setCores(e.target.value)} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white">
              {[1, 2, 4, 8].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-xs text-[#858691]">
            Internet access
            <select value={network} onChange={(e) => setNetwork(e.target.value as "none" | "egress")} className="rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2.5 text-sm text-white">
              <option value="none">None (recommended)</option>
              <option value="egress">Public internet</option>
            </select>
          </label>
        </div>

        {submitError ? <p role="alert" className="mt-4 rounded-xl border border-red-300/20 bg-red-300/5 px-4 py-3 text-xs leading-5 text-red-100">{submitError}</p> : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-md text-xs leading-5 text-[#666772]">Do not put secrets you cannot afford to lose in a script. Hosts are run by people who may have access to the machine.</p>
          <button type="submit" disabled={submitting} className="inline-flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[var(--volcano-bright)] disabled:cursor-wait disabled:opacity-60">
            {submitting ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : null}
            {submitting ? "Submitting…" : "Submit job"}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="jobs-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="jobs-heading" className="text-xl font-medium text-white">Your jobs</h2>
          <button type="button" onClick={() => void refreshJobs()} className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-[#b8b8c2] hover:bg-white/5 hover:text-white">Refresh</button>
        </div>
        {loadError ? <p role="alert" className="mt-4 text-xs text-rose-300">{loadError}</p> : null}
        {jobs === null && !loadError ? <p className="mt-4 text-sm text-[#858691]">Loading…</p> : null}
        {jobs !== null && jobs.length === 0 ? <p className="mt-4 text-sm text-[#858691]">No jobs yet. Submit one above and it will appear here.</p> : null}
        <ul className="mt-4 grid gap-3">
          {(jobs ?? []).map((job) => (
            <li key={job.id} className="rounded-xl border border-white/10 bg-[#0f1016] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <StatusBadge status={job.status} />
                <p className="text-xs text-[#666772]">{new Date(job.createdAt).toLocaleString()}</p>
              </div>
              <p className="mt-3 break-all font-mono text-[11px] text-[#666772]">{job.id}</p>
              <p className="mt-2 text-xs text-[#858691]">
                {job.limits.cpusMilli / 1000} CPU · {job.limits.memoryMb} MB · up to {job.limits.timeoutSecs / 3600} h · network {job.network === "egress" ? "public" : "off"}
              </p>
              <p className="mt-1 text-xs text-[#858691]">
                {job.billedAmount === null
                  ? `Reserved up to ${formatCredits(job.payoutAmount)} credits`
                  : `Charged ${formatCredits(job.billedAmount)} of up to ${formatCredits(job.payoutAmount)} credits`}
              </p>
              {job.error ? <p className="mt-2 text-xs text-rose-300">{job.error}</p> : null}
              {job.result ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-[var(--volcano-bright)]">Output (exit code {job.result.exitCode ?? "none"}{job.result.timedOut ? ", stopped at its time limit" : ""})</summary>
                  <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-[11px] leading-5 text-[#d7d9e0]">{job.result.stdout || "(no output)"}</pre>
                  {job.result.stderr ? <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-[11px] leading-5 text-rose-200">{job.result.stderr}</pre> : null}
                  {job.result.outputTruncated ? <p className="mt-2 text-[11px] text-[#666772]">Output was truncated.</p> : null}
                </details>
              ) : null}
              {job.outputs && job.outputs.length > 0 ? (
                <div className="mt-3">
                  <p className="text-xs text-[#858691]">Files from /out</p>
                  <ul className="mt-2 grid gap-1.5">
                    {job.outputs.map((file) => (
                      <li key={file.name}>
                        <a
                          href={`/api/renter/jobs/${encodeURIComponent(job.id)}/outputs/${encodeURIComponent(file.name)}`}
                          download={file.name}
                          className="inline-flex items-center gap-2 font-mono text-xs text-[var(--volcano-bright)] hover:underline"
                        >
                          {file.name}
                          <span className="text-[#666772]">{formatBytes(file.size)}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {job.result?.outputNotes && job.result.outputNotes.length > 0 ? (
                <ul className="mt-2 grid gap-1 text-[11px] leading-5 text-[#666772]">
                  {job.result.outputNotes.map((note) => <li key={note}>{note}</li>)}
                </ul>
              ) : null}
              {ACTIVE_STATUSES.has(job.status) ? (
                <button type="button" onClick={() => void cancel(job.id)} disabled={cancelling === job.id} className="mt-3 rounded-full border border-white/10 px-3 py-1.5 text-xs text-[#b8b8c2] hover:bg-white/5 hover:text-white disabled:opacity-60">
                  {cancelling === job.id ? "Cancelling…" : "Cancel job"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <RenterBilling refreshKey={billingVersion} />
    </div>
  );
}
