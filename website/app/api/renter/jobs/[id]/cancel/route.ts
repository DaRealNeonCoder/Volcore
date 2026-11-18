import { JOB_ID_PATTERN, VolcoreServerError, renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withRenter((renterId) => {
    if (!JOB_ID_PATTERN.test(id)) throw new VolcoreServerError("Job not found.", 404);
    return renterRequest(renterId, `/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" });
  });
}
