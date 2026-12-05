import { ContentPage } from "@/components/content-page";

export default function PricingPage() {
  return (
    <ContentPage
      eyebrow="Pricing"
      title="Pay for minutes used."
      description="Volcore uses transparent hourly rates ($0.50/hr for GPU jobs, $0.10/hr for CPU jobs) metered against prepaid credits."
      action={{ label: "Browse marketplace", href: "/marketplace" }}
      cards={[
        { title: "Escrow up front", description: "When a host accepts a job, its maximum time-limit cost is held from your available credits so nothing overdraws." },
        { title: "Metered settlement", description: "When the job ends or you cancel a running job, only the runtime used is charged and the remainder is released." },
        { title: "$0 on host faults", description: "If a host declines, lets an offer expire, fails to report, or is quarantined, the entire hold returns to your balance." },
        { title: "Alpha credits", description: "Card checkout is disabled during alpha; operators grant prepaid credits directly to signed-in accounts." },
      ]}
    />
  );
}
