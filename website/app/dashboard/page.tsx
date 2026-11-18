import Link from "next/link";
import { redirect } from "next/navigation";
import { RenterShell, Stat, WorkspaceNotice } from "@/components/renter-shell";
import { ACTIVE_STATUSES, JOB_STATUS_LABEL, formatCredits, type BillingSummary, type RenterJob } from "@/lib/renter-api";
import { currentRenterId, loadRenter } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const renterId = await currentRenterId();
  if (!renterId) redirect("/login");

  const [billing, jobs] = await Promise.all([
    loadRenter<BillingSummary>(renterId, "/billing"),
    loadRenter<RenterJob[]>(renterId, "/jobs"),
  ]);
  const allJobs = jobs.data ?? [];
  const activeJobs = allJobs.filter((job) => ACTIVE_STATUSES.has(job.status)).length;

  return (
    <RenterShell current="/dashboard" title="Overview.">
      {billing.error ? <WorkspaceNotice>{billing.error}</WorkspaceNotice> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Available credits" value={formatCredits(billing.data?.available)} hint="Credits you can spend on new jobs" />
        <Stat label="Reserved for running jobs" value={formatCredits(billing.data?.reserved)} hint="Held until each job ends" />
        <Stat label="Active jobs" value={jobs.data ? String(activeJobs) : "—"} hint="Waiting for a host or running" />
      </div>

      <section className="mt-3 rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="recent-jobs">
        <div className="flex items-center justify-between gap-4">
          <h2 id="recent-jobs" className="text-xl font-medium text-white">Recent jobs</h2>
          <Link href="/dashboard/compute" className="rounded-full bg-[var(--volcano)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--volcano-bright)]">Run a job</Link>
        </div>
        {jobs.error ? <div className="mt-4"><WorkspaceNotice>{jobs.error}</WorkspaceNotice></div> : null}
        {jobs.data && allJobs.length === 0 ? (
          <p className="mt-4 text-sm leading-6 text-[#858691]">No jobs yet. Pick a live machine on the marketplace and run your first script.</p>
        ) : null}
        <ul className="mt-4 grid gap-3">
          {allJobs.slice(0, 5).map((job) => (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0f1016] px-4 py-3">
              <div>
                <p className="text-sm text-white">{JOB_STATUS_LABEL[job.status]}</p>
                <p className="mt-1 text-xs text-[#666772]">{new Date(job.createdAt).toLocaleString()}</p>
              </div>
              <p className="text-xs text-[#858691]">
                {job.billedAmount === null ? `Reserved up to ${formatCredits(job.payoutAmount)}` : `Charged ${formatCredits(job.billedAmount)}`} credits
              </p>
            </li>
          ))}
        </ul>
        {allJobs.length > 5 ? <p className="mt-4 text-xs text-[#666772]">Showing 5 of {allJobs.length}. The full history is on <Link href="/dashboard/usage" className="text-[var(--volcano-bright)] hover:underline">Usage</Link>.</p> : null}
      </section>

      <section className="mt-3 grid gap-3 sm:grid-cols-3" aria-label="Shortcuts">
        <Shortcut href="/marketplace" title="Browse machines" text="Live hosts with their hardware and hourly rates." />
        <Shortcut href="/dashboard/favorites" title="Favorites" text="Machines you saved for later." />
        <Shortcut href="/provider/devices" title="Your machines" text="Link a machine you host and see its earnings." />
      </section>
    </RenterShell>
  );
}

function Shortcut({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-white/10 bg-[#15161d] p-5 transition hover:border-[var(--volcano)]/60 hover:bg-[#181a23]">
      <p className="text-sm font-medium text-white">{title}</p>
      <p className="mt-2 text-xs leading-5 text-[#858691]">{text}</p>
    </Link>
  );
}
