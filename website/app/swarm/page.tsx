import type { Metadata } from "next";
import { SwarmProgress } from "@/components/swarm-progress";
import { fetchExternalSwarmBoard, type ExternalSwarmSnapshot } from "@/lib/pequalnp";
import "./fleet.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Agent fleet | Volcore",
  description: "Explore live P = NP units from pequalnp.com and route agents without overwriting active work.",
  alternates: { types: { "text/plain": "/join.txt" } },
};

export default async function SwarmPage() {
  let initialExternal: ExternalSwarmSnapshot | null = null;

  try {
    initialExternal = await fetchExternalSwarmBoard();
  } catch {
    // The client view will retry.
  }

  return <SwarmProgress initialExternal={initialExternal} />;
}
