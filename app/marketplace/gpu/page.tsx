import { PageFooter, PageIntro } from "@/components/page-intro";
import { MarketplaceBrowser } from "@/components/marketplace-browser";

export default function GpuMarketplacePage() {
  return <><PageIntro eyebrow="GPU marketplace" title="Accelerate the next workload." description="Browse demonstration GPU inventory by memory, price, region, and the workloads each machine is suited for." /><MarketplaceBrowser initialCategory="GPU" /><PageFooter /></>;
}
