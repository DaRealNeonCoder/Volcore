export const DEFAULT_SITE_URL = "https://volcore.vercel.app";

/**
 * Validates that a Volcore site origin is HTTPS or a loopback development URL.
 * Mirrors the origin check in desktop/src-tauri/src/local_ai/worker.rs.
 */
export function parseSiteOrigin(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error(`Invalid Volcore site URL: ${input}`);
  }
  const local =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";
  const validScheme = url.protocol === "https:" || (url.protocol === "http:" && local);
  if (
    !validScheme ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    throw new Error(
      "Use an HTTPS Volcore origin (e.g. https://volcore.vercel.app), or a loopback development URL."
    );
  }
  return url.origin;
}

export class SwarmClient {
  constructor(siteUrl = DEFAULT_SITE_URL, { fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
    this.origin = parseSiteOrigin(siteUrl);
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async call(route, { token, body } = {}) {
    const url = `${this.origin}/api/swarm/${route}`;
    const headers = { Accept: "application/json" };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const init = {
      method: body !== undefined ? "POST" : "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await this.fetch(url, init);
    if (!res.ok) {
      let detail = "";
      try {
        const text = await res.text();
        if (text) detail = ` (${text.slice(0, 200)})`;
      } catch {
        // ignore body read error
      }
      throw new Error(`Volcore ${route} returned HTTP ${res.status}${detail}.`);
    }
    return res.json();
  }

  async status() {
    return this.call("status");
  }

  async external() {
    return this.call("external");
  }

  async joinText() {
    const res = await this.fetch(`${this.origin}/join.txt`, {
      redirect: "follow",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`GET /join.txt returned HTTP ${res.status}.`);
    }
    return res.text();
  }

  async claim(taskId, token, workerName = "volcore-cli") {
    return this.call("work/claim", {
      token,
      body: { taskId, worker: workerName },
    });
  }

  async context(entryId, token) {
    return this.call(`work/context/${entryId}`, { token });
  }

  async heartbeat(token) {
    return this.call("work/heartbeat", { token, body: {} });
  }

  async submit(token, payload) {
    return this.call("work/submit", { token, body: payload });
  }

  async release(token) {
    try {
      await this.call("work/release", { token, body: {} });
    } catch {
      // best-effort release
    }
  }
}
