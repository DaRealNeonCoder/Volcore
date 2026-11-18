import { HOST_ID_PATTERN, VolcoreServerError, renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Unlinks a machine this renter owns. The server refuses anyone else.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withRenter((renterId) => {
    if (!HOST_ID_PATTERN.test(id)) throw new VolcoreServerError("Machine not found.", 404);
    return renterRequest(renterId, `/hosts/${encodeURIComponent(id)}`, { method: "DELETE" });
  });
}
