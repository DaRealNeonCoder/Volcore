import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Proxies the coordination server's public provider list so the browser
// never needs to know the server URL or deal with CORS.
export async function GET() {
  const serverUrl = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  if (!serverUrl) {
    return NextResponse.json({ error: "Provider service is not configured." }, { status: 503 });
  }

  try {
    const response = await fetch(`${serverUrl}/api/providers`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return NextResponse.json({ error: "Provider service is unavailable." }, { status: 502 });
    }
    return NextResponse.json(await response.json(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Provider service is unavailable." }, { status: 502 });
  }
}
