import { ContentPage } from "@/components/content-page";

export default function HowItWorksPage() {
  return (
    <ContentPage
      eyebrow="How it works"
      title="A simpler way to think about compute."
      description="Volcore connects signed-in renters, a coordination server with metered credit escrow, and Windows hosts running isolated sandboxes."
      action={{ label: "See the interactive tour", href: "/" }}
      cards={[
        { title: "Choose a machine", description: "Browse live online hosts in the marketplace or let the coordinator place your job on the best eligible machine." },
        { title: "Reserve credits", description: "Submit Python, Node.js, or PyTorch CUDA scripts from your workspace; maximum job cost is held from your credits." },
        { title: "Verify five gates", description: "Hosts check the Ed25519 signature, digest-pinned image manifest, resource caps, replay guard, and VM file hashes." },
        { title: "Collect outputs", description: "Stdout, stderr, and up to 50 output files from /out (2 MiB max) return to your workspace for download." },
      ]}
    />
  );
}
