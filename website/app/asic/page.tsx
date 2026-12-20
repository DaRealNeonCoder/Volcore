import type { Metadata } from "next";
import { ArrowUpRight, Cpu, Layers, ShieldCheck, Wrench, Zap } from "lucide-react";
import { PageFooter, PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "ASIC | Volcore",
  description:
    "NeonSilicon: a from-scratch SystemVerilog hardware accelerator for gpt-oss-20b, built with open-source EDA tools.",
};

const REPO_URL = "https://github.com/DaRealNeonCoder/NeonSilicon";

const toolchain = [
  {
    name: "OSS CAD Suite",
    role: "RTL, sim & formal",
    detail: "Yosys, nextpnr, Verilator, Icarus Verilog, and SymbiYosys (with Bitwuzla, Boolector, Yices, and Z3) plus cocotb and pytest.",
  },
  {
    name: "LibreLane 3.0.17",
    role: "RTL-to-GDSII flow",
    detail: "Pinned OpenROAD, OpenSTA, Yosys, Magic, KLayout, and Netgen for place-and-route, timing signoff, DRC, LVS, and antenna checks.",
  },
  {
    name: "SKY130 & ASAP7 PDKs",
    role: "Physical targets",
    detail: "SKY130 HD for hardened GDS signoff across 9 corners at 50 MHz, plus ASAP7 (7 nm FinFET) benchmarks for high-frequency studies.",
  },
  {
    name: "Triton / CUDA Emulator",
    role: "Bit-exact contract",
    detail: "GPU and CPU hardware-contract emulator verifying full 24-layer openai/gpt-oss-20b inference against 50k adversarial FMA corners.",
  },
];

const architectures = [
  {
    tag: "Single-stream",
    name: "NeonBolt",
    summary:
      "Ultra-low-latency ASIC architecture aimed at single-stream decode of the MXFP4 mixture-of-experts transformer.",
    points: [
      "Targets minimal token-to-token latency with wide MXFP4 × INT8 GEMV arrays",
      "Pairs with 16-lane SIMD vector units (RMSNorm, SwiGLU, RoPE, FP32 residual add)",
      "Benchmarked on ASAP7 7 nm FinFET with a 5 nm tok/s & tok/s/W simulator",
    ],
  },
  {
    tag: "Batched serving",
    name: "NeonGrid",
    summary:
      "64- and 128-tile concurrent serving fabric designed for high-throughput batched inference over striped HBM or all-SRAM banks.",
    points: [
      "4-stack HBM ping-pong DMA with bank replay, striped AXI reads, and multicast",
      "Clustered 8-head KV SRAM with lockstep GQA valid/ready flow control",
      "All-SRAM variant scales to 128/256 tiles with resident weight and KV banks",
    ],
  },
];

const highlights = [
  { label: "Target model", value: "gpt-oss-20b", note: "24-layer MXFP4 MoE" },
  { label: "Tooling budget", value: "$0", note: "100% open-source flow" },
  { label: "24L MoE Top-4", value: "96/96", note: "100% overlap in emulation" },
  { label: "ASAP7 mxdot_wide", value: "1.41 GHz", note: "512 weights/cycle" },
];

export default function AsicPage() {
  return (
    <main className="min-h-screen bg-[#0c0d12] text-[#f3f4f7]">
      <PageIntro
        eyebrow="Hardware & Silicon"
        title="NeonSilicon ASIC."
        description="A from-scratch SystemVerilog hardware accelerator for the gpt-oss-20b MXFP4 mixture-of-experts transformer—verified bit-exact against golden models and taken from RTL to GDS with free, open-source tools only."
      />

      <section className="px-6 py-16 sm:px-10 lg:px-12">
        <div className="mx-auto max-w-[1240px] space-y-16">
          {/* Primary CTA + metrics */}
          <div className="flex flex-col justify-between gap-8 border-b border-white/10 pb-12 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="text-sm leading-7 text-[#9798a4]">
                No HLS, no vendor IP, no SoC generators. Every block—from <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-white">e2m1_mul</code> and{" "}
                <code className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-white">mxdot_wide_array</code> to SDRAM/HBM DMA, KV caches, and the 24-layer sequencer—is written from scratch and checked against independent Python golden models.
              </p>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group mt-6 inline-flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--volcano-bright)]"
              >
                View NeonSilicon on GitHub
                <ArrowUpRight size={15} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </a>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:w-[540px] lg:grid-cols-2">
              {highlights.map((item) => (
                <div key={item.label} className="rounded-2xl border border-white/10 bg-[#15161d] p-4">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-[#777984]">{item.label}</p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-white">{item.value}</p>
                  <p className="mt-1 text-xs text-[#9798a4]">{item.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Architectures: Bolt & Grid */}
          <div>
            <div className="mb-8 flex items-center gap-2.5 text-xs uppercase tracking-[0.2em] text-[var(--volcano-bright)]">
              <Zap size={14} />
              <span>5 nm ASIC Roadmap</span>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              {architectures.map((arch) => (
                <article key={arch.name} className="rounded-3xl border border-white/10 bg-[#15161d] p-7">
                  <div className="flex items-center justify-between gap-4">
                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-[#b8b8c2]">
                      {arch.tag}
                    </span>
                    <Cpu size={18} className="text-[var(--volcano-bright)]" />
                  </div>
                  <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white">{arch.name}</h2>
                  <p className="mt-3 text-sm leading-6 text-[#9798a4]">{arch.summary}</p>
                  <ul className="mt-5 space-y-2.5 text-sm text-[#c7c8d2]">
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

          {/* Toolchain */}
          <div>
            <div className="mb-8 flex items-center gap-2.5 text-xs uppercase tracking-[0.2em] text-[var(--volcano-bright)]">
              <Wrench size={14} />
              <span>Open-Source Toolchain</span>
            </div>
            <div className="grid gap-5 md:grid-cols-2">
              {toolchain.map((tool) => (
                <div key={tool.name} className="rounded-2xl border border-white/10 bg-[#15161d] p-6">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-lg font-medium text-white">{tool.name}</h3>
                    <span className="text-[11px] uppercase tracking-[0.14em] text-[#777984]">{tool.role}</span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-[#9798a4]">{tool.detail}</p>
                </div>
              ))}
            </div>
          </div>

          {/* More planned */}
          <div className="rounded-3xl border border-white/10 bg-[#111217] p-8">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-[var(--volcano-bright)]">
                  <Layers size={14} />
                  <span>More Planned</span>
                </div>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white">
                  Beyond the first gpt-oss-20b blocks
                </h2>
                <p className="mt-3 text-sm leading-6 text-[#9798a4]">
                  NeonSilicon is actively expanding with more hardened blocks, deeper formal proofs, automated Pareto frontier & regression studies, and larger NeonBolt and NeonGrid configurations.
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs text-[#c7c8d2]">
                <ShieldCheck size={14} className="text-[var(--volcano-bright)]" />
                <span>Bit-exact & formally verified</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <PageFooter />
    </main>
  );
}
