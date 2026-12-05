import crypto from "node:crypto";

const PREFIX = "vc_";

function getSecret(): string | null {
  return process.env.BETTER_AUTH_SECRET || process.env.VOLCORE_INTERNAL_API_KEY || null;
}

function sign(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Issues a signed API key for a renter ID. */
export function issueApiKey(renterId: string): string | null {
  const secret = getSecret();
  if (!secret || !renterId) return null;
  const payload = Buffer.from(renterId, "utf8").toString("base64url");
  const sig = sign(payload, secret);
  return `${PREFIX}${payload}.${sig}`;
}

/** Verifies a signed `vc_...` API key and returns the renter ID, or null if invalid. */
export function verifyApiKey(token: string): string | null {
  if (!token.startsWith(PREFIX)) return null;
  const secret = getSecret();
  if (!secret) return null;

  const rest = token.slice(PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0) return null;

  const payload = rest.slice(0, dot);
  const sig = rest.slice(dot + 1);
  if (!payload || !sig) return null;

  const expected = sign(payload, secret);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const renterId = Buffer.from(payload, "base64url").toString("utf8");
  return /^[A-Za-z0-9_-]{1,128}$/.test(renterId) ? renterId : null;
}
