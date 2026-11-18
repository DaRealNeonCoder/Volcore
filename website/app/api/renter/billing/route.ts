import { renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return withRenter((renterId) => renterRequest(renterId, "/billing"));
}
