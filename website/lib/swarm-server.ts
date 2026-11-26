import "server-only";
import { headers } from "next/headers";
import { auth } from "./auth";

export async function ownerAccess() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return "anonymous";
  return session.user.emailVerified === true &&
    session.user.email.toLowerCase() === "munibashakeel8@gmail.com" ? "owner" : "forbidden";
}

export function swarmFetch(route: string, init?: RequestInit) {
  const base = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  if (!base) throw new Error("Configure VOLCORE_SERVER_URL to connect the swarm.");
  return fetch(`${base}/api/swarm/${route}`, {
    ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
}

// `route` is "" for the latest task, a bare action such as "create", or a task ID to open that task.
export async function ownerRequest<T>(route = "", body?: unknown): Promise<T> {
  if (await ownerAccess() !== "owner") throw new Error("Only the verified task owner can manage this swarm.");
  const key = process.env.VOLCORE_INTERNAL_API_KEY;
  if (!key) throw new Error("The swarm service key is missing.");
  const res = await swarmFetch(route ? `owner/${route}` : "owner", {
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
