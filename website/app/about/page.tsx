import { ContentPage } from "@/components/content-page";

export default function AboutPage() {
  return (
    <ContentPage
      eyebrow="About Volcore"
      title="Compute, made easier to understand."
      description="Volcore is an alpha marketplace and volunteer swarm coordinator focused on verifiable isolation and honest limits."
      cards={[
        { title: "The problem", description: "Idle consumer GPUs sit unused while running untrusted code on home PCs normally puts the host's files and network at risk." },
        { title: "The approach", description: "Signed job manifests, a dedicated WSL2 Linux VM with no Windows drives, and an unprivileged read-only container." },
        { title: "The standard", description: "We state clearly what community hosts can observe, which payment features are in test mode, and what is live today." },
        { title: "Two ways to help", description: "Share hardware for sandboxed compute jobs, or volunteer an agent or local LLM for bounded public research tasks." },
      ]}
    />
  );
}
