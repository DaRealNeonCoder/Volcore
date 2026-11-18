import { redirect } from "next/navigation";
import { RenterShell, Stat, WorkspaceNotice } from "@/components/renter-shell";
import { formatUsd, formatWhen, hostTitle, type LinkedHost } from "@/lib/renter-api";
import { currentRenterId, loadRenter } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

// What the server records for each payout entry. "Recorded" means logged without
// sending money, which is what happens while payment processing is off.
const ENTRY_LABEL: Record<string, string> = {
  pending: "Owed",
  held: "Held for review",
  batched: "In a payout",
  paid: "Paid",
  recorded: "Recorded, no money sent",
};

export default async function EarningsPage() {
  const renterId = await currentRenterId();
  if (!renterId) redirect("/login");

  const { data, error } = await loadRenter<LinkedHost[]>(renterId, "/hosts");
  const hosts = data ?? [];
  const sum = (pick: (host: LinkedHost) => number) => hosts.reduce((total, host) => total + pick(host), 0);
  const entries = hosts
    .flatMap((host) => host.earnings.entries.map((entry) => ({ ...entry, title: hostTitle(host) })))
    .sort((a, b) => b.at - a.at)
    .slice(0, 25);

  return (
    <RenterShell current="/provider/earnings" title="Earnings.">
      {error ? <WorkspaceNotice>{error}</WorkspaceNotice> : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Owed to you" value={data ? formatUsd(sum((h) => h.earnings.pending)) : "—"} hint="Paid in batches once at least $1 is owed" />
        <Stat label="Held for review" value={data ? formatUsd(sum((h) => h.earnings.held)) : "—"} hint="Paused machines only" />
        <Stat label="Paid out" value={data ? formatUsd(sum((h) => h.earnings.paid)) : "—"} />
        <Stat label="Lifetime" value={data ? formatUsd(sum((h) => h.earnings.lifetime)) : "—"} hint="Every completed, billed job" />
      </div>

      <section className="mt-3 rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="earnings-by-machine">
        <h2 id="earnings-by-machine" className="text-xl font-medium text-white">By machine</h2>
        {data && hosts.length === 0 ? <p className="mt-4 text-sm text-[#858691]">Link a machine to see its earnings. <a href="/provider/devices" className="text-[var(--volcano-bright)] hover:underline">Go to Machines</a></p> : null}
        <ul className="mt-4 grid gap-2">
          {hosts.map((host) => (
            <li key={host.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0f1016] px-4 py-3 text-sm">
              <span className="text-white">{hostTitle(host)}</span>
              <span className="text-xs text-[#858691]">Owed {formatUsd(host.earnings.pending)} · Paid {formatUsd(host.earnings.paid)} · {host.completedJobs} jobs</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-3 rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="earnings-recent">
        <h2 id="earnings-recent" className="text-xl font-medium text-white">Recent entries</h2>
        {entries.length === 0 && data ? <p className="mt-4 text-sm text-[#858691]">No earnings yet. Each completed job adds an entry here.</p> : null}
        {entries.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-[#666772]">
                <tr className="border-b border-white/10">
                  <th className="py-2 pr-4 font-normal">When</th>
                  <th className="py-2 pr-4 font-normal">Machine</th>
                  <th className="py-2 pr-4 font-normal">Job</th>
                  <th className="py-2 pr-4 font-normal">Status</th>
                  <th className="py-2 pr-4 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody className="text-[#c7c7d0]">
                {entries.map((entry) => (
                  <tr key={`${entry.jobId}-${entry.at}`} className="border-b border-white/5">
                    <td className="py-3 pr-4 whitespace-nowrap">{formatWhen(entry.at)}</td>
                    <td className="py-3 pr-4">{entry.title}</td>
                    <td className="py-3 pr-4 font-mono text-[#858691]">{entry.jobId.slice(0, 12)}</td>
                    <td className="py-3 pr-4">{ENTRY_LABEL[entry.status] ?? entry.status}</td>
                    <td className="py-3 pr-4 text-right">{formatUsd(entry.amount)}</td>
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
