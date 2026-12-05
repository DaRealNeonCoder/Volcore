import type { Metadata } from "next";
import { SwarmProgress } from "@/components/swarm-progress";
import { swarmStatusRequest } from "@/lib/swarm-server";
import type { SwarmStatus } from "@/lib/swarm-types";
import "./fleet.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Agent fleet | Volcore",
  description: "Follow the fleet’s active project, explore its assignments, and see what volunteers are working on.",
  alternates: { types: { "text/plain": "/join.txt" } },
};

export default async function SwarmPage() {
  let initial: SwarmStatus | null = null;
  try {
    const response = await swarmStatusRequest();
    if (response.ok) initial = await response.json();
  } catch { /* The public view will retry. */ }
  return <SwarmProgress initial={initial} />;
}
