"use client";

import Link from "next/link";
import { ArrowLeft, CircleUserRound, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setIsSigningIn(true);
    setError(null);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: new URLSearchParams(window.location.search).get("next") === "/swarm/manage" ? "/swarm/manage" : "/dashboard",
      });

      if (result.error) {
        setError(result.error.message ?? "Google sign-in could not be started.");
        setIsSigningIn(false);
      }
    } catch {
      setError("Google sign-in could not be reached. Please try again.");
      setIsSigningIn(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#0c0d12] px-6 py-28">
      <div className="w-full max-w-[420px] rounded-3xl border border-white/10 bg-[#15161d] p-7 sm:p-9">
        <Link href="/" className="inline-flex items-center gap-2 text-xs text-[#858691] hover:text-white">
          <ArrowLeft size={14} /> Back home
        </Link>
        <div className="mt-10 grid h-12 w-12 place-items-center rounded-2xl bg-[var(--volcano)]/15 text-[var(--volcano-bright)]">
          <CircleUserRound size={22} />
        </div>
        <h1 className="display-font mt-6 text-4xl font-medium sm:text-5xl text-white">Welcome to Volcore.</h1>
        <p className="mt-3 text-sm leading-6 text-[#858691]">Sign in to save machines, manage reservations, and access your Volcore workspace.</p>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSigningIn}
          className="mt-8 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-medium text-[#171821] transition hover:bg-white/90 disabled:cursor-wait disabled:opacity-60"
        >
          {isSigningIn ? <LoaderCircle size={17} className="animate-spin" /> : null}
          {isSigningIn ? "Connecting to Google…" : "Continue with Google"}
        </button>

        {error ? <p role="alert" className="mt-4 rounded-xl border border-red-300/20 bg-red-300/5 px-4 py-3 text-xs leading-5 text-red-100">{error}</p> : null}

        <Link href="/marketplace" className="mt-5 block text-center text-xs text-[var(--volcano-bright)] hover:text-white">
          Continue browsing the marketplace
        </Link>
      </div>
    </main>
  );
}
