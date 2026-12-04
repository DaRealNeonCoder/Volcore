"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ArrowUpRight, CircleUserRound, LogOut, ChevronDown } from "lucide-react";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

const navItems = [
  ["Marketplace", "/marketplace"],
  ["How it works", "/how-it-works"],
  ["Earn with hardware", "/earn"],
  ["Developers", "/developers"],
  ["Download", "/download"],
];

export function SiteHeader() {
  const path = usePathname();
  return path === "/swarm" || path === "/swarm/manage" ? null : <ComputeHeader />;
}

function ComputeHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { data: session } = authClient.useSession();

  return (
    <header className="absolute inset-x-0 top-0 z-50 px-4 pt-4 sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between rounded-full border border-white/10 bg-[#191a22]/90 px-4 py-2.5 shadow-2xl shadow-black/20 backdrop-blur-xl sm:px-5">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => { setMenuOpen(false); setAccountOpen(false); }}>
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-white text-[#161721]">
            <span className="text-[11px] font-black tracking-[-0.15em]">V/</span>
          </span>
          <span className="text-sm font-semibold tracking-tight text-white">Volcore</span>
        </Link>

        <nav className="hidden items-center gap-7 text-[12px] text-[#aaaab4] lg:flex">
          {navItems.map(([label, href]) => (
            <Link key={href} href={href} className="transition-colors hover:text-white">
              {label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 sm:flex">
          {session?.user ? (
            <div className="relative">
              <button
                type="button"
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-full bg-[var(--volcano)] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-[var(--volcano-bright)]"
                onClick={() => setAccountOpen((v) => !v)}
              >
                <CircleUserRound size={13} />
                {session.user.name || session.user.email}
                <ChevronDown size={11} className={`transition-transform ${accountOpen ? "rotate-180" : ""}`} />
              </button>
              {accountOpen && (
                <div role="menu" className="absolute right-0 mt-2 w-48 rounded-xl border border-white/10 bg-[#15161d] py-2 shadow-2xl z-50">
                  <Link
                    href="/dashboard"
                    role="menuitem"
                    className="flex items-center gap-2 px-3 py-2 text-sm text-white hover:bg-white/5"
                    onClick={() => setAccountOpen(false)}
                  >
                    <CircleUserRound size={15} /> Dashboard
                  </Link>
                  <Link
                    href="/provider"
                    role="menuitem"
                    className="flex items-center gap-2 px-3 py-2 text-sm text-white hover:bg-white/5"
                    onClick={() => setAccountOpen(false)}
                  >
                    <CircleUserRound size={15} /> Provider
                  </Link>
                  <hr className="my-2 border-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      await authClient.signOut();
                      setAccountOpen(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-sm text-red-300 hover:bg-white/5"
                  >
                    <LogOut size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link href="/login" className="hidden px-3 py-2 text-[12px] text-[#b8b8c2] transition-colors hover:text-white md:block">
              Sign in
            </Link>
          )}
          <Link href="/marketplace" className="group flex items-center gap-2 rounded-full bg-[var(--volcano)] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-[var(--volcano-bright)]">
            Explore compute
            <ArrowUpRight size={13} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </Link>
        </div>

        <button type="button" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)} className="rounded-full p-2 text-white sm:hidden">
          {menuOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
      </div>

      {menuOpen && (
        <div className="mx-auto mt-2 max-w-[1240px] rounded-3xl border border-white/10 bg-[#191a22] p-4 shadow-2xl sm:hidden">
          <nav className="grid gap-1">
            {navItems.map(([label, href]) => (
              <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="rounded-xl px-3 py-3 text-sm text-[#b8b8c2] hover:bg-white/5 hover:text-white">
                {label}
              </Link>
            ))}
          </nav>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
            {session?.user ? (
              <>
                <Link href="/dashboard" onClick={() => setMenuOpen(false)} className="flex items-center justify-center gap-2 rounded-xl bg-[var(--volcano)] px-3 py-3 text-sm font-medium text-white">
                  <CircleUserRound size={16} /> Dashboard
                </Link>
                <Link href="/provider" onClick={() => setMenuOpen(false)} className="flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-3 text-sm text-white hover:bg-white/5">
                  <CircleUserRound size={16} /> Provider
                </Link>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setMenuOpen(false)} className="flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-3 text-sm text-white">
                  <CircleUserRound size={16} /> Sign in
                </Link>
                <Link href="/marketplace" onClick={() => setMenuOpen(false)} className="flex items-center justify-center rounded-xl bg-[var(--volcano)] px-3 py-3 text-sm font-medium text-white">
                  Explore
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
