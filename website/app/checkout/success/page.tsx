import Link from "next/link";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { getStripe } from "@/lib/stripe";

export default async function CheckoutSuccessPage({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id: sessionId } = await searchParams;
  let status = "unknown";
  let machineId = "";
  let hours = "";

  if (sessionId && process.env.STRIPE_SECRET_KEY) {
    try {
      const session = await getStripe().checkout.sessions.retrieve(sessionId);
      status = session.payment_status;
      machineId = session.metadata?.machineId ?? "";
      hours = session.metadata?.hours ?? "";
    } catch {
      status = "unavailable";
    }
  }

  return <main className="grid min-h-screen place-items-center bg-[#0c0d12] px-6 py-28"><div className="w-full max-w-[560px] rounded-3xl border border-white/10 bg-[#15161d] p-7 text-center sm:p-10"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-400/10 text-emerald-300"><CheckCircle2 size={27} /></div><p className="mt-7 text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Payment received</p><h1 className="display-font mt-3 text-4xl font-medium text-white">Your checkout is complete.</h1><p className="mt-4 text-sm leading-6 text-[#92939f]">Stripe has received the payment. The webhook is the source of truth for fulfillment and will hand the reservation to a compute provider once one is connected.</p><div className="mt-7 rounded-2xl border border-white/10 bg-[#1b1c24] p-4 text-left text-xs text-[#a9aab4]"><div className="flex justify-between gap-4"><span>Payment status</span><span className="text-white">{status}</span></div>{machineId ? <div className="mt-3 flex justify-between gap-4"><span>Machine</span><span className="text-white">{machineId}</span></div> : null}{hours ? <div className="mt-3 flex justify-between gap-4"><span>Reserved hours</span><span className="text-white">{hours}</span></div> : null}</div><div className="mt-7 flex flex-wrap justify-center gap-3"><Link href="/marketplace" className="rounded-full bg-[var(--volcano)] px-4 py-2.5 text-xs font-medium text-white hover:bg-[var(--volcano-bright)]">Back to marketplace</Link>{machineId ? <Link href={`/marketplace/machines/${machineId}`} className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2.5 text-xs text-white hover:bg-white/5">View machine <ExternalLink size={13} /></Link> : null}</div></div></main>;
}
