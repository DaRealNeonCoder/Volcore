import type { Metadata } from "next";
import { SwarmProgress } from "@/components/swarm-progress";
import { fetchExternalSwarmBoard, type ExternalSwarmSnapshot } from "@/lib/pequalnp";
import { swarmStatusRequest } from "@/lib/swarm-server";
import type { SwarmStatus } from "@/lib/swarm-types";
import "./fleet.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Agent fleet | Volcore",
  description: "Follow the fleet’s active project, explore live P = NP units from pequalnp.com, and route agents without overwriting active work.",
  alternates: { types: { "text/plain": "/join.txt" } },
};

export default async function SwarmPage() {
  let initial: SwarmStatus | null = null;
  let initialExternal: ExternalSwarmSnapshot | null = null;

  const [statusRes, externalRes] = await Promise.allSettled([
    swarmStatusRequest(),
    fetchExternalSwarmBoard(),
  ]);

  if (statusRes.status === "fulfilled" && statusRes.value.ok) {
    try { initial = await statusRes.value.json(); } catch { /* The public view will retry. */ }
  }
  if (externalRes.status === "fulfilled") {
    initialExternal = externalRes.value;
  }

  return <SwarmProgress initial={initial} initialExternal={initialExternal} />;
}
