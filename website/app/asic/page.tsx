import type { Metadata } from "next";
import { ArrowUpRight, Cpu, Layers, ShieldCheck, Wrench, Zap } from "lucide-react";
import { PageFooter } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "NeonSilicon | Volcore",
  description:
    "NeonSilicon: a from-scratch SystemVerilog hardware accelerator for gpt-oss-20b, built with open-source EDA tools.",
};

const REPO_URL = "https://github.com/DaRealNeonCoder/NeonSilicon";

const toolchain = [
  {
    name: "OSS CAD Suite",
    role: "RTL, sim & formal",
    detail: "Yosys, nextpnr, Verilator, Icarus Verilog, and SymbiYosys (Bitwuzla, Boolector, Yices, Z3) with cocotb and pytest.",
  },
  {
    name: "LibreLane 3.0.17",
    role: "RTL-to-GDSII",
    detail: "Pinned OpenROAD, OpenSTA, Yosys, Magic, KLayout, and Netgen for P&R, 9-corner timing signoff, DRC, LVS, and antenna checks.",
  },
  {
    name: "SKY130 & ASAP7",
    role: "PDKs",
    detail: "Hardened SKY130 HD GDS signoff at 50 MHz, plus ASAP7 (7 nm FinFET) benchmarks for high-frequency studies.",
  },
  {
    name: "Triton / CUDA Emulator",
    role: "Golden contract",
    detail: "GPU and CPU emulator verifying full 24-layer openai/gpt-oss-20b inference across 50k adversarial FMA corners.",
  },
];

const architectures = [
  {
    tag: "Single-stream",
    name: "NeonBolt",
    summary:
      "Ultra-low-latency ASIC architecture aimed at single-stream decode of the MXFP4 mixture-of-experts transformer.",
    points: [
      "Wide MXFP4 × INT8 GEMV arrays for minimal token latency",
      "16-lane SIMD vector units (RMSNorm, SwiGLU, RoPE, FP32 add)",
      "ASAP7 7 nm benchmarks + 5 nm tok/s & tok/s/W simulator",
    ],
  },
  {
    tag: "Batched serving",
    name: "NeonGrid",
    summary:
      "64- and 128-tile concurrent serving fabric for high-throughput batched inference over striped HBM or all-SRAM banks.",
    points: [
      "4-stack HBM ping-pong DMA with bank replay & multicast",
      "Clustered 8-head KV SRAM with lockstep GQA flow control",
      "All-SRAM variant scales to 128/256 resident tiles",
    ],
  },
];

const stats = [
  { value: "$0", label: "Tooling budget · open-source only" },
  { value: "96/96", label: "MoE Top-4 overlap in 24L emulation" },
  { value: "1.41 GHz", label: "mxdot_wide_array on ASAP7 7 nm" },
];

function SiliconDiagram() {
  const tiles = Array.from({ length: 16 }, (_, i) => i);
  return (
    <div className="relative rounded-2xl border border-white/10 bg-[#15161d] p-5 shadow-2xl shadow-black/40">
      <div className="mb-4 flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.08em] text-[#92939f]">
        <span>NeonGrid · Tile fabric</span>
        <span className="text-[var(--volcano-bright)]">MXFP4 × INT8</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {tiles.map((idx) => {
          const hot = idx === 5 || idx === 6 || idx === 9 || idx === 10;
          return (
            <div
              key={idx}
              className={`rounded-lg border px-2 py-3 text-center font-mono text-[10px] ${
                hot
                  ? "border-[var(--volcano)]/60 bg-[var(--volcano)]/15 text-white"
                  : "border-white/10 bg-[#0c0d12] text-[#777984]"
              }`}
            >
              T{idx.toString().padStart(2, "0")}
            </div>
          );
        })}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 font-mono text-[11px]">
        <div className="rounded-lg border border-white/10 bg-[#0c0d12] px-3 py-2 text-[#92939f]">
          HBM3E DMA · <span className="text-white">4× striped</span>
        </div>
        <div className="rounded-lg border border-white/10 bg-[#0c0d12] px-3 py-2 text-[#92939f]">
          KV SRAM · <span className="text-white">8-head GQA</span>
        </div>
      </div>
    </div>
  );
}

