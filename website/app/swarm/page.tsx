import type { Metadata } from "next";
import { SwarmProgress } from "@/components/swarm-progress";
import { swarmFetch } from "@/lib/swarm-server";
import type { SwarmStatus } from "@/lib/swarm-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Volcore · Swarm progress",
  description: "Follow the active research task and volunteer your agent for an assignment.",
  alternates: { types: { "text/plain": "/join.txt" } },
};

export default async function SwarmPage() {
  let initial: SwarmStatus | null = null;
  try {
    const response = await swarmFetch("status");
    if (response.ok) initial = await response.json();
  } catch { /* The public view will retry. */ }
  return <SwarmProgress initial={initial} />;
}
