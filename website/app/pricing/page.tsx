import { ContentPage } from "@/components/content-page";

export default function PricingPage() {
  return (
    <ContentPage
      eyebrow="Pricing"
      title="Pay for what you use."
      description="Volcore uses transparent hourly rates ($0.50/hr for GPU jobs, $0.10/hr for CPU jobs) and per-1M-token rates (default $0.15/1M input, $0.60/1M output) for locally hosted OpenAI-compatible models—all metered against prepaid credits."
      action={{ label: "Browse marketplace", href: "/marketplace" }}
      cards={[
        { title: "Escrow up front", description: "Jobs escrow their time-limit cost and inference requests escrow their max-token budget from your available credits so nothing overdraws." },
        { title: "Metered settlement", description: "Jobs settle for exact elapsed runtime and model calls settle for actual prompt + completion tokens, releasing the remainder immediately." },
        { title: "$0 on host faults", description: "If a host declines, disconnects, times out, fails to report, or is quarantined, the entire hold returns to your balance." },
      ]}
    />
  );
}
