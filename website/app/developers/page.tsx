import { CodePreview } from "@/components/content-page";
import { PageFooter, PageIntro } from "@/components/page-intro";

const ENDPOINTS = [
  ["GET /api/providers", "Public. Lists live hosts, hardware specs, status, and hourly rates."],
  ["POST /api/renter/jobs", "Signed-in. Submits a job with { providerId, runtime, script, limits?, network? }."],
  ["GET /api/renter/jobs", "Signed-in. Lists your submitted jobs and their current status."],
  ["GET /api/renter/jobs/:id", "Signed-in. Returns job status, stdout/stderr, billedAmount, and /out files."],
  ["POST /api/renter/jobs/:id/cancel", "Signed-in. Cancels an offered or running job and settles used time."],
  ["GET /api/renter/jobs/:id/outputs/:name", "Signed-in. Downloads one output file written to /out."],
  ["GET /api/renter/billing", "Signed-in. Returns credit balance, reserved hold, and ledger entries."],
] as const;

export default function DevelopersPage() {
  return (
    <>
      <PageIntro
        eyebrow="API Reference"
        title="HTTP API for jobs and hosts."
        description="Use the live endpoints below from your signed-in browser session, or submit jobs directly from the dashboard. Standalone API keys for headless scripts are not issued yet."
        action={{ label: "Open compute dashboard", href: "/dashboard/compute" }}
      />
      <main className="bg-[#0c0d12] px-6 py-14 sm:px-10 lg:px-12 lg:py-20">
        <div className="mx-auto grid max-w-[1240px] gap-4 lg:grid-cols-2">
          <div className="rounded-3xl border border-white/10 bg-[#15161d] p-7">
            <p className="mb-4 text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Working fetch example</p>
            <CodePreview />
            <p className="mt-4 text-xs leading-5 text-[#858691]">
              Supported runtimes: <code className="text-white">python-3.12</code>, <code className="text-white">node-22</code>, and <code className="text-white">pytorch-2.9-cuda12.8</code>.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-[#15161d] p-7">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Endpoints</p>
            <ol className="mt-6 space-y-4">
              {ENDPOINTS.map(([route, summary]) => (
                <li key={route} className="rounded-2xl border border-white/10 bg-[#101117] px-4 py-3">
                  <code className="text-xs font-semibold text-white">{route}</code>
                  <p className="mt-1 text-xs leading-5 text-[#858691]">{summary}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </main>
      <PageFooter />
    </>
  );
}
