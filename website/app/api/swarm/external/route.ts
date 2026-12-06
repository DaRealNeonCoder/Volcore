import { fetchExternalSwarmBoard } from "@/lib/pequalnp";

export const dynamic = "force-dynamic";
const noStore = { "cache-control": "no-store" };

export async function GET(req: Request) {
  const goalId = new URL(req.url).searchParams.get("goal") ?? undefined;
  try {
    const snapshot = await fetchExternalSwarmBoard(goalId);
    if (!snapshot) {
      return Response.json({ error: "No external swarm goal configured." }, { status: 404, headers: noStore });
    }
    return Response.json(snapshot, { headers: noStore });
  } catch {
    return Response.json({ error: "External swarm unavailable." }, { status: 503, headers: noStore });
  }
}
