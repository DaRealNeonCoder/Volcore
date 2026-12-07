import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Cpu } from "lucide-react";
import { PageFooter } from "@/components/page-intro";
import { HOST_STATUS_LABEL, hostTitle } from "@/lib/renter-api";
import { HOST_ID_PATTERN, currentRenterId, fetchPublicHost } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function MachinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!HOST_ID_PATTERN.test(id)) notFound();

  const { host, error } = await fetchPublicHost(id);
  if (!host && !error) notFound();
  const signedIn = (await currentRenterId()) !== null;

  const isGpu = Boolean(host?.hardware?.gpuName && host.hardware.gpuName !== "No GPU detected");
  const rate = host?.rates ? (isGpu ? host.rates.gpuPerHour : host.rates.cpuPerHour) : null;
  const hardware = host?.hardware;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const specs: [string, string][] = host
    ? [
        ["Processor", hardware?.cpuName ?? "Not reported"],
        ["Cores", hardware?.cpuCores ? `${hardware.cpuCores}` : "Not reported"],
        ["System memory", hardware?.ramTotalGb ? `${round1(hardware.ramTotalGb)} GB` : "Not reported"],
        ["Storage", hardware?.storageTotalGb ? `${Math.round(hardware.storageTotalGb)} GB` : "Not reported"],
        ["Graphics", isGpu ? hardware?.gpuName ?? "Not reported" : "No GPU"],
        ["GPU memory", hardware?.gpuMemoryGb ? `${round1(hardware.gpuMemoryGb)} GB` : "Not reported"],
        ["Operating system", hardware?.os ?? "Not reported"],
        ["GPU jobs", host.gpuAvailable ? "Available now" : "Not available"],
      ]
    : [];

  return (
    <>
      <main className="min-h-screen bg-[#0c0d12] px-6 pb-20 pt-32 sm:px-10 lg:px-12">
        <div className="mx-auto max-w-[1100px]">
          <Link href="/marketplace" className="inline-flex items-center gap-2 text-xs text-[#858691] hover:text-white">
            <ArrowLeft size={14} /> Back to marketplace
          </Link>

          {error ? (
            <div role="alert" className="mt-8 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-6 text-sm text-amber-100">{error}</div>
          ) : host ? (
            <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
              <section className="rounded-3xl border border-white/10 bg-[#15161d] p-6 sm:p-9">
                <div className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-[var(--volcano)] to-[var(--volcano-muted)]">
                  <Cpu size={26} className="text-white/90" aria-hidden />
                </div>
                <div className="mt-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-[var(--volcano-bright)]">{isGpu ? "GPU" : "CPU"} machine · live</p>
                    <h1 className="display-font mt-2 text-4xl font-medium tracking-tight text-white sm:text-5xl">{hostTitle(host)}</h1>
                    <p className="mt-3 text-xs text-[#777984]">Machine {host.id}</p>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-3xl font-medium text-white">{rate === null ? "—" : `$${rate.toFixed(2)}`}</span>
                    <span className="text-sm text-[#777984]"> / hour</span>
                  </div>
                </div>
                <div className="mt-8 grid gap-3 sm:grid-cols-2">
                  {specs.map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-white/10 bg-[#1b1c24] px-4 py-3">
                      <span className="block text-xs text-[#6f707b]">{label}</span>
                      <span className="mt-1 block text-sm text-[#e1e1e5]">{value}</span>
                    </div>
                  ))}
                </div>
                {host.inference ? (
                  <div className="mt-6 rounded-2xl border border-[var(--volcano)]/30 bg-[#1b1c24] p-5">
                    <p className="text-xs uppercase tracking-[0.16em] text-[var(--volcano-bright)]">Hosted local model · OpenAI-compatible</p>
                    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="text-lg font-medium text-white">{host.inference.displayName}</h2>
                      <span className="font-mono text-xs text-[#c7c7d0]">{host.inference.modelId}</span>
                    </div>
                    <p className="mt-2 text-xs text-[#8e909b]">
                      Context {host.inference.contextLength.toLocaleString()} tokens
                      {host.inference.quant ? ` · ${host.inference.quant}` : ""}
                      {" · "}
                      ${host.inference.pricing.inputPerMillion.toFixed(2)} / 1M input · ${host.inference.pricing.outputPerMillion.toFixed(2)} / 1M output
                    </p>
                    <pre className="mt-3 overflow-x-auto rounded-xl border border-white/10 bg-[#101117] p-3 font-mono text-xs text-[#d7d7dd]">{`OPENAI_BASE_URL=https://volcore.vercel.app/v1\nOPENAI_API_KEY=<your vc_... key>\nMODEL=${host.inference.modelId}@${host.id}`}</pre>
                  </div>
                ) : null}
              </section>

              <aside className="h-fit rounded-3xl border border-white/10 bg-[#15161d] p-6 lg:sticky lg:top-8">
                <p className="text-xs uppercase tracking-[0.16em] text-[var(--volcano-bright)]">Status</p>
                <p className="mt-3 flex items-center gap-2 text-lg font-medium text-white">
                  {host.status === "offline" ? null : <Check size={16} className="text-emerald-400" aria-hidden />}
                  {HOST_STATUS_LABEL[host.status]}
                </p>
                <dl className="mt-5 grid gap-3 text-sm">
                  <div className="flex justify-between gap-4"><dt className="text-[#777984]">Tier</dt><dd className="text-[#e1e1e5]">{host.tier === "verified" ? "Verified" : "Community"}</dd></div>
                  {typeof host.trustScore === "number" ? <div className="flex justify-between gap-4"><dt className="text-[#777984]">Trust score</dt><dd className="text-[#e1e1e5]">{host.trustScore} / 100</dd></div> : null}
                  <div className="flex justify-between gap-4"><dt className="text-[#777984]">Region</dt><dd className="text-[#e1e1e5]">Not reported</dd></div>
                </dl>
                {host.status === "offline" ? (
                  <p className="mt-6 text-sm leading-6 text-[#858691]">This machine is offline, so it cannot take jobs right now.</p>
                ) : signedIn ? (
                  <Link href={`/dashboard/compute?provider=${encodeURIComponent(host.id)}`} className="mt-6 inline-flex w-full justify-center rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-medium text-white hover:bg-[var(--volcano-bright)]">
                    Run a job on this machine
                  </Link>
                ) : (
                  <Link href="/login" className="mt-6 inline-flex w-full justify-center rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-medium text-white hover:bg-[var(--volcano-bright)]">
                    Sign in to run a job here
                  </Link>
                )}
                <p className="mt-4 text-xs leading-5 text-[#666772]">Jobs run in a sandboxed container with no network access unless you allow it. You pay only for the time used.</p>
              </aside>
            </div>
          ) : (
            notFound()
          )}
        </div>
      </main>
      <PageFooter />
    </>
  );
}
