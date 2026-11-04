import { ContentPage } from "@/components/content-page";

export default function SecurityPage() {
  return (
    <ContentPage
      eyebrow="Security"
      title="Trust is part of the product."
      description="Every workload runs in an isolated virtual machine on the host's PC. That protects hosts completely. On community machines it cannot fully hide your job from the machine's owner, so keep secrets and sensitive data for Verified hosts."
      cards={[
        {
          title: "Hosts stay protected",
          description:
            "Jobs run in a locked-down container inside a dedicated Linux VM: no access to the host's files, Windows programs, home network or router, with hard CPU, memory, process and time limits.",
        },
        {
          title: "Only signed jobs run",
          description:
            "Hosts accept only jobs signed by Volcore, addressed to that machine and pinned to an exact container image digest. Anything else is refused before it starts.",
        },
        {
          title: "Community vs Verified",
          description:
            "Community hosts are home PCs. Their owner could inspect a running job, so don't send credentials or private data there. Verified hosts are vetted partners for sensitive work.",
        },
        {
          title: "Tampering is caught",
          description:
            "If anyone opens the job VM or changes its security settings, running jobs stop immediately, the machine is quarantined, and its payouts are held for review.",
        },
      ]}
    />
  );
}
