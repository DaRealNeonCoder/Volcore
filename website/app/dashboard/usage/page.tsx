import { redirect } from "next/navigation";
import { RenterShell, Stat, WorkspaceNotice } from "@/components/renter-shell";
import { JOB_STATUS_LABEL, formatCredits, formatWhen, type RenterJob } from "@/lib/renter-api";
import { currentRenterId, loadRenter } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

const HOUR_MS = 3_600_000;

export default async function UsagePage() {
  const renterId = await currentRenterId();
  if (!renterId) redirect("/login");

  const { data, error } = await loadRenter<RenterJob[]>(renterId, "/jobs");
  const jobs = data ?? [];
  const completed = jobs.filter((job) => job.status === "completed").length;
  const charged = jobs.reduce((sum, job) => sum + (job.billedAmount ?? 0), 0);
  const machineHours = jobs.reduce((sum, job) => {
    if (!job.startedAt || !job.completedAt) return sum;
    return sum + Math.max(0, job.completedAt - job.startedAt) / HOUR_MS;
  }, 0);

  return (
    <RenterShell current="/dashboard/usage" title="Usage.">
      {error ? <WorkspaceNotice>{error}</WorkspaceNotice> : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Jobs" value={data ? String(jobs.length) : "—"} hint="Most recent 100" />
        <Stat label="Completed" value={data ? String(completed) : "—"} />
        <Stat label="Credits charged" value={data ? formatCredits(charged) : "—"} hint="Only the time each job used" />
        <Stat label="Machine time" value={data ? `${machineHours.toFixed(2)} h` : "—"} hint="From start to finish" />
      </div>

      <section className="mt-3 rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="usage-jobs">
        <h2 id="usage-jobs" className="text-xl font-medium text-white">Job history</h2>
        {data && jobs.length === 0 ? <p className="mt-4 text-sm text-[#858691]">Nothing to show yet. Jobs appear here once you run one.</p> : null}
        {jobs.length > 0 ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="text-[#666772]">
                <tr className="border-b border-white/10">
                  <th className="py-2 pr-4 font-normal">Created</th>
                  <th className="py-2 pr-4 font-normal">Status</th>
                  <th className="py-2 pr-4 font-normal">Limits</th>
                  <th className="py-2 pr-4 font-normal">Time used</th>
                  <th className="py-2 pr-4 text-right font-normal">Credits</th>
                </tr>
              </thead>
              <tbody className="text-[#c7c7d0]">
                {jobs.map((job) => (
                  <tr key={job.id} className="border-b border-white/5 align-top">
                    <td className="py-3 pr-4 whitespace-nowrap">{formatWhen(job.createdAt)}</td>
                    <td className="py-3 pr-4">{JOB_STATUS_LABEL[job.status]}</td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {job.limits.cpusMilli / 1000} CPU · {job.limits.memoryMb} MB · up to {job.limits.timeoutSecs / 3600} h · network {job.network === "egress" ? "public" : "off"}
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {job.startedAt && job.completedAt ? `${((job.completedAt - job.startedAt) / 60_000).toFixed(1)} min` : "—"}
                    </td>
                    <td className="py-3 pr-4 text-right whitespace-nowrap">
                      {job.billedAmount === null ? `reserved ${formatCredits(job.payoutAmount)}` : formatCredits(job.billedAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </RenterShell>
  );
}
