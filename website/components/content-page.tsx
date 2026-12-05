import { Check, Layers3, Server, ShieldCheck, Sparkles } from "lucide-react";
import { PageFooter, PageIntro } from "@/components/page-intro";

const icons = [Sparkles, Server, Layers3, ShieldCheck];

export function ContentPage({ eyebrow, title, description, cards, action }: { eyebrow: string; title: string; description: string; cards: { title: string; description: string }[]; action?: { label: string; href: string } }) {
  return <><PageIntro eyebrow={eyebrow} title={title} description={description} action={action} /><main className="bg-[#0c0d12] px-6 py-14 sm:px-10 lg:px-12 lg:py-20"><div className="mx-auto grid max-w-[1240px] gap-3 sm:grid-cols-2 lg:grid-cols-4">{cards.map((card, index) => { const Icon = icons[index % icons.length]; return <article key={card.title} className="rounded-2xl border border-white/10 bg-[#15161d] p-6"><Icon size={19} className="text-[var(--volcano-bright)]" /><h2 className="mt-10 text-base font-medium text-white">{card.title}</h2><p className="mt-3 text-sm leading-6 text-[#858691]">{card.description}</p></article>; })}</div><div className="mx-auto mt-14 max-w-[1240px] rounded-3xl border border-white/10 bg-[#15161d] p-6 sm:p-9"><div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center"><div><p className="text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Built in the open</p><h2 className="display-font mt-3 text-4xl font-medium text-white">A clearer path from idea to compute.</h2></div><div className="space-y-4 text-sm leading-7 text-[#92939f]"><p>Live machines connect from Volcore Host into the coordinator and run signed, sandboxed workloads against prepaid renter credits. Features still in testing—like card top-ups and live Stripe payout transfers—are labeled honestly across the product.</p><p className="flex items-start gap-3"><Check size={17} className="mt-1 shrink-0 text-emerald-400" />Live machines come from the coordination server. Anything not connected yet is labelled as such.</p></div></div></div></main><PageFooter /></>;
}

export function CodePreview() {
  return (
    <pre className="overflow-x-auto rounded-2xl border border-white/10 bg-[#101117] p-5 font-mono text-xs leading-6 text-[#d6d9f0]">
      <code>{`// 1. Find an online host
const hosts = await fetch("/api/providers").then((r) => r.json());
const host = hosts.find((h) => h.status === "online" && h.gpuAvailable);

// 2. Submit a job (requires signed-in session)
const job = await fetch("/api/renter/jobs", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    providerId: host.id,
    runtime: "pytorch-2.9-cuda12.8",
    script: "import torch; print(torch.cuda.is_available())",
    limits: { cpusMilli: 2000, memoryMb: 4096, timeoutSecs: 300, gpu: true },
    network: "none",
  }),
}).then((r) => r.json());

// 3. Poll status & outputs
const status = await fetch(\`/api/renter/jobs/\${job.id}\`).then((r) => r.json());`}</code>
    </pre>
  );
}
