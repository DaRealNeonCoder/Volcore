import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { VolcoreIcon } from "@/components/volcore-icon";

type PageIntroProps = {
  eyebrow: string;
  title: string;
  description: string;
  action?: { label: string; href: string };
};

export function PageIntro({ eyebrow, title, description, action }: PageIntroProps) {
  return (
    <section
      className="relative overflow-hidden border-b border-white/10 bg-[#0c0d12] px-6 pb-16 pt-32 sm:px-10 lg:px-12 lg:pb-20"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 55% 55% at 82% 45%, rgba(232, 93, 58, 0.12), transparent 70%)",
      }}
    >
      <div className="grid-fade pointer-events-none absolute inset-0 opacity-45" />
      <div className="relative mx-auto max-w-[1240px]">
        <p className="mb-5 flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.08em] text-[var(--volcano)]">
          <span className="inline-block h-[2px] w-7 bg-[var(--volcano)]" aria-hidden="true" />
          {eyebrow}
        </p>
        <div className="max-w-3xl">
          <h1 className="text-5xl font-extrabold leading-[0.95] tracking-[-0.045em] text-white sm:text-6xl lg:text-7xl">
            {title}
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-[#92939f] sm:text-lg">{description}</p>
          {action ? (
            <Link
              href={action.href}
              className="group mt-8 inline-flex items-center gap-2 rounded-full bg-[var(--volcano)] px-5 py-3 text-sm font-semibold text-[#0c0d12] transition hover:bg-[var(--volcano-bright)]"
            >
              {action.label}
              <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function PageFooter() {
  return (
    <footer className="border-t border-white/10 bg-[#0c0d12] px-6 py-10 sm:px-10 lg:px-12">
      <div className="mx-auto flex max-w-[1240px] flex-col justify-between gap-6 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <VolcoreIcon className="h-7 w-7 shrink-0" />
            <span className="text-sm font-semibold text-white">Volcore</span>
          </div>
          <p className="mt-3 text-xs text-[#696a75]">Compute, on demand.</p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-3 text-xs text-[#777984]">
          <Link href="/marketplace" className="hover:text-white">Marketplace</Link>
          <Link href="/swarm" className="hover:text-white">Agent fleet</Link>
          <Link href="/asic" className="hover:text-white">NeonSilicon</Link>
          <Link href="/openmed" className="hover:text-white">OpenMed</Link>
          <Link href="/developers" className="hover:text-white">API Reference</Link>
          <Link href="/download" className="hover:text-white">Download</Link>
          <Link href="/pricing" className="hover:text-white">Pricing</Link>
          <Link href="/security" className="hover:text-white">Security</Link>
          <Link href="/about" className="hover:text-white">About</Link>
        </div>
        <span className="text-xs text-[#555660]">© 2026 Volcore</span>
      </div>
    </footer>
  );
}
