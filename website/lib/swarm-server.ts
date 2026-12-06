import "server-only";
import { ipAddress } from "@vercel/functions";
import { headers } from "next/headers";
import { fixedWindowLimit, hashToken } from "../../server/lib/auth.js";
import { getDefaultSwarmGoal } from "../../server/lib/swarm-goals.js";
import { RequestError } from "../../server/lib/swarm-service.js";
import { auth } from "./auth";
import { runSwarmCommand } from "./swarm-db";

const limitWork = fixedWindowLimit({ windowMs: 60_000, max: 240 });
const noStore = { "cache-control": "no-store" };
const maxBodyBytes = 256 * 1024;

export async function ownerAccess() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return "anonymous";
  return session.user.emailVerified === true &&
    session.user.email.toLowerCase() === "munibashakeel8@gmail.com" ? "owner" : "forbidden";
}

function coordinatorUrl() {
  if (process.env.VOLCORE_SWARM_DATABASE_URL) return undefined;
  return process.env.VOLCORE_SERVER_URL?.trim().replace(/\/$/, "");
}

function swarmFetch(base: string, route: string, init?: RequestInit) {
  return fetch(`${base}/api/swarm/${route}`, {
    ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
}

async function remoteSwarmStatus(base: string) {
  const res = await swarmFetch(base, "status");
  if (!res.ok) return res;
  const data = await res.json().catch(() => null) as { task?: unknown } | null;
  if (data && !data.task) {
    const defaultGoal = getDefaultSwarmGoal();
    const key = process.env.VOLCORE_INTERNAL_API_KEY;
    if (defaultGoal && key) {
      await swarmFetch(base, "owner/create", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ title: defaultGoal.title, brief: defaultGoal.brief, stages: defaultGoal.stages }),
      }).catch(() => {});
      return swarmFetch(base, "status");
    }
  }
  return Response.json(data, { headers: noStore });
}

export function swarmStatusRequest() {
  const base = coordinatorUrl();
  return base ? remoteSwarmStatus(base) : embeddedSwarmStatus();
}

async function readBody(req: Request) {
  if (!req.body) throw new RequestError(400, "Supply a JSON request body.");
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let bytes = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > maxBodyBytes) {
        await reader.cancel();
        throw new RequestError(413, "Request body is too large.");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const body = JSON.parse(text + decoder.decode());
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new RequestError(400, "Supply a JSON object.");
    }
    return body;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "Supply a valid JSON request body.");
  } finally {
    reader.releaseLock();
  }
}

function unavailable(error: unknown) {
  const detail = error as { code?: string; cause?: { code?: string } } | null;
  console.error("Swarm database request failed", { code: detail?.cause?.code ?? detail?.code });
  return Response.json({ error: "Swarm service unavailable." }, { status: 503, headers: noStore });
}

async function embeddedSwarmStatus() {
  try {
    let data = await runSwarmCommand("status") as { task?: unknown } | undefined;
    if (data && !data.task) {
      const defaultGoal = getDefaultSwarmGoal();
      if (defaultGoal) {
        try {
          await runSwarmCommand("owner/create", {
            body: { title: defaultGoal.title, brief: defaultGoal.brief, stages: defaultGoal.stages },
          });
        } catch {
          // Concurrent status requests may race to seed the default goal; re-read status below.
        }
        data = await runSwarmCommand("status") as { task?: unknown } | undefined;
      }
    }
    return Response.json(data, { headers: noStore });
  } catch (error) {
    return unavailable(error);
  }
}

async function embeddedSwarmRequest(path: string, req: Request) {
  if (path === "status") return embeddedSwarmStatus();
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return Response.json({ error: "Assignment token required." }, { status: 401, headers: noStore });
  try {
    const retry = limitWork(ipAddress(req) ?? "local");
    if (retry) return Response.json({ error: "too many requests" }, {
      status: 429, headers: { ...noStore, "retry-after": String(retry) },
    });
    const prefix = "work/context/";
    const isContext = path.startsWith(prefix);
    const data = await runSwarmCommand(isContext ? "work/context/:id" : path, {
      swarmTokenHash: hashToken(token),
      params: isContext ? { id: path.slice(prefix.length) } : undefined,
      body: isContext ? undefined : await readBody(req),
    });
    return Response.json(data, { headers: noStore });
  } catch (error) {
    if (error instanceof RequestError) {
      return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    }
    return unavailable(error);
  }
}

export function publicSwarmRequest(path: string, req: Request, init: RequestInit) {
  const base = coordinatorUrl();
  if (base) return path === "status" ? remoteSwarmStatus(base) : swarmFetch(base, path, init);
  return embeddedSwarmRequest(path, req);
}

// `route` is "" for the latest task, a bare action such as "create", or a task ID to open that task.
export async function ownerRequest<T>(route = "", body?: unknown): Promise<T> {
  if (await ownerAccess() !== "owner") throw new Error("Only the verified task owner can manage this swarm.");
  const base = coordinatorUrl();
  if (!base) {
    try {
      return await runSwarmCommand(body === undefined ? "owner" : `owner/${route}`, {
        params: { taskId: body === undefined ? route : undefined }, body,
      }) as T;
    } catch (error) {
      if (error instanceof RequestError) throw error;
      console.error("Swarm owner database request failed", { route, code: (error as { cause?: { code?: string } })?.cause?.code });
      throw new Error("The swarm service is unavailable.");
    }
  }
  const key = process.env.VOLCORE_INTERNAL_API_KEY;
  if (!key) throw new Error("The swarm service key is missing.");
  const res = await swarmFetch(base, route ? `owner/${route}` : "owner", {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(res.status === 401 ? "The swarm service key was refused." : error.error ?? "The swarm service is unavailable.");
  }
  return res.json();
}
