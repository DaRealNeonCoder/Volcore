import { renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The machines this renter saved, with their live status.
export async function GET() {
  return withRenter((renterId) => renterRequest(renterId, "/favorites"));
}
