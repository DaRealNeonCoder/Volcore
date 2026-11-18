import Link from "next/link";
import { redirect } from "next/navigation";
import { FavoriteList } from "@/components/renter-favorites";
import { RenterShell, WorkspaceNotice } from "@/components/renter-shell";
import type { FavoriteHost } from "@/lib/renter-api";
import { currentRenterId, loadRenter } from "@/lib/volcore-server";

export const dynamic = "force-dynamic";

export default async function FavoritesPage() {
  const renterId = await currentRenterId();
  if (!renterId) redirect("/login");

  const { data, error } = await loadRenter<FavoriteHost[]>(renterId, "/favorites");
  const favorites = data ?? [];

  return (
    <RenterShell current="/dashboard/favorites" title="Favorites.">
      {error ? <WorkspaceNotice>{error}</WorkspaceNotice> : null}
      {data && favorites.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#15161d] p-8 text-center">
          <p className="text-base font-medium text-white">No saved machines yet.</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#858691]">Use the bookmark on a marketplace card to keep a machine here. Favorites follow your account, not this browser.</p>
          <Link href="/marketplace" className="mt-5 inline-flex rounded-full bg-[var(--volcano)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--volcano-bright)]">Browse machines</Link>
        </div>
      ) : null}
      {favorites.length > 0 ? <FavoriteList favorites={favorites} /> : null}
    </RenterShell>
  );
}
