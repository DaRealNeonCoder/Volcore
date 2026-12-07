import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function openAiError(status: number, message: string, type = "server_error", code: string | null = null) {
  return NextResponse.json(
    { error: { message, type, param: null, code } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  if (!url) {
    return openAiError(503, "Inference marketplace is not configured on this site yet.", "server_error", "service_unavailable");
  }
  try {
    const response = await fetch(`${url}/v1/models/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.text();
    return new NextResponse(body, {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return openAiError(502, "Could not reach the Volcore inference coordinator.", "server_error", "upstream_unavailable");
  }
}
