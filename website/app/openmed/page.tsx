import type { Metadata } from "next";
import { Activity, ArrowUpRight, Database, KeyRound, Lock, Microscope } from "lucide-react";
import { PageFooter, PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "OpenMed | Volcore",
  description:
    "OpenMed brings native NeonML medical AI methods into a research workbench with async GPU job tracking.",
};

const OPENMED_URL = "https://openmed.vercel.app";

const capabilities = [
  {
    icon: Microscope,
    title: "Medical Services Catalog",
    detail: "Explore registered NeonML medical AI techniques with bundled synthetic samples, de-identified imaging inputs, and 12-lead ECG JSON records.",
  },
  {
    icon: Activity,
    title: "Async GPU Job Ledger",
    detail: "Validate, persist, audit, and dispatch inference jobs to external NeonML GPU workers with HMAC-SHA256 verified webhook callbacks.",
  },
  {
    icon: KeyRound,
    title: "Scoped API Access",
    detail: "Mint and revoke scoped API keys (om_live_...) for programmatic access to job submission, status polling, and result artifacts.",
  },
  {
    icon: Database,
    title: "Modern Serverless Stack",
    detail: "Built on Next.js 16, React 19, Tailwind CSS v4, Neon (Lakebase Postgres) with Drizzle ORM, and Managed Neon Auth.",
  },
];

export default function OpenMedPage() {
  return (
    <main className="min-h-screen bg-[#0c0d12] text-[#f3f4f7]">
      <PageIntro
        eyebrow="Research Workbench"
        title="OpenMed."
        description="Native NeonML medical AI methods inside a focused research workbench—complete with a services catalog, async GPU job orchestration, and live telemetry."
      />

      <section className="px-6 py-16 sm:px-10 lg:px-12">
        <div className="mx-auto max-w-[1240px] space-y-14">
          {/* Overview + CTA */}
          <div className="flex flex-col justify-between gap-6 border-b border-white/10 pb-12 lg:flex-row lg:items-center">
            <p className="max-w-2xl text-sm leading-7 text-[#9798a4]">
              OpenMed connects researchers to medical AI pipelines backed by NeonML workers. Sign in with Google or email, run bundled synthetic samples or structured research inputs, and inspect job telemetry and artifacts in one place.
            </p>
            <a
              href={OPENMED_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex shrink-0 items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--volcano-bright)]"
            >
              Open OpenMed
              <ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </a>
          </div>

          {/* Capabilities */}
          <div className="grid gap-6 md:grid-cols-2">
            {capabilities.map(({ icon: Icon, title, detail }) => (
              <article key={title} className="rounded-2xl border border-white/10 bg-[#15161d] p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[var(--volcano-bright)]">
                  <Icon size={18} />
                </div>
                <h2 className="mt-5 text-lg font-medium text-white">{title}</h2>
                <p className="mt-2.5 text-sm leading-6 text-[#9798a4]">{detail}</p>
              </article>
            ))}
          </div>

          {/* Research notice */}
          <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#111217] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Lock size={16} className="mt-0.5 shrink-0 text-[var(--volcano-bright)]" />
              <p className="text-xs leading-6 text-[#9798a4]">
                OpenMed is a research workbench designed for synthetic and de-identified evaluation workflows. Hosted demos verify runtime execution and are not intended for clinical diagnosis.
              </p>
            </div>
            <a
              href={OPENMED_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-xs font-medium text-white hover:text-[var(--volcano-bright)]"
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
