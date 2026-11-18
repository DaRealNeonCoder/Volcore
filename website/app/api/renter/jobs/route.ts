import { VolcoreServerError, renterRequest, withRenter } from "@/lib/volcore-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only these fields reach the coordination server. It validates the rest.
const JOB_FIELDS = ["providerId", "runtime", "script", "image", "command", "env", "inputs", "limits", "network"] as const;

export async function GET() {
  return withRenter((renterId) => renterRequest(renterId, "/jobs"));
}

export async function POST(request: Request) {
  return withRenter(async (renterId) => {
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new VolcoreServerError("Send a JSON object that describes the job.", 400);
    }
    const source = body as Record<string, unknown>;
    const forwarded = Object.fromEntries(JOB_FIELDS.filter((key) => key in source).map((key) => [key, source[key]]));
    return renterRequest(renterId, "/jobs", { method: "POST", body: forwarded });
  }, 201);
}
