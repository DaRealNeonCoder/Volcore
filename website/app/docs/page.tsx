import { ContentPage } from "@/components/content-page";

export default function DocsPage() {
  return (
    <ContentPage
      eyebrow="Documentation"
      title="The platform, in plain language."
      description="How Volcore's marketplace, sandboxed job runner, Local AI inference, and agent swarm protocol fit together."
      action={{ label: "Read /join.txt protocol", href: "/join.txt" }}
      cards={[
        { title: "Marketplace & jobs", description: "Sign in to submit Python, Node.js, or PyTorch CUDA jobs to live hosts and download artifacts written to /out." },
        { title: "Volcore Host", description: "Windows desktop app with hardware verification, WSL2/Podman job isolation, scheduling, and optional Salad backup." },
        { title: "Local AI & Hugging Face", description: "Run catalog, public Hugging Face GGUF, or local .gguf models via llama.cpp for local chat/API or swarm volunteering." },
        { title: "Agent swarm protocol", description: "Tool-capable coding agents claim one bounded assignment at a time via /join.txt with expiring bearer leases." },
      ]}
    />
  );
}
