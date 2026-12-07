import { NextResponse } from "next/server";
import { verifyApiKey } from "@/lib/api-key";
import { currentRenterId } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function openAiError(status: number, message: string, type = "invalid_request_error", code: string | null = null) {
  return NextResponse.json(
    { error: { message, type, param: null, code } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const renterId = (bearer ? verifyApiKey(bearer) : null) ?? (await currentRenterId());
  if (!renterId) {
    return openAiError(401, "Invalid or missing Volcore API key. Generate a Bearer key at /developers.", "authentication_error", "invalid_api_key");
  }

  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  const key = process.env.VOLCORE_INTERNAL_API_KEY;
  if (!url || !key) {
    return openAiError(503, "Inference marketplace is not configured on this site yet.", "server_error", "service_unavailable");
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return openAiError(400, "Could not read request body.", "invalid_request_error");
  }

  const forwardHeaders: Record<string, string> = {
    authorization: `Bearer ${key}`,
    "x-volcore-renter": renterId,
    "content-type": "application/json",
  };
  const targetProvider = request.headers.get("x-volcore-provider");
  if (targetProvider) {
    forwardHeaders["x-volcore-provider"] = targetProvider;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${url}/api/renter/v1/chat/completions`, {
      method: "POST",
      headers: forwardHeaders,
      body: rawBody,
      cache: "no-store",
      signal: request.signal,
    });
  } catch (err) {
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
    return openAiError(502, "Could not reach the Volcore inference coordinator.", "server_error", "upstream_unavailable");
  }

  const outHeaders = new Headers();
  const contentType = upstream.headers.get("content-type") ?? "application/json";
  outHeaders.set("Content-Type", contentType);
  outHeaders.set("Cache-Control", contentType.includes("text/event-stream") ? "no-cache, no-transform" : "no-store");
  if (contentType.includes("text/event-stream")) {
    outHeaders.set("X-Accel-Buffering", "no");
  }
  const reqId = upstream.headers.get("x-volcore-request-id");
  if (reqId) outHeaders.set("X-Volcore-Request-Id", reqId);
  const provId = upstream.headers.get("x-volcore-provider");
  if (provId) outHeaders.set("X-Volcore-Provider", provId);

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });
}
