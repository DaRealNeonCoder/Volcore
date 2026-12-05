// Credentials and request limits. Provider tokens are random 256-bit
// secrets; only their SHA-256 is stored, compared in constant time.

import crypto from 'node:crypto';

export function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest('hex');
}

export function safeEqualHex(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string' || aHex.length !== bHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
}

/** Constant-time compare of two secrets of any length. */
export function safeEqualSecret(a, b) {
  return safeEqualHex(hashToken(a ?? ''), hashToken(b ?? ''));
}

/**
 * Express middleware: the website backend calls renter endpoints with a
 * shared key and names the signed-in user in X-Volcore-Renter.
 */
export function requireInternalKey(expectedKey) {
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const key = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!expectedKey || !safeEqualSecret(key, expectedKey)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    next();
  };
}

export function requireRenter(req, res, next) {
  const renterId = req.get('x-volcore-renter') ?? '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(renterId)) return res.status(400).json({ error: 'missing or invalid X-Volcore-Renter' });
  req.renterId = renterId;
  next();
}

/** Fixed-window limiter keyed by caller. In-memory per instance. */
export function fixedWindowLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (k) => {
    const now = Date.now();
    let entry = hits.get(k);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(k, entry);
    }
    entry.count += 1;
    return entry.count > max ? Math.ceil((entry.reset - now) / 1000) : 0;
  };
}

export function rateLimit({ windowMs, max, key = (req) => req.ip }) {
  const limit = fixedWindowLimit({ windowMs, max });
  return (req, res, next) => {
    const retry = limit(key(req));
    if (retry) {
      res.set('Retry-After', String(retry));
      return res.status(429).json({ error: 'too many requests' });
    }
    next();
  };
}
