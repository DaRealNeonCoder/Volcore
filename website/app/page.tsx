import type { Metadata } from "next";
import Link from "next/link";
import { Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { JobJourney } from "@/components/job-journey";
import "./job-journey.css";

const display = Inter_Tight({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-jj-display" });
const body = Inter({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-jj-body" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-jj-mono" });

export const metadata: Metadata = {
  title: "Volcore — Your GPU sleeps when you do",
  description: "Volcore rents out your idle GPU. Every job is signed, checked at five gates, and run in a sealed sandbox that forgets everything when it ends.",
};

export default function HomePage() {
  return (
    <div className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <main>
        <JobJourney />
      </main>

      <footer className="bg-[#0c0d12] px-6 py-10 sm:px-10 lg:px-12">
        <div className="mx-auto flex max-w-[1240px] flex-col justify-between gap-8 border-t border-white/10 pt-8 sm:flex-row">
          <div>
            <div className="flex items-center gap-2.5"><span className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[11px] font-black tracking-[-0.15em] text-[#161721]">V/</span><span className="text-sm font-semibold text-white">Volcore</span></div>
            <p className="mt-3 text-xs text-[#696a75]">Compute for the work ahead.</p>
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
