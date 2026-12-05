import { PageFooter, PageIntro } from "@/components/page-intro";
import { MarketplaceBrowser } from "@/components/marketplace-browser";

export default function GpuMarketplacePage() {
  return <><PageIntro eyebrow="GPU marketplace" title="Accelerate the next workload." description="Browse live GPU hosts by VRAM, hourly rate, and availability across connected machines." /><MarketplaceBrowser initialCategory="GPU" /><PageFooter /></>;
}
