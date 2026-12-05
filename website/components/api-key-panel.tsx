"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export function ApiKeyPanel() {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  async function generate() {
    setLoading(true);
    setError(null);
    setNeedsLogin(false);
    try {
      const res = await fetch("/api/developers/key", { method: "POST" });
      if (res.status === 401) {
        setNeedsLogin(true);
        return;
      }
      const data = (await res.json()) as { apiKey?: string; error?: string };
      if (!res.ok || !data.apiKey) {
        setError(data.error ?? "Could not generate an API key.");
        return;
      }
      setApiKey(data.apiKey);
    } catch {
      setError("Network error while generating API key.");
    } finally {
      setLoading(false);
    }
  }

  async function copyKey() {
    if (!apiKey) return;
    await navigator.clipboard.writeText(apiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-[#101117] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <KeyRound size={16} className="text-[var(--volcano-bright)]" />
          <span className="text-sm font-medium text-white">Your API key</span>
        </div>
        {!apiKey && !needsLogin && (
          <button
            type="button"
            onClick={generate}
            disabled={loading}
            className="rounded-xl bg-[var(--volcano-bright)] px-3.5 py-1.5 text-xs font-semibold text-black transition hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Generating..." : "Generate API key"}
          </button>
        )}
        {needsLogin && (
          <Link
            href="/login"
            className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
          >
            Sign in to get a key
          </Link>
        )}
      </div>

      {apiKey && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0c0d12] px-3 py-2">
          <code className="break-all font-mono text-xs text-[#86efac]">{apiKey}</code>
          <button
            type="button"
            onClick={copyKey}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/10"
          >
            {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
      <p className="mt-2.5 text-xs leading-5 text-[#858691]">
        Pass your key in the <code className="text-white">Authorization: Bearer &lt;key&gt;</code> header when calling renter endpoints from Node.js, Python, or curl.
      </p>
    </div>
  );
}
