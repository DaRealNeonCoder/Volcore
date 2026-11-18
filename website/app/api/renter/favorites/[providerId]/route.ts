import { HOST_ID_PATTERN, VolcoreServerError, renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ providerId: string }> };

function checkedId(providerId: string): string {
  if (!HOST_ID_PATTERN.test(providerId)) throw new VolcoreServerError("Machine not found.", 404);
  return encodeURIComponent(providerId);
}

// Saves a machine to this renter's favorites. Saving twice keeps one.
export async function PUT(_request: Request, { params }: Params) {
  const { providerId } = await params;
  return withRenter((renterId) => renterRequest(renterId, `/favorites/${checkedId(providerId)}`, { method: "PUT" }));
}

export async function DELETE(_request: Request, { params }: Params) {
  const { providerId } = await params;
  return withRenter((renterId) => renterRequest(renterId, `/favorites/${checkedId(providerId)}`, { method: "DELETE" }));
}
