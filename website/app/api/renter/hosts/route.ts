import { renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The machines this renter linked, with their status and earnings.
export async function GET() {
  return withRenter((renterId) => renterRequest(renterId, "/hosts"));
}
