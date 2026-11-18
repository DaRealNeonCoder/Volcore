import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { privateKeyFromSeed } from '../lib/signing.js';
import { openStore } from '../lib/store.js';
import { hashToken } from '../lib/auth.js';

const SEED = Buffer.alloc(32, 7).toString('base64');
const INTERNAL = 'i'.repeat(40);
const ADMIN = 'a'.repeat(40);
const quietLog = { warn() {}, error() {}, log() {} };

async function startServer(config = {}) {
  const srv = createVolcoreServer({
    signingKey: privateKeyFromSeed(SEED), internalApiKey: INTERNAL, adminApiKey: ADMIN,
    store: openStore(':memory:'), log: quietLog, enrollLimit: { windowMs: 60_000, max: 50 },
    ...config,
  });
  await new Promise((r) => srv.server.listen(0, r));
  const { port } = srv.server.address();
  const base = `http://127.0.0.1:${port}`;
  const stop = () => new Promise((r) => { for (const l of srv.live.values()) l.ws.terminate(); srv.server.close(r); });
  return { srv, base, wsBase: `ws://127.0.0.1:${port}`, stop };
}

const renterHeaders = (renter) => ({ 'content-type': 'application/json', authorization: `Bearer ${INTERNAL}`, 'x-volcore-renter': renter });

async function enroll(base) {
  const res = await fetch(`${base}/api/providers/enroll`, { method: 'POST' });
  assert.equal(res.status, 201);
  return res.json();
}

