"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bookmark } from "lucide-react";
import { HOST_STATUS_LABEL, hostSpecLine, hostTitle, renterApi, type FavoriteHost } from "@/lib/renter-api";

/** Saved machines with live status. Removing one updates the list on the server. */
export function FavoriteList({ favorites }: { favorites: FavoriteHost[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(providerId: string) {
    setBusy(providerId);
    setError(null);
    try {
      await renterApi(`/api/renter/favorites/${encodeURIComponent(providerId)}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The machine could not be removed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {error ? <p role="alert" className="mb-4 text-xs text-rose-300">{error}</p> : null}
      <ul className="grid gap-3 md:grid-cols-2">
        {favorites.map(({ providerId, host, savedAt }) => (
          <li key={providerId} className="rounded-2xl border border-white/10 bg-[#15161d] p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="truncate text-base font-medium text-white">{hostTitle(host)}</p>
                <p className="mt-1 text-xs text-[#858691]">{hostSpecLine(host)}</p>
              </div>
              <button
                type="button"
                onClick={() => void remove(providerId)}
                disabled={busy === providerId}
                aria-label={`Remove ${hostTitle(host)} from favorites`}
                className="shrink-0 rounded-lg p-2 text-[var(--volcano-bright)] transition hover:bg-white/5 disabled:opacity-60"
              >
                <Bookmark size={16} fill="currentColor" />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className={host.status === "offline" ? "text-[#858691]" : "text-emerald-300"}>{HOST_STATUS_LABEL[host.status]}</span>
              <span className="text-[#666772]">Saved {new Date(savedAt).toLocaleDateString()}</span>
            </div>
            <div className="mt-4 flex gap-2">
              <Link
                href={`/dashboard/compute?provider=${encodeURIComponent(providerId)}`}
                className="rounded-full bg-[var(--volcano)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--volcano-bright)]"
              >
                Run a job here
              </Link>
              <Link href="/marketplace" className="rounded-full border border-white/10 px-4 py-2 text-xs text-[#b8b8c2] hover:bg-white/5 hover:text-white">
                Marketplace
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
