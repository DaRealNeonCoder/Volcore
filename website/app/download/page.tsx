import { ArrowUpRight, Check, Download, Monitor, ShieldCheck } from "lucide-react";
import { PageFooter, PageIntro } from "@/components/page-intro";

const WINDOWS_RELEASES_URL = "https://github.com/DaRealNeonCoder/Volcore/releases/latest";

export default function DownloadPage() {
  return (
    <>
      <PageIntro
        eyebrow="Volcore Host"
        title="Bring compute closer to home."
        description="Download Volcore Host for Windows and prepare your machine to contribute spare compute to the Volcore marketplace."
      />

      <main className="bg-[#0c0d12] px-6 py-14 sm:px-10 lg:px-12 lg:py-20">
        <div className="mx-auto grid max-w-[1240px] gap-4 lg:grid-cols-[1.15fr_0.85fr]">
          <section className="relative overflow-hidden rounded-3xl border border-[var(--volcano)]/40 bg-[#2a1510] p-7 sm:p-10">
            <div className="absolute -right-24 -top-28 h-72 w-72 rounded-full border-[44px] border-white/10" />
            <div className="relative">
              <div className="mb-10 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[var(--volcano)]">
                <Monitor size={23} />
              </div>
              <p className="text-[10px] uppercase tracking-[0.18em] text-white/60">Available now</p>
              <h2 className="display-font mt-3 text-4xl font-medium leading-[1.03] text-white sm:text-5xl">Volcore Host for Windows</h2>
              <p className="mt-5 max-w-xl text-sm leading-6 text-white/70">
                The desktop host gives you a clear view of your connected resources, active jobs, earnings, and sharing controls.
              </p>
              <a
                href={WINDOWS_RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="group mt-8 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-medium text-[#171821] transition hover:bg-white/90"
              >
                <Download size={16} />
                Download for Windows
                <ArrowUpRight size={15} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </a>
              <p className="mt-4 text-xs text-white/45">You&apos;ll be taken to the latest Volcore Host release.</p>
            </div>
          </section>

          <section className="rounded-3xl border border-white/10 bg-[#15161d] p-7 sm:p-10">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[var(--volcano-bright)]">System details</p>
            <h2 className="mt-3 text-2xl font-medium text-white">Ready for your Windows machine.</h2>
            <div className="mt-8 divide-y divide-white/10">
              <div className="flex items-start gap-3 py-4 first:pt-0">
                <Monitor size={17} className="mt-0.5 shrink-0 text-[var(--volcano-bright)]" />
                <div>
                  <p className="text-sm font-medium text-white">Windows 10 or Windows 11</p>
                  <p className="mt-1 text-xs leading-5 text-[#858691]">Built for modern Windows desktops and laptops.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 py-4">
                <ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--volcano-bright)]" />
                <div>
                  <p className="text-sm font-medium text-white">x64 desktop build</p>
                  <p className="mt-1 text-xs leading-5 text-[#858691]">The current host release targets 64-bit Windows systems.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 py-4 last:pb-0">
                <Check size={17} className="mt-0.5 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-sm font-medium text-white">Verified hardware and sandboxed jobs</p>
                  <p className="mt-1 text-xs leading-5 text-[#858691]">Reads your machine&apos;s real hardware, runs marketplace workloads inside an isolated WSL2 sandbox, and supports Local AI for personal inference and swarm volunteering.</p>
                </div>
              </div>
            </div>
          </section>
        </div>

        <section id="local-ai" className="mx-auto mt-4 max-w-[1240px] scroll-mt-6 rounded-3xl border border-white/10 bg-[#15161d] p-6 sm:p-8">
          <h2 className="text-xl font-medium text-white">Volunteer a GPU for a swarm</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-[#b8b8c2]">
            <li>Open <strong>Local AI</strong> in Volcore Host and click <strong>Install llama.cpp runtime</strong> to install the tested Windows Vulkan build directly inside Volcore—no manual extraction or <code>PATH</code> setup needed. A custom or CUDA build on <code>PATH</code> also works. <a className="underline" href="https://github.com/ggml-org/llama.cpp/releases/tag/b12655">Tested runtime ↗</a></li>
            <li>Open Local AI in Volcore Host, choose your GPU, and pick a model. The host suggests a standard Qwen model that fits the memory free on that device. You can also use a single-file GGUF from Hugging Face or a file on your computer; Volcore does not review those.</li>
            <li>Choose Download and volunteer. The host checks the weights and runs the model locally. Stop local AI at any time to release your GPU.</li>
          </ol>
        </section>
        <div className="mx-auto mt-4 max-w-[1240px] rounded-3xl border border-white/10 bg-[#15161d] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-medium text-white">Looking for the source?</p>
              <p className="mt-1 text-sm text-[#858691]">Follow the project releases to see new builds and changelog notes.</p>
            </div>
            <a href={WINDOWS_RELEASES_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-[var(--volcano-bright)] transition hover:text-white">
              View releases <ArrowUpRight size={15} />
            </a>
          </div>
        </div>
      </main>
      <PageFooter />
    </>
  );
}