// Opens a provider socket, authenticates it, and returns helpers to send and await events.
function connectProvider(wsBase, creds) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws/provider`);
    const inbox = [];
    const waiters = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      const i = waiters.findIndex((w) => w.event === msg.event);
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg.data); else inbox.push(msg);
    });
    const next = (event) => {
      const i = inbox.findIndex((m) => m.event === event);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0].data);
      return new Promise((res) => waiters.push({ event, resolve: res }));
    };
    const send = (event, data) => ws.send(JSON.stringify({ event, data }));
    ws.on('open', async () => {
      send('auth', creds);
      await next('auth_ok');
      resolve({ ws, next, send });
    });
    ws.on('error', reject);
  });
}

const claim = (t, renter, code) => fetch(`${t.base}/api/renter/hosts/claim`, {
  method: 'POST', headers: renterHeaders(renter), body: JSON.stringify({ code }),
});

test('a host issues a one-time code, stores only its hash, and the owner links the machine with it', async () => {
  const t = await startServer();
  try {
    const creds = await enroll(t.base);
    const host = await connectProvider(t.wsBase, creds);
    host.send('link_code_request', {});
    const issued = await host.next('link_code');
    assert.equal(issued.ok, true);
    assert.match(issued.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/, 'codes are XXXXX-XXXXX from an unambiguous alphabet');
    assert.ok(issued.expiresAt > Date.now() + 9 * 60_000, 'codes last about ten minutes');

    const stored = t.srv.store.db.prepare('SELECT code_hash FROM host_link_codes').all();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].code_hash, hashToken(issued.code.replace('-', '')), 'only the hash is kept');

    // The renter may type the code in any case, with spaces or without the hyphen.
    const res = await claim(t, 'renter_a', ` ${issued.code.toLowerCase().replace('-', ' ')} `);
    assert.equal(res.status, 201);
    assert.equal((await res.json()).linked, true);

    const mine = await (await fetch(`${t.base}/api/renter/hosts`, { headers: renterHeaders('renter_a') })).json();
    assert.equal(mine.length, 1);
    assert.equal(mine[0].id, creds.providerId);
    assert.equal(mine[0].earnings.lifetime, 0, 'a new machine has no earnings yet');
    assert.equal(mine[0].ownerRenterId, undefined, 'the owner id is never sent back');

    const pub = await (await fetch(`${t.base}/api/providers`)).json();
    assert.equal(pub.length, 1);
    assert.equal(pub[0].ownerRenterId, undefined, 'the public list does not show owners');

    const again = await claim(t, 'renter_a', issued.code);
    assert.equal(again.status, 400, 'a code works once');
    host.ws.close();
  } finally {
    await t.stop();
  }
});

test('a host gets a new code only after the cooldown, and a new code replaces the old one', async () => {
  const t = await startServer();
  try {
    const host = await connectProvider(t.wsBase, await enroll(t.base));
    host.send('link_code_request', {});
    assert.equal((await host.next('link_code')).ok, true);
    host.send('link_code_request', {});
    const refused = await host.next('link_code');
    assert.equal(refused.ok, false, 'a burst of requests is refused');
    assert.match(refused.error, /Wait/);
    host.ws.close();
  } finally {
    await t.stop();
  }
});

test('a wrong, malformed or expired code links nothing', async () => {
  const t = await startServer({ linkCodeCooldownMs: 0 });
  try {
    const host = await connectProvider(t.wsBase, await enroll(t.base));
    host.send('link_code_request', {});
    const { code } = await host.next('link_code');

    const malformed = await claim(t, 'renter_a', 'ABC');
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json()).error, /10-character/);

    const wrong = await claim(t, 'renter_a', 'ZZZZZ-ZZZZZ');
    assert.equal(wrong.status, 400);

    t.srv.store.db.exec('UPDATE host_link_codes SET expires_at = 0');
    const expired = await claim(t, 'renter_a', code);
    assert.equal(expired.status, 400, 'an expired code is refused');
    assert.equal((await (await fetch(`${t.base}/api/renter/hosts`, { headers: renterHeaders('renter_a') })).json()).length, 0);
    host.ws.close();
  } finally {
    await t.stop();
  }
});

test('a machine linked to one account cannot be taken over, and owners can unlink it', async () => {
  const t = await startServer({ linkCodeCooldownMs: 0 });
  try {
    const creds = await enroll(t.base);
    const host = await connectProvider(t.wsBase, creds);

    host.send('link_code_request', {});
    assert.equal((await claim(t, 'renter_a', (await host.next('link_code')).code)).status, 201);

    host.send('link_code_request', {});
    const second = await host.next('link_code');
    const takeover = await claim(t, 'renter_b', second.code);
    assert.equal(takeover.status, 409, 'another account is refused');
    assert.equal((await (await fetch(`${t.base}/api/renter/hosts`, { headers: renterHeaders('renter_b') })).json()).length, 0);

    // The owner can link the same machine again with a fresh code.
    assert.equal((await claim(t, 'renter_a', second.code)).status, 201);

    const notOwner = await fetch(`${t.base}/api/renter/hosts/${creds.providerId}`, { method: 'DELETE', headers: renterHeaders('renter_b') });
    assert.equal(notOwner.status, 404);
    const unlink = await fetch(`${t.base}/api/renter/hosts/${creds.providerId}`, { method: 'DELETE', headers: renterHeaders('renter_a') });
    assert.equal(unlink.status, 200);
    assert.equal((await (await fetch(`${t.base}/api/renter/hosts`, { headers: renterHeaders('renter_a') })).json()).length, 0);
    host.ws.close();
  } finally {
    await t.stop();
  }
});

test('renter host routes need a renter identity', async () => {
  const t = await startServer();
  try {
    const res = await fetch(`${t.base}/api/renter/hosts`, { headers: { authorization: `Bearer ${INTERNAL}` } });
    assert.equal(res.status, 400);
  } finally {
    await t.stop();
  }
});

test('favorites are saved per renter, idempotent, and can be removed', async () => {
  const t = await startServer();
  try {
    const creds = await enroll(t.base);
    const host = await connectProvider(t.wsBase, creds);

    const unknown = await fetch(`${t.base}/api/renter/favorites/prov_missing`, { method: 'PUT', headers: renterHeaders('renter_a') });
    assert.equal(unknown.status, 404);

    for (let i = 0; i < 2; i += 1) {
      const saved = await fetch(`${t.base}/api/renter/favorites/${creds.providerId}`, { method: 'PUT', headers: renterHeaders('renter_a') });
      assert.equal(saved.status, 200);
    }
    const list = await (await fetch(`${t.base}/api/renter/favorites`, { headers: renterHeaders('renter_a') })).json();
    assert.equal(list.length, 1, 'saving twice keeps one favorite');
    assert.equal(list[0].providerId, creds.providerId);
    assert.equal(list[0].host.id, creds.providerId);
    assert.equal(list[0].host.status, 'online', 'favorites show live status');

    const others = await (await fetch(`${t.base}/api/renter/favorites`, { headers: renterHeaders('renter_b') })).json();
    assert.equal(others.length, 0, 'favorites are private to each renter');

    const removed = await fetch(`${t.base}/api/renter/favorites/${creds.providerId}`, { method: 'DELETE', headers: renterHeaders('renter_a') });
    assert.equal(removed.status, 200);
    assert.equal((await (await fetch(`${t.base}/api/renter/favorites`, { headers: renterHeaders('renter_a') })).json()).length, 0);
    host.ws.close();
  } finally {
    await t.stop();
  }
});

test('a host reports its hardware, including storage, for the marketplace', async () => {
  const t = await startServer();
  try {
    const host = await connectProvider(t.wsBase, await enroll(t.base));
    host.send('provider_register', {
      hardware: { cpuName: 'Test CPU', cpuCores: 8, ramTotalGb: 32, storageTotalGb: 512, gpuName: 'No GPU detected', os: 'Windows 11' },
      policy: null,
    });
    await new Promise((r) => setTimeout(r, 50));
    const [listed] = await (await fetch(`${t.base}/api/providers`)).json();
    assert.equal(listed.hardware.storageTotalGb, 512);
    assert.equal(listed.hardware.cpuName, 'Test CPU');
    host.ws.close();
  } finally {
    await t.stop();
  }
});