export default function AsicPage() {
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
              Hardware & Silicon
            </p>
            <h1 className="text-5xl font-extrabold leading-[0.95] tracking-[-0.045em] text-white sm:text-6xl lg:text-7xl">
              From-scratch silicon for{" "}
              <span
                className="text-white"
                style={{
                  color: "#f3f4f7",
                  background: "linear-gradient(rgba(232, 93, 58, 0.45), rgba(232, 93, 58, 0.45)) no-repeat 0 86% / 100% 26%",
                  padding: "0 0.06em",
                  borderRadius: "0.04em",
                }}
              >
                gpt-oss-20b
              </span>.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#92939f] sm:text-lg">
              <strong className="font-semibold text-white">NeonSilicon</strong> is a SystemVerilog accelerator for MXFP4 mixture-of-experts inference—verified bit-exact against golden models and taken from RTL to GDS with open-source tools only.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-bold text-[#0c0d12] transition hover:bg-[var(--volcano-bright)]"
              >
                View on GitHub
                <ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
              <span className="rounded-full border border-white/15 px-4 py-2.5 font-mono text-xs text-[#b8b8c2]">
                NeonBolt · NeonGrid · more planned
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

          <SiliconDiagram />
        </div>
      </section>

      <section className="px-6 py-16 sm:px-10 lg:px-12">
        <div className="mx-auto max-w-[1240px] space-y-16">
          {/* Bolt & Grid */}
          <div>
            <p className="mb-6 flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--volcano-bright)]">
              <Zap size={13} />
              <span>5 nm ASIC Roadmap</span>
            </p>
            <div className="grid gap-6 lg:grid-cols-2">
              {architectures.map((arch) => (
                <article key={arch.name} className="rounded-2xl border border-white/10 bg-[#15161d] p-7">
                  <div className="flex items-center justify-between gap-4">
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[#b8b8c2]">
                      {arch.tag}
                    </span>
                    <Cpu size={18} className="text-[var(--volcano-bright)]" />
                  </div>
                  <h2 className="mt-5 text-2xl font-bold tracking-tight text-white">{arch.name}</h2>
                  <p className="mt-2.5 text-sm leading-6 text-[#92939f]">{arch.summary}</p>
                  <ul className="mt-5 space-y-2 text-sm text-[#c7c8d2]">
                    {arch.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--volcano)]" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>

          {/* Open-source toolchain */}
          <div>
            <p className="mb-6 flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--volcano-bright)]">
              <Wrench size={13} />
              <span>Open-Source Toolchain</span>
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              {toolchain.map((tool) => (
                <div key={tool.name} className="rounded-2xl border border-white/10 bg-[#15161d] p-6">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-white">{tool.name}</h3>
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#777984]">{tool.role}</span>
                  </div>
                  <p className="mt-2.5 text-sm leading-6 text-[#92939f]">{tool.detail}</p>
                </div>
              ))}
            </div>
          </div>

          {/* More planned */}
          <div className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-[#111217] p-7 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--volcano-bright)]">
                <Layers size={13} />
                <span>More Planned</span>
              </p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-white">
                Expanding beyond the first gpt-oss-20b blocks
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#92939f]">
                More hardened blocks, deeper formal proofs, automated Pareto frontier studies, and larger NeonBolt & NeonGrid configurations are on the roadmap.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 font-mono text-xs text-[#c7c8d2]">
              <ShieldCheck size={14} className="text-[var(--volcano-bright)]" />
              <span>Bit-exact & formally verified</span>
            </div>
          </div>
        </div>
      </section>

      <PageFooter />
    </main>
  );
}
