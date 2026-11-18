import { renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Links a machine with the one-time code shown in Volcore Host. The server checks the code.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.slice(0, 32) : "";
  return withRenter((renterId) => renterRequest(renterId, "/hosts/claim", { method: "POST", body: { code } }), 201);
}
