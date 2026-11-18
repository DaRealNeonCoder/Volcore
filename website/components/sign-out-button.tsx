"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      await authClient.signOut();
      router.push("/");
      router.refresh();
    } catch {
      setError("Sign-out did not finish. Try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => void signOut()}
        disabled={busy}
        className="rounded-full border border-white/15 px-4 py-2 text-xs text-[#d7d7dd] transition hover:bg-white/5 hover:text-white disabled:opacity-60"
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
      {error ? <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p> : null}
    </div>
  );
}
