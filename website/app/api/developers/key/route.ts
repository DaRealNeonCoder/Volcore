import { NextResponse } from "next/server";
import { issueApiKey } from "@/lib/api-key";
import { currentRenterId } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const renterId = await currentRenterId();
  if (!renterId) {
    return NextResponse.json({ error: "Sign in to generate an API key." }, { status: 401 });
  }
  const apiKey = issueApiKey(renterId);
  if (!apiKey) {
    return NextResponse.json({ error: "API key signing is not configured." }, { status: 503 });
  }
  return NextResponse.json({ apiKey }, { headers: { "Cache-Control": "no-store" } });
}
