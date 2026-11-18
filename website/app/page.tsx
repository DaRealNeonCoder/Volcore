import Link from "next/link";
import { ArrowRight, ArrowUpRight, Cpu, Gauge, Layers3, Server, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { HOST_STATUS_LABEL, hostTitle } from "@/lib/renter-api";
import { fetchPublicHosts } from "@/lib/volcore-server";

function CubeMark({ small = false }: { small?: boolean }) {
  return (
    <div className={`relative ${small ? "h-20 w-20" : "h-28 w-28"}`} aria-hidden="true">
      <div className="absolute left-1/2 top-1/2 h-[46%] w-[42%] -translate-x-[72%] -translate-y-[38%] rotate-[30deg] skew-y-[-8deg] bg-[#4a1a12] shadow-[inset_-7px_-5px_0_rgba(0,0,0,0.18)]" />
      <div className="absolute left-1/2 top-1/2 h-[46%] w-[42%] -translate-x-[12%] -translate-y-[38%] rotate-[30deg] skew-y-[8deg] bg-[#5c2318] shadow-[inset_-7px_-5px_0_rgba(0,0,0,0.2)]" />
      <div className="absolute left-1/2 top-1/2 h-[46%] w-[42%] -translate-x-1/2 -translate-y-[84%] rotate-[30deg] skew-y-[-8deg] bg-[#6e2d1e] shadow-[inset_0_5px_0_rgba(255,255,255,0.05)]" />
      <div className="absolute left-1/2 top-1/2 h-[42%] w-[42%] -translate-x-[72%] translate-y-[6%] rotate-[30deg] skew-y-[-8deg] bg-[#58251b]" />
      <div className="absolute left-1/2 top-1/2 h-[42%] w-[42%] -translate-x-[12%] translate-y-[6%] rotate-[30deg] skew-y-[8deg] bg-[#451810]" />
    </div>
  );
}

function PreviewCard({ title, label, icon }: { title: string; label: string; icon: "cube" | "stack" }) {
  return (
    <div className="group relative min-h-[184px] overflow-hidden rounded-[18px] bg-[var(--volcano)] p-5 transition duration-300 hover:-translate-y-1 hover:bg-[var(--volcano-bright)] sm:min-h-[198px] sm:p-6">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_25%,rgba(255,255,255,0.1),transparent_33%)]" />
      <div className="relative flex h-full flex-col justify-between">
        <div className="flex justify-center pt-1">
          {icon === "cube" ? <CubeMark small /> : <div className="relative h-20 w-24" aria-hidden="true">
            <div className="absolute bottom-2 left-1/2 h-7 w-16 -translate-x-1/2 rotate-[30deg] skew-y-[-10deg] bg-[#4a1a12] shadow-[inset_-5px_-4px_0_rgba(0,0,0,0.18)]" />
            <div className="absolute bottom-6 left-1/2 h-7 w-16 -translate-x-1/2 rotate-[30deg] skew-y-[-10deg] bg-[#5c2318] shadow-[inset_-5px_-4px_0_rgba(0,0,0,0.18)]" />
            <div className="absolute bottom-10 left-1/2 h-7 w-16 -translate-x-1/2 rotate-[30deg] skew-y-[-10deg] bg-[#6e2d1e]" />
          </div>}
        </div>
        <div className="flex items-end justify-between gap-3">
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/70">{label}</span>
          <span className="grid h-7 w-7 place-items-center rounded-full bg-black/80 text-white transition group-hover:rotate-45">
            <ArrowUpRight size={13} />
          </span>
        </div>
        <h3 className="sr-only">{title}</h3>
      </div>
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function HomePage() {
  // Machines come from the coordination server. Nothing is shown when it is unreachable.
  const { hosts: networkHosts } = await fetchPublicHosts();
  const featuredHosts = networkHosts.filter((host) => host.status !== "offline" && host.hardware).slice(0, 3);

  return (
    <div className="overflow-hidden">
      <section className="relative min-h-[700px] border-b border-white/10 bg-[#111217] pt-28 sm:min-h-[760px] sm:pt-36">
        <div className="grid-fade pointer-events-none absolute inset-0 opacity-50" />
        <div className="noise pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-[1240px] items-center gap-12 px-6 pb-20 sm:px-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-12 lg:pb-28">
          <div className="max-w-[625px]">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-[#9b9ca7]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--volcano)] shadow-[0_0_12px_var(--volcano)]" />
              The open compute marketplace
            </div>
            <h1 className="display-font max-w-[680px] text-[clamp(3.35rem,7vw,6.25rem)] font-medium leading-[0.93] text-[#f1f1f5]">
              Compute for the work <span className="text-[var(--volcano-bright)]">ahead.</span>
            </h1>
            <p className="mt-7 max-w-[485px] text-[15px] leading-7 text-[#9697a3] sm:text-base">
              Find the right GPU, CPU, or machine for your next workload. Transparent hourly pricing, useful specs, and no infrastructure maze.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/marketplace" className="group flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-[13px] font-medium text-white transition hover:bg-[var(--volcano-bright)]">
                Explore the marketplace
                <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link href="/earn" className="flex items-center gap-2 rounded-full border border-white/15 px-5 py-3 text-[13px] text-[#d2d2d8] transition hover:border-white/30 hover:bg-white/5">
                Earn with your hardware
                <ArrowUpRight size={14} />
              </Link>
            </div>
            <div className="mt-11 flex flex-wrap gap-x-7 gap-y-3 text-[11px] text-[#72737e]">
              <span className="flex items-center gap-2"><ShieldCheck size={14} className="text-[var(--volcano-bright)]" /> Transparent pricing</span>
              <span className="flex items-center gap-2"><Zap size={14} className="text-[var(--volcano-bright)]" /> Built for fast starts</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[510px] lg:pt-4">
            <div className="absolute -inset-8 rounded-full bg-[var(--volcano)]/10 blur-3xl" />
            <div className="relative grid gap-3 sm:gap-4">
              <PreviewCard title="Reserved compute" label="Reserved GPU clusters" icon="cube" />
              <PreviewCard title="On-demand compute" label="On-demand GPU instances" icon="stack" />
            </div>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-white/10 bg-[#171820] px-4 py-3 text-[11px] text-[#858691]">
              <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> 12 machines available now</span>
              <Link href="/marketplace" className="text-white transition hover:text-[var(--volcano-bright)]">Browse all <ArrowRight size={13} className="ml-1 inline" /></Link>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#0c0d12] px-6 py-20 sm:px-10 lg:px-12 lg:py-28">
        <div className="mx-auto max-w-[1240px]">
          <div className="flex flex-col justify-between gap-6 border-b border-white/10 pb-8 sm:flex-row sm:items-end">
            <div>
              <p className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">Start with what you need</p>
              <h2 className="display-font max-w-[500px] text-4xl font-medium leading-[1.05] text-white sm:text-5xl">The marketplace, without the guesswork.</h2>
            </div>
            <Link href="/marketplace" className="group flex items-center gap-2 text-sm text-[#a6a7b1] transition hover:text-white">View marketplace <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></Link>
          </div>

          <div className="grid gap-3 pt-5 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-3xl border border-white/10 bg-[#15161d] p-5 sm:p-7">
              <div className="mb-8 flex items-start justify-between">
                <div>
                  <div className="mb-2 flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-[#737580]"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live from the network</div>
                  <h3 className="text-2xl font-medium tracking-tight text-white">Online right now</h3>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-[#93949e]">Sort: Recommended</div>
              </div>
              <div className="divide-y divide-white/10">
                {featuredHosts.length === 0 ? (
                  <div className="py-6 text-sm leading-6 text-[#858691]">No machines are online right now. <Link href="/marketplace" className="text-[var(--volcano-bright)] hover:underline">Open the marketplace</Link> to see the latest list.</div>
                ) : null}
                {featuredHosts.map((host) => {
                  const rate = host.rates ? (host.gpuAvailable && host.hardware?.gpuName ? host.rates.gpuPerHour : host.rates.cpuPerHour) : null;
                  return (
                    <Link href={`/marketplace/machines/${host.id}`} key={host.id} className="group grid gap-4 py-4 first:pt-0 last:pb-0 sm:grid-cols-[1fr_auto] sm:items-center">
                      <div className="flex items-center gap-3">
                        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[var(--volcano)] to-[var(--volcano-muted)]"><Cpu size={18} className="text-white/80" /></div>
                        <div>
                          <div className="text-sm font-medium text-white group-hover:text-[var(--volcano-bright)]">{hostTitle(host)}</div>
                          <div className="mt-1 text-xs text-[#777984]">{host.tier === "verified" ? "Verified" : "Community"} host</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-8 sm:block sm:text-right">
                        <span className="text-[11px] text-emerald-400">{HOST_STATUS_LABEL[host.status]}</span>
                        <div className="mt-1 text-sm text-white">{rate === null ? "—" : `$${rate.toFixed(2)}`}<span className="text-xs text-[#777984]"> / hr</span></div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <div className="rounded-3xl border border-white/10 bg-[#1a1b23] p-6">
                <div className="mb-8 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--volcano)]/15 text-[var(--volcano-bright)]"><Gauge size={19} /></div>
                <h3 className="text-lg font-medium text-white">Compare what matters</h3>
                <p className="mt-2 max-w-[270px] text-sm leading-6 text-[#858691]">Price, memory, region, and availability in one clean view.</p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-[#1a1b23] p-6">
                <div className="mb-8 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--volcano)]/15 text-[var(--volcano-bright)]"><Layers3 size={19} /></div>
                <h3 className="text-lg font-medium text-white">Make the next move</h3>
                <p className="mt-2 max-w-[270px] text-sm leading-6 text-[#858691]">Save a machine for later, then run a job on it when you need it.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#12131a] px-6 py-20 sm:px-10 lg:px-12 lg:py-24">
        <div className="mx-auto grid max-w-[1240px] gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:items-end">
          <div>
            <p className="mb-3 text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">One platform, many workloads</p>
            <h2 className="display-font text-4xl font-medium leading-[1.04] text-white sm:text-5xl">Built for the way compute actually gets used.</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["AI & machine learning", "Train, fine-tune, and run inference without overbuying hardware.", Sparkles],
              ["3D & creative work", "Spin up the right graphics horsepower for your next render.", Layers3],
              ["Simulation & research", "Move demanding experiments forward with flexible capacity.", Server],
              ["Development", "Use clean, predictable compute for builds, tests, and services.", Cpu],
            ].map(([title, description, Icon]) => {
              const FeatureIcon = Icon as typeof Sparkles;
              return <div key={title as string} className="rounded-2xl border border-white/10 bg-[#181920] p-5 transition hover:border-[var(--volcano)]/60">
                <FeatureIcon size={18} className="mb-8 text-[var(--volcano)]" />
                <h3 className="text-sm font-medium text-white">{title as string}</h3>
                <p className="mt-2 text-xs leading-5 text-[#81828d]">{description as string}</p>
              </div>;
            })}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[var(--volcano)] px-6 py-20 sm:px-10 lg:px-12 lg:py-24">
        <div className="absolute -right-10 -top-24 h-80 w-80 rounded-full border-[40px] border-white/10" />
        <div className="relative mx-auto flex max-w-[1240px] flex-col items-start justify-between gap-8 sm:flex-row sm:items-end">
          <div className="max-w-[600px]">
            <p className="mb-4 text-[10px] uppercase tracking-[0.18em] text-white/65">Have compute to spare?</p>
            <h2 className="display-font text-4xl font-medium leading-[1.02] text-white sm:text-6xl">Put your hardware to work.</h2>
            <p className="mt-5 max-w-[480px] text-sm leading-6 text-white/70">Volcore is building a better way to share capacity. Join the provider waitlist and help shape what comes next.</p>
          </div>
          <Link href="/earn" className="group flex shrink-0 items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-medium text-[var(--volcano)] transition hover:bg-[var(--volcano)]/10">Learn about earning <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></Link>
        </div>
      </section>

      <footer className="bg-[#0c0d12] px-6 py-10 sm:px-10 lg:px-12">
        <div className="mx-auto flex max-w-[1240px] flex-col justify-between gap-8 border-t border-white/10 pt-8 sm:flex-row">
          <div>
            <div className="flex items-center gap-2.5"><span className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[11px] font-black tracking-[-0.15em] text-[#161721]">V/</span><span className="text-sm font-semibold text-white">Volcore</span></div>
            <p className="mt-3 text-xs text-[#696a75]">Compute, on demand.</p>
          </div>
          <div className="grid grid-cols-2 gap-x-12 gap-y-3 text-xs text-[#777984] sm:flex sm:gap-7">
             <Link href="/marketplace" className="hover:text-white">Marketplace</Link>
             <Link href="/developers" className="hover:text-white">Developers</Link>
             <Link href="/download" className="hover:text-white">Download</Link>
             <Link href="/pricing" className="hover:text-white">Pricing</Link>
             <Link href="/security" className="hover:text-white">Security</Link>
             <Link href="/about" className="hover:text-white">About</Link>
          </div>
          <span className="text-xs text-[#555660]">© 2026 Volcore</span>
        </div>
      </footer>
    </div>
  );
}
