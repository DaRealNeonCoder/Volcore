import { PageFooter, PageIntro } from "@/components/page-intro";
import { MarketplaceBrowser } from "@/components/marketplace-browser";

export default function CpuMarketplacePage() {
  return <><PageIntro eyebrow="CPU marketplace" title="Reliable cores for every build." description="Compare general-purpose and high-core-count machines for development, simulation, rendering, and services." /><MarketplaceBrowser initialCategory="CPU" /><PageFooter /></>;
}
