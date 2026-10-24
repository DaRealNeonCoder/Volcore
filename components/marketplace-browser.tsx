"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bookmark, ChevronDown, Cpu, Filter, Gauge, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { listings, type Listing, type ResourceCategory } from "@/lib/listings";

type MarketplaceBrowserProps = { initialCategory?: ResourceCategory };

function ListingCard({ listing }: { listing: Listing }) {
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setSaved(window.localStorage.getItem(`volcore-saved-${listing.id}`) === "true");
  }, [listing.id]);

  function toggleSaved() {
    const next = !saved;
    setSaved(next);
    if (next) window.localStorage.setItem(`volcore-saved-${listing.id}`, "true");
    else window.localStorage.removeItem(`volcore-saved-${listing.id}`);
  }

  return (
    <article className="group rounded-2xl border border-white/10 bg-[#15161d] p-5 transition hover:-translate-y-0.5 hover:border-[#4b5dff]/70 hover:bg-[#181a23]">
      <div className="flex items-start justify-between gap-4">
        <Link href={`/marketplace/machines/${listing.id}`} className="flex min-w-0 items-center gap-3">
          <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${listing.accent}`}><Cpu size={18} className="text-white/85" /></div>
          <div className="min-w-0"><h3 className="truncate text-base font-medium text-white group-hover:text-[#93a0ff]">{listing.name}</h3><p className="mt-1 truncate text-xs text-[#777984]">{listing.chip}</p></div>
        </Link>
        <button type="button" aria-label={`${saved ? "Remove" : "Save"} ${listing.name}`} onClick={toggleSaved} className={`rounded-lg p-2 transition ${saved ? "bg-[#3046ff]/20 text-[#8c99ff]" : "text-[#71727d] hover:bg-white/5 hover:text-white"}`}><Bookmark size={16} fill={saved ? "currentColor" : "none"} /></button>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 border-y border-white/10 py-4 text-xs">
        <div><span className="block text-[#696a75]">{listing.category === "GPU" ? "VRAM" : "CPU"}</span><span className="mt-1 block text-[#d7d7dd]">{listing.vram ?? listing.cores}</span></div>
        <div><span className="block text-[#696a75]">System RAM</span><span className="mt-1 block text-[#d7d7dd]">{listing.ram}</span></div>
        <div><span className="block text-[#696a75]">Storage</span><span className="mt-1 block text-[#d7d7dd]">{listing.storage}</span></div>
        <div><span className="block text-[#696a75]">Region</span><span className="mt-1 block truncate text-[#d7d7dd]">{listing.region}</span></div>
      </div>
      <div className="mt-4 flex items-end justify-between gap-4"><div><span className="text-2xl font-medium tracking-tight text-white">${listing.price.toFixed(2)}</span><span className="text-xs text-[#777984]"> / hr</span></div><div className="text-right"><span className={`text-[10px] uppercase tracking-[0.14em] ${listing.availability === "Available" ? "text-emerald-400" : "text-amber-300"}`}>{listing.availability}</span><p className="mt-1 text-[11px] text-[#777984]">Demo inventory</p></div></div>
    </article>
  );
}

export function MarketplaceBrowser({ initialCategory }: MarketplaceBrowserProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"ALL" | ResourceCategory>(initialCategory ?? "ALL");
  const [workload, setWorkload] = useState("All workloads");
  const [sort, setSort] = useState("Recommended");
  const [availability, setAvailability] = useState("All availability");
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSearch(params.get("q") ?? "");
    setCategory(initialCategory ?? (params.get("category") as ResourceCategory) ?? "ALL");
    setWorkload(params.get("workload") ?? "All workloads");
    setSort(params.get("sort") ?? "Recommended");
    setAvailability(params.get("availability") ?? "All availability");
  }, [initialCategory]);

  const results = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = listings.filter((listing) => {
      const matchesQuery = !query || [listing.name, listing.chip, listing.region, listing.category].join(" ").toLowerCase().includes(query);
      const matchesCategory = category === "ALL" || listing.category === category;
      const matchesWorkload = workload === "All workloads" || listing.workload.includes(workload);
      const matchesAvailability = availability === "All availability" || listing.availability === availability;
      return matchesQuery && matchesCategory && matchesWorkload && matchesAvailability;
    });
    return [...filtered].sort((a, b) => sort === "Price: low to high" ? a.price - b.price : sort === "Price: high to low" ? b.price - a.price : a.name.localeCompare(b.name));
  }, [availability, category, search, sort, workload]);

  function syncUrl() {
    const next = new URLSearchParams();
    if (search) next.set("q", search);
    if (category !== "ALL") next.set("category", category);
    if (workload !== "All workloads") next.set("workload", workload);
    if (availability !== "All availability") next.set("availability", availability);
    if (sort !== "Recommended") next.set("sort", sort);
    router.replace(`${pathname}${next.toString() ? `?${next.toString()}` : ""}`, { scroll: false });
  }

  function clearFilters() {
    setSearch(""); setCategory(initialCategory ?? "ALL"); setWorkload("All workloads"); setAvailability("All availability"); setSort("Recommended");
    router.replace(pathname, { scroll: false });
  }

  const selectClass = "w-full appearance-none rounded-xl border border-white/10 bg-[#1b1c24] px-3 py-2.5 text-xs text-[#d4d4da] outline-none transition focus:border-[#5264ff]";
  return (
    <div className="mx-auto max-w-[1240px] px-6 py-10 sm:px-10 lg:px-12 lg:py-14">
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#15161d] p-4 lg:flex-row lg:items-center">
        <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6f707b]" /><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === "Enter" && syncUrl()} placeholder="Search by hardware, region, or listing name" className="w-full rounded-xl border border-white/10 bg-[#1b1c24] py-3 pl-10 pr-4 text-sm text-white outline-none placeholder:text-[#686974] focus:border-[#5264ff]" /></div>
        <div className="flex gap-2"><button type="button" onClick={() => setShowFilters((value) => !value)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-3 text-xs text-[#c7c7d0] hover:bg-white/5 lg:hidden"><SlidersHorizontal size={15} /> Filters</button><button type="button" onClick={syncUrl} className="rounded-xl bg-[#3046ff] px-4 py-3 text-xs font-medium text-white hover:bg-[#4057ff]">Search inventory</button></div>
      </div>
      <div className={`mt-5 grid gap-5 lg:grid-cols-[220px_1fr] ${showFilters ? "" : "max-lg:hidden"}`}>
        <aside className="h-fit rounded-2xl border border-white/10 bg-[#15161d] p-4"><div className="mb-5 flex items-center justify-between"><span className="flex items-center gap-2 text-sm font-medium text-white"><Filter size={15} className="text-[#7786ff]" /> Filters</span><button type="button" onClick={clearFilters} className="text-[11px] text-[#858691] hover:text-white">Clear</button></div><div className="space-y-5"><label className="block"><span className="mb-2 block text-[11px] uppercase tracking-[0.12em] text-[#71727d]">Category</span><select value={category} onChange={(event) => setCategory(event.target.value as "ALL" | ResourceCategory)} className={selectClass}><option value="ALL">All resources</option><option value="GPU">GPU</option><option value="CPU">CPU</option></select></label><label className="block"><span className="mb-2 block text-[11px] uppercase tracking-[0.12em] text-[#71727d]">Workload</span><select value={workload} onChange={(event) => setWorkload(event.target.value)} className={selectClass}><option>All workloads</option><option>Training</option><option>Inference</option><option>Rendering</option><option>Simulation</option><option>Development</option><option>Research</option></select></label><label className="block"><span className="mb-2 block text-[11px] uppercase tracking-[0.12em] text-[#71727d]">Availability</span><select value={availability} onChange={(event) => setAvailability(event.target.value)} className={selectClass}><option>All availability</option><option>Available</option><option>Limited</option></select></label></div></aside>
        <section><div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="text-sm text-[#a5a6b0]"><span className="font-medium text-white">{results.length}</span> demonstration listings</p><p className="mt-1 text-xs text-[#686974]">Fictional inventory for exploring the Volcore experience.</p></div><label className="relative flex items-center gap-2 text-xs text-[#888994]">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)} className="appearance-none rounded-lg border border-white/10 bg-[#15161d] px-3 py-2 pr-7 text-xs text-[#d4d4da] outline-none"><option>Recommended</option><option>Price: low to high</option><option>Price: high to low</option></select><ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" /></label></div>{results.length ? <div className="grid gap-3 md:grid-cols-2">{results.map((listing) => <ListingCard key={listing.id} listing={listing} />)}</div> : <div className="rounded-2xl border border-dashed border-white/15 bg-[#15161d] px-6 py-16 text-center"><Gauge size={22} className="mx-auto text-[#6e7cff]" /><h3 className="mt-4 text-lg font-medium text-white">No listings match those filters</h3><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#858691]">Try a broader search or clear the filters to see the full demo inventory.</p><button type="button" onClick={clearFilters} className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs text-white hover:bg-white/5"><X size={14} /> Clear filters</button></div>}</section>
      </div>
      <div className="mt-8 flex items-center gap-2 rounded-xl border border-[#3046ff]/25 bg-[#3046ff]/[0.07] px-4 py-3 text-xs text-[#9ba4ff]"><Sparkles size={15} /> Demo inventory is used for browsing. Stripe Checkout is live when configured; workload execution and live availability still require a compute provider.</div>
    </div>
  );
}
