import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { verifyApiKey } from "@/lib/api-key";
import { auth } from "@/lib/auth";
import type { LiveHost } from "@/lib/renter-api";

// Server-side client for the coordination server's renter API (server/app.js).
// Browsers never call the server directly: the website identifies the signed-in
// user and forwards only that user's id, with the shared internal key.

export class VolcoreServerError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "VolcoreServerError";
  }
}

const RENTER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** The signed-in user's id, or null. The server scopes every job and balance to it. */
export async function currentRenterId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  const id = session?.user?.id;
  return id && RENTER_ID_PATTERN.test(id) ? id : null;
}

/** The signed-in account's id, name and email, or null when nobody is signed in. */
export async function currentAccount(): Promise<{ id: string; name: string; email: string } | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  const user = session?.user;
  if (!user?.id || !RENTER_ID_PATTERN.test(user.id)) return null;
  return { id: user.id, name: user.name ?? "", email: user.email ?? "" };
}

export async function renterRequest<T>(
  renterId: string,
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  const key = process.env.VOLCORE_INTERNAL_API_KEY;
  if (!url || !key) throw new VolcoreServerError("Compute is not configured on this site yet.", 503);

  let response: Response;
  try {
    response = await fetch(`${url}/api/renter${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${key}`,
        "x-volcore-renter": renterId,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new VolcoreServerError("The compute service could not be reached. Try again shortly.", 502);
  }

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    // Client errors carry a message the renter can act on (no credits, no provider).
    if (response.status >= 400 && response.status < 500) {
      throw new VolcoreServerError(data.error ?? "The request was refused.", response.status);
    }
    throw new VolcoreServerError("The compute service had a problem. Try again shortly.", 502);
  }
  return data;
}

/** Forwards a renter file download and returns the server's response (bytes, not JSON). */
export async function renterDownload(renterId: string, path: string): Promise<Response> {
  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  const key = process.env.VOLCORE_INTERNAL_API_KEY;
  if (!url || !key) throw new VolcoreServerError("Compute is not configured on this site yet.", 503);

  let response: Response;
  try {
    response = await fetch(`${url}/api/renter${path}`, {
      headers: { authorization: `Bearer ${key}`, "x-volcore-renter": renterId },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new VolcoreServerError("The compute service could not be reached. Try again shortly.", 502);
  }
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    if (response.status >= 400 && response.status < 500) {
      throw new VolcoreServerError(data.error ?? "The file could not be downloaded.", response.status);
    }
    throw new VolcoreServerError("The compute service had a problem. Try again shortly.", 502);
  }
  return response;
}

/** Wraps a renter route: checks API key or session, then runs the handler and maps errors to JSON. */
export async function withRenter(handler: (renterId: string) => Promise<unknown>, status = 200): Promise<NextResponse> {
  const authHeader = (await headers()).get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const renterId = (bearer ? verifyApiKey(bearer) : null) ?? (await currentRenterId());
  if (!renterId) return NextResponse.json({ error: "Sign in or pass a valid Bearer API key." }, { status: 401 });
  try {
    return NextResponse.json(await handler(renterId), { status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof VolcoreServerError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Renter request failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again shortly." }, { status: 500 });
  }
}

export const JOB_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
// Provider ids look like prov_<hex>, so they can contain an underscore.
export const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Loads one renter view and turns a failure into a message the page can show. */
export async function loadRenter<T>(renterId: string, path: string): Promise<{ data: T | null; error: string | null }> {
  try {
    return { data: await renterRequest<T>(renterId, path), error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : "This could not be loaded right now." };
  }
}

/** One live machine, or null when the server does not know it. Public, so no sign-in is needed. */
export async function fetchPublicHost(id: string): Promise<{ host: LiveHost | null; error: string | null }> {
  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  if (!url) return { host: null, error: "Compute is not configured on this site yet." };
  try {
    const response = await fetch(`${url}/api/providers/${encodeURIComponent(id)}`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (response.status === 404) return { host: null, error: null };
    if (!response.ok) return { host: null, error: "This machine's details are unavailable right now." };
    return { host: (await response.json()) as LiveHost, error: null };
  } catch {
    return { host: null, error: "This machine's details are unavailable right now." };
  }
}

/** Live machines from the coordination server. Public, so no sign-in is needed. */
export async function fetchPublicHosts(): Promise<{ hosts: LiveHost[]; error: string | null }> {
  const url = process.env.VOLCORE_SERVER_URL?.replace(/\/$/, "");
  if (!url) return { hosts: [], error: "Compute is not configured on this site yet." };
  try {
    const response = await fetch(`${url}/api/providers`, { cache: "no-store", signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return { hosts: [], error: "The machine list is unavailable right now." };
    return { hosts: (await response.json()) as LiveHost[], error: null };
  } catch {
    return { hosts: [], error: "The machine list is unavailable right now." };
  }
}
