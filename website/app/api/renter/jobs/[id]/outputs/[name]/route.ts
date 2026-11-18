import { NextResponse } from "next/server";
import { JOB_ID_PATTERN, VolcoreServerError, currentRenterId, renterDownload } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Same rule as the coordination server: flat, simple file names only.
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** Downloads one file a job left in /out. Only the renter who ran the job can get it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await params;
  const renterId = await currentRenterId();
  if (!renterId) return NextResponse.json({ error: "Sign in to use compute." }, { status: 401 });
  try {
    if (!JOB_ID_PATTERN.test(id) || !FILE_NAME_PATTERN.test(name) || name.includes("..")) {
      throw new VolcoreServerError("File not found.", 404);
    }
    const upstream = await renterDownload(renterId, `/jobs/${encodeURIComponent(id)}/outputs/${encodeURIComponent(name)}`);
    return new Response(upstream.body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": upstream.headers.get("content-disposition") ?? "attachment",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof VolcoreServerError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Renter download failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again shortly." }, { status: 500 });
  }
}
