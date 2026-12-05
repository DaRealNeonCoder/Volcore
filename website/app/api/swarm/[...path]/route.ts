import { publicSwarmRequest } from "@/lib/swarm-server";

type Context = { params: Promise<{ path: string[] }> };
export const dynamic = "force-dynamic";
const writes = new Set(["work/claim", "work/heartbeat", "work/submit", "work/release"]);

async function forward(req: Request, ctx: Context) {
  const path = (await ctx.params).path.join("/");
  const read = path === "status" || /^work\/context\/[a-f0-9-]{36}$/.test(path);
  if (!(req.method === "GET" ? read : writes.has(path))) {
    return Response.json({ error: "Unknown swarm endpoint." }, { status: 404 });
  }
  const headers = new Headers();
  if (path.startsWith("work/")) {
    const token = req.headers.get("authorization") ?? "";
    if (!/^Bearer [a-f0-9]{64}$/.test(token)) return Response.json({ error: "Assignment token required." }, { status: 401 });
    headers.set("authorization", token);
    // The coordinator rate-limits by client address, so pass the visitor's address rather than this server's.
    // Hosting adds the real client last; anything a visitor puts before it is ignored.
    const client = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim();
    if (client && /^[\da-fA-F:.]{3,45}$/.test(client)) headers.set("x-forwarded-for", client);
  }
  const init: RequestInit & { duplex?: "half" } = { method: req.method, headers };
  if (req.method === "POST") {
    const contentType = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (contentType !== "application/json") {
      return Response.json({ error: "Use application/json." }, { status: 415 });
    }
    headers.set("content-type", "application/json");
    init.body = req.body;
    init.duplex = "half";
  }
  try {
    const res = await publicSwarmRequest(path, req, init);
    const outputHeaders = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
    const retry = res.headers.get("retry-after");
    if (retry) outputHeaders.set("retry-after", retry);
    return new Response(res.body, { status: res.status, headers: outputHeaders });
  } catch {
    return Response.json({ error: "Swarm service unavailable." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
export { forward as GET, forward as POST };
