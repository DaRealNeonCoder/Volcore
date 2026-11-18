"use client";

import { useEffect, useState } from "react";
import { formatCredits, renterApi, type BillingSummary } from "@/lib/renter-api";

const ENTRY_LABEL = {
  grant: "Credits added",
  reserve: "Reserved for a job",
  settle: "Charged for a job",
} as const;

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#0f1016] p-4">
      <p className="text-xs text-[#777984]">{label}</p>
      <p className="mt-2 text-2xl font-medium text-white">{value}</p>
    </div>
  );
}

/**
 * Credits ledger for the signed-in renter. Credits are added by Volcore
 * operators for now; card payments are not connected, so nothing here is a
 * payment record.
 */
export function RenterBilling({ refreshKey = 0, showEntries = false }: { refreshKey?: number; showEntries?: boolean }) {
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    renterApi<BillingSummary>("/api/renter/billing")
      .then((data) => { if (active) { setSummary(data); setError(null); } })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : "Billing is unavailable."); });
    return () => { active = false; };
  }, [refreshKey]);

  return (
    <section className="rounded-2xl border border-white/10 bg-[#15161d] p-6 sm:p-8" aria-labelledby="billing-heading">
      <h2 id="billing-heading" className="text-xl font-medium text-white">Credits</h2>
      <p className="mt-2 text-sm leading-6 text-[#858691]">
        Credits pay for jobs. A job reserves its maximum cost when a host accepts it, then only the time it used is charged and the rest is released. Card payments are not connected yet, so credits are added by Volcore.
      </p>
      {error ? <p role="alert" className="mt-4 text-xs text-rose-300">{error}</p> : null}
      {!summary && !error ? <p className="mt-4 text-sm text-[#858691]">Loading…</p> : null}
      {summary ? (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-4">
            <Figure label="Credits" value={formatCredits(summary.credits)} />
            <Figure label="Reserved for running jobs" value={formatCredits(summary.reserved)} />
            <Figure label="Available" value={formatCredits(summary.available)} />
            <Figure label="Charged to date" value={formatCredits(summary.charged)} />
          </div>
          {showEntries ? (
            summary.entries.length === 0 ? (
              <p className="mt-6 text-sm text-[#858691]">No credit activity yet.</p>
            ) : (
              <ul className="mt-6 divide-y divide-white/10 rounded-xl border border-white/10">
                {summary.entries.map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span className="text-white">{ENTRY_LABEL[entry.type]}</span>
                    <span className="text-xs text-[#858691]">
                      {entry.type === "grant" ? "+" : entry.type === "settle" ? "−" : ""}{formatCredits(entry.amount)} credits
                      {entry.type === "settle" && entry.released !== undefined ? ` · ${formatCredits(entry.released)} released` : ""}
                    </span>
                    <span className="w-full text-xs text-[#666772] sm:w-auto">{new Date(entry.at).toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </>
      ) : null}
    </section>
  );
}
