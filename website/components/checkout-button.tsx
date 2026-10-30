"use client";

import { useState } from "react";
import { ArrowRight, LoaderCircle } from "lucide-react";

export function CheckoutButton({ machineId, price }: { machineId: string; price: number }) {
  const [hours, setHours] = useState("1");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function startCheckout() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ machineId, hours: Number(hours) }),
      });
      const result = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !result.url) throw new Error(result.error ?? "Unable to start checkout.");
      window.location.assign(result.url);
    } catch (checkoutError) {
      setError(checkoutError instanceof Error ? checkoutError.message : "Unable to start checkout.");
      setLoading(false);
    }
  }

  return <div className="mt-4"><div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0f1016] px-3 py-2"><label htmlFor="runtime-hours" className="text-xs text-[#858691]">Hours</label><input id="runtime-hours" type="number" min="1" max="168" value={hours} onChange={(event) => setHours(event.target.value)} className="w-20 bg-transparent text-right text-sm text-white outline-none" /></div><button type="button" onClick={startCheckout} disabled={loading} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--volcano)] px-4 py-3 text-sm font-medium text-white transition hover:bg-[var(--volcano-bright)] disabled:cursor-wait disabled:opacity-60">{loading ? <LoaderCircle size={15} className="animate-spin" /> : null}{loading ? "Opening Stripe…" : `Continue to checkout · $${(price * Number(hours || 0)).toFixed(2)}`} {!loading ? <ArrowRight size={15} /> : null}</button>{error ? <p className="mt-3 text-xs leading-5 text-rose-300">{error}</p> : null}</div>;
}
