import { PageFooter, PageIntro } from "@/components/page-intro";
import { MarketplaceBrowser } from "@/components/marketplace-browser";

export default function MarketplacePage() {
  return <><PageIntro eyebrow="The marketplace" title="Find compute that fits the job." description="Compare transparent hourly pricing, useful hardware specs, and regional availability across a focused set of GPU and CPU listings." /><MarketplaceBrowser /><PageFooter /></>;
}
