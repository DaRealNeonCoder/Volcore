import type { Metadata } from "next";
import { Activity, ArrowUpRight, Database, KeyRound, Lock, Microscope } from "lucide-react";
import { PageFooter } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "OpenMed | Volcore",
  description:
    "OpenMed brings native NeonML medical AI methods into a research workbench with async GPU job tracking.",
};

const OPENMED_URL = "https://openmed.vercel.app";

const capabilities = [
  {
    icon: Microscope,
    title: "Services Catalog",
    detail: "Registered NeonML medical AI techniques with bundled synthetic samples, de-identified imaging inputs, and 12-lead ECG JSON records.",
  },
  {
    icon: Activity,
    title: "Async GPU Job Ledger",
    detail: "Validate, persist, audit, and dispatch inference jobs to external NeonML GPU workers with HMAC-SHA256 verified webhooks.",
  },
  {
    icon: KeyRound,
    title: "Scoped API Keys",
    detail: "Mint and revoke scoped om_live_... keys for programmatic job submission, status polling, and artifact retrieval.",
  },
  {
    icon: Database,
    title: "Serverless Stack",
    detail: "Next.js 16, React 19, Tailwind CSS v4, Neon (Lakebase Postgres) with Drizzle ORM, and Managed Neon Auth.",
  },
];

const stats = [
  { value: "NeonML", label: "Native medical AI runtime" },
  { value: "HMAC", label: "Signed worker webhooks" },
  { value: "om_live", label: "Scoped API key auth" },
];

function PipelineCard() {
  const steps = [
    ["01", "Select service", "Synthetic sample, still image, or ECG"],
    ["02", "Queue job", "Persisted in Neon Lakebase Postgres"],
    ["03", "NeonML worker", "Dispatched to GPU compute bridge"],
    ["04", "Signed webhook", "Metrics & artifacts returned live"],
  ];
  return (
    <div className="rounded-2xl border border-white/10 bg-[#15161d] p-5 shadow-2xl shadow-black/40">
      <div className="mb-4 flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.08em] text-[#92939f]">
        <span>Research job flow</span>
        <span className="text-[var(--volcano-bright)]">live</span>
      </div>
      <div className="space-y-2.5">
        {steps.map(([num, title, desc]) => (
          <div
            key={num}
            className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#0c0d12] px-3.5 py-3"
          >
            <span className="font-mono text-xs font-semibold text-[var(--volcano-bright)]">{num}</span>
            <div>
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="text-xs text-[#777984]">{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OpenMedPage() {
  return (
    <main className="min-h-screen bg-[#0c0d12] text-[#f3f4f7]">
      {/* Hero matching homepage rhythm */}
      <section
        className="relative overflow-hidden border-b border-white/10 px-6 pb-20 pt-32 sm:px-10 lg:px-12 lg:pb-24"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 55% 60% at 78% 48%, rgba(232, 93, 58, 0.12), transparent 70%)",
        }}
      >
        <div className="grid-fade pointer-events-none absolute inset-0 opacity-45" />
        <div className="relative mx-auto grid max-w-[1240px] items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="mb-5 flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.08em] text-[var(--volcano)]">
              <span className="inline-block h-[2px] w-7 bg-[var(--volcano)]" aria-hidden="true" />
              Research Workbench
            </p>
            <h1 className="text-5xl font-extrabold leading-[0.95] tracking-[-0.045em] text-white sm:text-6xl lg:text-7xl">
              Medical AI on{" "}
              <span
                className="text-white"
                style={{
                  color: "#f3f4f7",
                  background: "linear-gradient(rgba(232, 93, 58, 0.45), rgba(232, 93, 58, 0.45)) no-repeat 0 86% / 100% 26%",
                  padding: "0 0.06em",
                  borderRadius: "0.04em",
                }}
              >
                OpenMed
              </span>.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#92939f] sm:text-lg">
              Native <strong className="font-semibold text-white">NeonML</strong> medical AI methods inside a focused research workbench—complete with a services catalog, async GPU job orchestration, and live telemetry.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href={OPENMED_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-bold text-[#0c0d12] transition hover:bg-[var(--volcano-bright)]"
              >
                Open OpenMed
                <ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
              <span className="rounded-full border border-white/15 px-4 py-2.5 font-mono text-xs text-[#b8b8c2]">
                openmed.vercel.app
              </span>
            </div>

            <div className="mt-10 grid max-w-xl grid-cols-3 gap-[1px] overflow-hidden rounded-2xl border border-white/10 bg-white/10">
              {stats.map((s) => (
                <div key={s.value} className="bg-[#0c0d12] p-4">
                  <b className="block text-xl font-extrabold tracking-[-0.04em] text-white sm:text-2xl">{s.value}</b>
                  <span className="mt-1 block text-[11px] leading-snug text-[#92939f]">{s.label}</span>
                </div>
              ))}
            </div>
          </div>

          <PipelineCard />
        </div>
      </section>

      <section className="px-6 py-16 sm:px-10 lg:px-12">
        <div className="mx-auto max-w-[1240px] space-y-12">
          <div className="grid gap-5 md:grid-cols-2">
            {capabilities.map(({ icon: Icon, title, detail }) => (
              <article key={title} className="rounded-2xl border border-white/10 bg-[#15161d] p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[var(--volcano-bright)]">
                  <Icon size={18} />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-white">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-[#92939f]">{detail}</p>
              </article>
            ))}
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#111217] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock size={16} className="mt-0.5 shrink-0 text-[var(--volcano-bright)]" />
              <p className="text-xs leading-6 text-[#92939f]">
                OpenMed is a research workbench for synthetic and de-identified evaluation workflows. Hosted demos verify runtime execution and are not intended for clinical diagnosis.
              </p>
            </div>
            <a
              href={OPENMED_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 font-mono text-xs font-medium text-white hover:text-[var(--volcano-bright)]"
            >
              openmed.vercel.app →
            </a>
          </div>
        </div>
      </section>

      <PageFooter />
    </main>
  );
}
