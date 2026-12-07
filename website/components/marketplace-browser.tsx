"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bookmark, ChevronDown, Cpu, Filter, Gauge, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { authClient } from "@/lib/auth-client";
type ResourceCategory = "GPU" | "CPU" | "MODEL";

interface ProviderListing {
  id: string;
  name: string;
  category: ResourceCategory;
  chip: string;
  vram?: string;
  ram: string;
  storage: string;
  cores?: string;
  /** Per-hour price from the server's rates; null when the server did not send one. */
  price: number | null;
  priceUnit: "/ hr" | "/ 1M tok";
  priceSubtext?: string;
  modelId?: string;
  quant?: string | null;
  contextLength?: number;
  tier: string;
  availability: "Available" | "Limited";
  workload: string[];
  accent: string;
  description: string;
}

type MarketplaceBrowserProps = { initialCategory?: ResourceCategory };

function ListingCard({ listing, saved, onToggleSaved }: { listing: ProviderListing; saved: boolean; onToggleSaved: (id: string) => void }) {
  const isModel = listing.category === "MODEL";
  return (
    <article className="group rounded-2xl border border-white/10 bg-[#15161d] p-5 transition hover:-translate-y-0.5 hover:border-[var(--volcano)]/70 hover:bg-[#181a23]">
      <div className="flex items-start justify-between gap-4">
        <Link href={`/marketplace/machines/${encodeURIComponent(listing.id)}`} className="flex min-w-0 items-center gap-3">
          <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${listing.accent}`}>
            {isModel ? <Sparkles size={18} className="text-white/90" /> : <Cpu size={18} className="text-white/85" />}
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-base font-medium text-white group-hover:text-[var(--volcano-bright)]">{listing.name}</h3>
            <p className="mt-1 truncate text-xs text-[#777984]">{listing.chip}</p>
          </div>
        </Link>
        <button type="button" aria-pressed={saved} aria-label={`${saved ? "Remove" : "Save"} ${listing.name}`} onClick={() => onToggleSaved(listing.id)} className={`rounded-lg p-2 transition ${saved ? "bg-[var(--volcano)]/20 text-[var(--volcano-bright)]" : "text-[#71727d] hover:bg-white/5 hover:text-white"}`}><Bookmark size={16} fill={saved ? "currentColor" : "none"} /></button>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 border-y border-white/10 py-4 text-xs">
        {isModel ? (
          <>
            <div><span className="block text-[#696a75]">API Model ID</span><span className="mt-1 block truncate font-mono text-[#d7d7dd]">{listing.modelId}</span></div>
            <div><span className="block text-[#696a75]">Context</span><span className="mt-1 block text-[#d7d7dd]">{listing.contextLength ? `${listing.contextLength.toLocaleString()} tok` : "—"}</span></div>
            <div><span className="block text-[#696a75]">Quantization</span><span className="mt-1 block text-[#d7d7dd]">{listing.quant ?? "GGUF"}</span></div>
            <div><span className="block text-[#696a75]">Tier</span><span className="mt-1 block truncate text-[#d7d7dd]">{listing.tier}</span></div>
          </>
        ) : (
          <>
            <div><span className="block text-[#696a75]">{listing.category === "GPU" ? "VRAM" : "CPU"}</span><span className="mt-1 block text-[#d7d7dd]">{listing.vram ?? listing.cores ?? "—"}</span></div>
            <div><span className="block text-[#696a75]">System RAM</span><span className="mt-1 block text-[#d7d7dd]">{listing.ram}</span></div>
            <div><span className="block text-[#696a75]">Storage</span><span className="mt-1 block text-[#d7d7dd]">{listing.storage}</span></div>
            <div><span className="block text-[#696a75]">Tier</span><span className="mt-1 block truncate text-[#d7d7dd]">{listing.tier}</span></div>
          </>
        )}
      </div>
      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <span className="text-2xl font-medium tracking-tight text-white">{listing.price === null ? "—" : `$${listing.price.toFixed(2)}`}</span>
          <span className="text-xs text-[#777984]"> {listing.priceUnit}</span>
          {listing.priceSubtext ? <p className="mt-0.5 text-[11px] text-[#777984]">{listing.priceSubtext}</p> : null}
        </div>
        <div className="text-right">
          <span className={`text-xs uppercase tracking-[0.14em] ${listing.availability === "Available" ? "text-emerald-400" : "text-amber-300"}`}>{listing.availability}</span>
          <p className="mt-1 text-xs text-[#777984]">{isModel ? "OpenAI /v1 API" : "Live provider"}</p>
        </div>
      </div>
    </article>
  );
}

function ProviderToListings(provider: any): ProviderListing[] {
  const listings: ProviderListing[] = [];
  const hardware = provider.hardware;
  const round1 = (n: number) => Math.round(n * 10) / 10;

  if (provider.inference) {
    const inf = provider.inference;
    const hwLabel = hardware?.gpuName && hardware.gpuName !== "No GPU detected"
      ? hardware.gpuName
      : (hardware?.cpuName ?? "Local host");
    listings.push({
      id: provider.id,
      name: inf.displayName || inf.modelId,
      category: "MODEL",
      chip: `${hwLabel}${inf.quant ? ` · ${inf.quant}` : ""}`,
      ram: Number.isFinite(hardware?.ramTotalGb) ? `${round1(hardware.ramTotalGb)} GB` : "—",
      storage: Number.isFinite(hardware?.storageTotalGb) ? `${Math.round(hardware.storageTotalGb)} GB` : "—",
      price: typeof inf.pricing?.inputPerMillion === "number" ? inf.pricing.inputPerMillion : null,
      priceUnit: "/ 1M tok",
      priceSubtext: typeof inf.pricing?.outputPerMillion === "number"
        ? `in · $${inf.pricing.outputPerMillion.toFixed(2)} / 1M out`
        : undefined,
      modelId: inf.modelId,
      quant: inf.quant ?? null,
      contextLength: inf.contextLength,
      tier: provider.tier === "verified" ? "Verified" : "Community",
      availability: inf.available ? "Available" : "Limited",
      workload: ["OpenAI API", "Chat", "Agents"],
      accent: "from-violet-500 to-[var(--volcano)]",
      description: `OpenAI-compatible local model served by ${hwLabel}`,
    });
  }

  if (hardware && hardware.cpuName) {
    const isGpu = hardware.gpuName && hardware.gpuName !== "No GPU detected";
    const category: ResourceCategory = isGpu ? "GPU" : "CPU";
    const chip = isGpu ? hardware.gpuName : hardware.cpuName;
    const vram = Number.isFinite(hardware.gpuMemoryGb) && hardware.gpuMemoryGb > 0 ? `${round1(hardware.gpuMemoryGb)} GB` : undefined;
    const cores = hardware.cpuCores ? `${hardware.cpuCores} cores` : undefined;
    const ram = Number.isFinite(hardware.ramTotalGb) ? `${round1(hardware.ramTotalGb)} GB` : "—";
    const storage = Number.isFinite(hardware.storageTotalGb) ? `${Math.round(hardware.storageTotalGb)} GB` : "—";
    const rate = isGpu ? provider.rates?.gpuPerHour : provider.rates?.cpuPerHour;
    const price: number | null = typeof rate === "number" ? rate : null;

    listings.push({
      id: provider.id,
      name: `${isGpu ? hardware.gpuName : hardware.cpuName} (${provider.id.slice(0, 8)})`,
      category,
      chip,
      vram,
      ram,
      storage,
      cores,
      price,
      priceUnit: "/ hr",
      tier: provider.tier === "verified" ? "Verified" : "Community",
      availability: provider.status === "online" ? "Available" : "Limited",
      workload: isGpu ? ["Inference", "Training", "Rendering"] : ["Development", "Simulation"],
      accent: isGpu ? "from-[var(--volcano)] to-[var(--volcano-muted)]" : "from-[var(--volcano-bright)] to-[var(--volcano)]",
      description: `${isGpu ? "GPU" : "CPU"} compute from ${hardware.os} machine`,
    });
  }

  return listings;
}

export function MarketplaceBrowser({ initialCategory }: MarketplaceBrowserProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"ALL" | ResourceCategory>(initialCategory ?? "ALL");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("Recommended");
  const [showFilters, setShowFilters] = useState(false);
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // Saved machines belong to the account. Signed-out visitors can browse, but saving asks them to sign in.
  const { data: session } = authClient.useSession();
  const signedIn = Boolean(session?.user);
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!signedIn) {
      setSavedIds(new Set());
      return undefined;
    }
    let active = true;
    fetch("/api/renter/favorites", { cache: "no-store" })
      .then(async (response) => {
        if (!active || !response.ok) return;
        const list = (await response.json()) as { providerId: string }[];
        setSavedIds(new Set(list.map((favorite) => favorite.providerId)));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [signedIn]);

  async function toggleSaved(providerId: string) {
    if (!signedIn) {
      router.push("/login");
      return;
    }
    const wasSaved = savedIds.has(providerId);
    const flip = (ids: ReadonlySet<string>, add: boolean) => {
      const next = new Set(ids);
      if (add) next.add(providerId); else next.delete(providerId);
      return next;
    };
    setSavedIds((ids) => flip(ids, !wasSaved));
    try {
      const response = await fetch(`/api/renter/favorites/${encodeURIComponent(providerId)}`, { method: wasSaved ? "DELETE" : "PUT" });
      if (!response.ok) throw new Error(`Favorites request failed (${response.status})`);
    } catch {
      setSavedIds((ids) => flip(ids, wasSaved));
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSearch(params.get("q") ?? "");
    setCategory(initialCategory ?? (params.get("category") as ResourceCategory) ?? "ALL");
    setMaxPrice(params.get("maxPrice") ?? "");
    setSort(params.get("sort") ?? "Recommended");
  }, [initialCategory]);

  // Fetch real providers from server
  useEffect(() => {
    const fetchProviders = async () => {
      try {
        const response = await fetch("/api/providers");
        if (response.ok) {
          const data = await response.json();
          // Providers that are online or busy with hardware or a hosted local model.
          const validProviders = data.filter((p: any) =>
            (p.status === "online" || p.status === "busy")
            && ((p.hardware && p.hardware.cpuName) || p.inference)
          );
          setProviders(validProviders);
        }
      } catch (error) {
        console.error("Failed to fetch providers:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchProviders();
    const interval = setInterval(fetchProviders, 10000);
    return () => clearInterval(interval);
  }, []);

  const results = useMemo(() => {
    if (loading) return [];
    
    // Convert providers to listing format (a host can offer compute and/or a local model).
    const convertedListings = providers.flatMap(ProviderToListings);
    
    const query = search.trim().toLowerCase();
    const parsedMaxPrice = maxPrice.trim() === "" ? null : Number(maxPrice);
    const hasMaxPrice = parsedMaxPrice !== null && Number.isFinite(parsedMaxPrice) && parsedMaxPrice >= 0;
    const filtered = convertedListings.filter((listing) => {
      const matchesQuery = !query || [listing.name, listing.chip, listing.modelId ?? "", listing.tier, listing.category].join(" ").toLowerCase().includes(query);
      const matchesCategory = category === "ALL" || listing.category === category;
      const matchesPrice = !hasMaxPrice || (listing.price !== null && listing.price <= parsedMaxPrice);
      return matchesQuery && matchesCategory && matchesPrice;
    });
    return [...filtered].sort((a, b) => sort === "Price: low to high" ? (a.price ?? 0) - (b.price ?? 0) : sort === "Price: high to low" ? (b.price ?? 0) - (a.price ?? 0) : a.name.localeCompare(b.name));
  }, [category, maxPrice, search, sort, providers, loading]);

  function syncUrl() {
    const next = new URLSearchParams();
    if (search) next.set("q", search);
    if (category !== "ALL") next.set("category", category);
    if (maxPrice.trim()) next.set("maxPrice", maxPrice.trim());
    if (sort !== "Recommended") next.set("sort", sort);
    router.replace(`${pathname}${next.toString() ? `?${next.toString()}` : ""}`, { scroll: false });
  }

  function clearFilters() {
    setSearch(""); setCategory(initialCategory ?? "ALL"); setMaxPrice(""); setSort("Recommended");
    router.replace(pathname, { scroll: false });
  }

  const selectClass = "w-full appearance-none rounded-xl border border-white/10 bg-[#1b1c24] px-3 py-2.5 text-xs text-[#d4d4da] outline-none transition focus:border-[var(--volcano)]";
  return (
    <main className="mx-auto max-w-[1240px] px-6 py-10 sm:px-10 lg:px-12 lg:py-14">
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#15161d] p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6f707b]" /><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === "Enter" && syncUrl()} placeholder="Search GPU, CPU, or machine" className="w-full rounded-xl border border-white/10 bg-[#1b1c24] py-3 pl-10 pr-4 text-sm text-white outline-none placeholder:text-[#686974] focus:border-[var(--volcano)]" /></div>
        <div className="flex gap-2"><button type="button" onClick={() => setShowFilters((value) => !value)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-3 text-xs text-[#c7c7d0] hover:bg-white/5 lg:hidden"><SlidersHorizontal size={15} /> Filters</button><button type="button" onClick={syncUrl} className="rounded-xl bg-[var(--volcano)] px-4 py-3 text-xs font-medium text-white hover:bg-[var(--volcano-bright)]">Search inventory</button></div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[220px_1fr]">
        <aside className={`h-fit rounded-2xl border border-white/10 bg-[#15161d] p-4 ${showFilters ? "" : "max-lg:hidden"}`}><div className="mb-5 flex items-center justify-between"><span className="flex items-center gap-2 text-sm font-medium text-white"><Filter size={15} className="text-[var(--volcano-bright)]" /> Filters</span><button type="button" onClick={clearFilters} className="text-xs text-[#858691] hover:text-white">Clear</button></div><div className="space-y-5"><label className="block"><span className="mb-2 block text-xs uppercase tracking-[0.12em] text-[#71727d]">Category</span><select value={category} onChange={(event) => setCategory(event.target.value as "ALL" | ResourceCategory)} className={selectClass}><option value="ALL">All resources</option><option value="MODEL">Hosted Models (OpenAI API)</option><option value="GPU">GPU</option><option value="CPU">CPU</option></select></label><label className="block"><span className="mb-2 block text-xs uppercase tracking-[0.12em] text-[#71727d]">Max price ($)</span><input type="number" min="0" step="0.05" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} onKeyDown={(event) => event.key === "Enter" && syncUrl()} placeholder="No limit" className={selectClass} /></label></div></aside>
        <section><div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="text-sm text-[#a5a6b0]"><span className="font-medium text-white">{results.length}</span> {results.length === 1 ? "listing" : "listings"} available</p><p className="mt-1 text-xs text-[#686974]">Live compute hosts and OpenAI-compatible local models on the Volcore network.</p></div><label className="relative flex items-center gap-2 text-xs text-[#888994]">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)} className="appearance-none rounded-lg border border-white/10 bg-[#15161d] px-3 py-2 pr-7 text-xs text-[#d4d4da] outline-none"><option>Recommended</option><option>Price: low to high</option><option>Price: high to low</option></select><ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" /></label></div>{results.length ? <div className="grid gap-3 md:grid-cols-2">{results.map((listing) => <ListingCard key={`${listing.category}-${listing.id}`} listing={listing} saved={savedIds.has(listing.id)} onToggleSaved={toggleSaved} />)}</div> : <div className="rounded-2xl border border-dashed border-white/15 bg-[#15161d] px-6 py-16 text-center"><Gauge size={22} className="mx-auto text-[var(--volcano)]" /><h3 className="mt-4 text-lg font-medium text-white">No listings available</h3><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#858691]">Start Volcore Host on a machine or offer a local model to make it appear here.</p><button type="button" onClick={clearFilters} className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs text-white hover:bg-white/5"><X size={14} /> Clear filters</button></div>}</section>
      </div>
    </main>
  );
}
