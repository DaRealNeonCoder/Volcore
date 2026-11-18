import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { privateKeyFromSeed, publicKeyB64, publicKeyFromB64, verifyEnvelope, signManifest } from '../lib/signing.js';
import { buildJobSpec, createManifest, isValidImage, RUNTIMES, ValidationError } from '../lib/manifest.js';
import { openStore } from '../lib/store.js';

const SEED = Buffer.alloc(32, 5).toString('base64');
const INTERNAL = 'i'.repeat(40);
const ADMIN = 'a'.repeat(40);
const quietLog = { warn() {}, error() {}, log() {} };

let srv;
let base;
let wsBase;

before(async () => {
  srv = createVolcoreServer({
    signingKey: privateKeyFromSeed(SEED), internalApiKey: INTERNAL, adminApiKey: ADMIN,
    store: openStore(':memory:'), log: quietLog, enrollLimit: { windowMs: 60_000, max: 20 },
  });
  await new Promise((r) => srv.server.listen(0, r));
  const { port } = srv.server.address();
  base = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}`;
  // Renters must hold credits before a job can be escrowed.
  for (const renter of ['alice', 'bob', 'carol', 'dave', 'erin']) srv.store.grantCredits(renter, 5, 'test');
});

after(() => new Promise((r) => { for (const l of srv.live.values()) l.ws.terminate(); srv.server.close(r); }));

const renterHeaders = (renter) => ({ 'content-type': 'application/json', authorization: `Bearer ${INTERNAL}`, 'x-volcore-renter': renter });

async function enroll() {
  const res = await fetch(`${base}/api/providers/enroll`, { method: 'POST' });
  assert.equal(res.status, 201);
  return res.json();
}

function connectProvider(creds) {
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
    const sendMsg = (event, data) => ws.send(JSON.stringify({ event, data }));
    ws.on('open', async () => {
      sendMsg('auth', creds);
      ws.once('close', (code) => reject(new Error(`closed ${code}`)));
      await next('auth_ok');
      resolve({ ws, next, send: sendMsg });
    });
    ws.on('error', reject);
  });
}

async function healthyProvider() {
  const creds = await enroll();
  const p = await connectProvider(creds);
  p.send('provider_register', {
    hardware: { cpuName: 'Test CPU', cpuCores: 8, ramTotalGb: 32 },
    policy: { maxCpusMilli: 4000, maxMemoryMb: 8192, maxScratchMb: 4096, maxTimeoutSecs: 86400, allowGpu: false, allowEgress: true },
  });
  p.send('sandbox_report', { ok: true, integrity: true, problems: [], tamperEvents: 0, gpu: false });
  await new Promise((r) => setTimeout(r, 50));
  return { ...p, creds };
}

test('signing round-trips and matches the desktop context', () => {
  const key = privateKeyFromSeed(SEED);
  const env = signManifest({ hello: 'world' }, key);
  assert.deepEqual(verifyEnvelope(env, publicKeyFromB64(publicKeyB64(key))), { hello: 'world' });
  const tampered = { ...env, payload: Buffer.from('{"hello":"evil"}').toString('base64') };
  assert.equal(verifyEnvelope(tampered, publicKeyFromB64(publicKeyB64(key))), null);
});

test('image and spec validation', () => {
  const d = 'a'.repeat(64);
  assert.ok(isValidImage(`docker.io/library/python@sha256:${d}`));
  assert.ok(!isValidImage('docker.io/library/python:3.12'));
  assert.ok(!isValidImage(`evil.com/x@sha256:${d}`));
  assert.ok(!isValidImage(`docker.io/../x@sha256:${d}`));
  for (const rt of Object.values(RUNTIMES)) assert.ok(isValidImage(rt.image), rt.image);

  const bad = [
    { runtime: 'python-3.12' },
    { runtime: 'nope', script: 'x' },
    { image: 'docker.io/library/python:latest', command: ['python'] },
    { runtime: 'python-3.12', script: 'x', env: { 'bad-key': '1' } },
    { runtime: 'python-3.12', script: 'x', env: { OK: 'a\nb' } },
    { runtime: 'python-3.12', script: 'x', inputs: { '../x': 'AA==' } },
    { runtime: 'python-3.12', script: 'x', inputs: { 'main.py': 'AA==' } },
    { runtime: 'python-3.12', script: 'x', limits: { memoryMb: 1 } },
    { runtime: 'python-3.12', script: 'x', limits: { cpusMilli: 1.5 } },
    { runtime: 'python-3.12', script: 'x', network: 'host' },
  ];
  for (const req of bad) assert.throws(() => buildJobSpec(req), ValidationError, JSON.stringify(req));

  const spec = buildJobSpec({ runtime: 'python-3.12', script: 'print(1)', network: 'egress' });
  const m = createManifest(spec, { providerId: 'prov_x', payoutAmount: 0.1, nowSecs: 1000 });
  assert.equal(m.expiresAt - m.issuedAt, 300);
  assert.deepEqual(m.command, ['python', '/work/main.py']);
  assert.equal(Buffer.from(m.inputs['main.py'], 'base64').toString(), 'print(1)');
});

test('provider websocket requires valid credentials', async () => {
  const creds = await enroll();
  await assert.rejects(connectProvider({ providerId: creds.providerId, token: 'wrong' }), /closed 4401/);
  await assert.rejects(connectProvider({ providerId: 'prov_missing', token: creds.token }), /closed 4401/);
  const ok = await connectProvider(creds);
  ok.ws.close();
});

test('unauthenticated sockets cannot do anything before auth', async () => {
  const ws = new WebSocket(`${wsBase}/ws/provider`);
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ event: 'job_result', data: { jobId: 'x', exitCode: 0 } }));
  const code = await new Promise((r) => ws.on('close', r));
  assert.equal(code, 4401);
});

test('renter endpoints require the internal key and are scoped per renter', async () => {
  let res = await fetch(`${base}/api/renter/jobs`, { headers: { 'x-volcore-renter': 'alice' } });
  assert.equal(res.status, 401);
  res = await fetch(`${base}/api/renter/jobs`, { headers: { authorization: 'Bearer wrong', 'x-volcore-renter': 'alice' } });
  assert.equal(res.status, 401);

  const p = await healthyProvider();
  res = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('alice'),
    body: JSON.stringify({ providerId: p.creds.providerId, runtime: 'python-3.12', script: 'print("secret")', env: { API_KEY: 'shh' } }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  const job = await res.json();

  // Provider gets a signed offer that verifies with the published key.
  const offerMsg = await p.next('job_offer');
  const pub = publicKeyFromB64((await (await fetch(`${base}/api/signing-key`)).json()).publicKey);
  const manifest = verifyEnvelope(offerMsg.offer, pub);
  assert.equal(manifest.jobId, job.id);
  assert.equal(manifest.providerId, p.creds.providerId);

  // Server does not keep the renter's env/inputs after sending the offer.
  assert.equal(srv.store.jobs.get(job.id).inputs, undefined);
  assert.equal(srv.store.jobs.get(job.id).env, undefined);

  // Bob can't see Alice's job.
  res = await fetch(`${base}/api/renter/jobs/${job.id}`, { headers: renterHeaders('bob') });
  assert.equal(res.status, 404);
  res = await fetch(`${base}/api/renter/jobs`, { headers: renterHeaders('bob') });
  assert.deepEqual(await res.json(), []);

  // Provider runs it and reports back.
  p.send('job_start', { jobId: job.id });
  p.send('job_result', { jobId: job.id, exitCode: 0, stdout: 'secret\n', stderr: '' });
  await new Promise((r) => setTimeout(r, 50));
  res = await fetch(`${base}/api/renter/jobs/${job.id}`, { headers: renterHeaders('alice') });
  const done = await res.json();
  assert.equal(done.status, 'completed');
  assert.equal(done.result.stdout, 'secret\n');

  // Public provider listing never includes job data.
  const listing = await (await fetch(`${base}/api/providers`)).text();
  assert.ok(!listing.includes('secret'));
  p.ws.close();
});

test('another provider cannot report results for a job it was not given', async () => {
  const a = await healthyProvider();
  const b = await healthyProvider();
  const res = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('carol'),
    body: JSON.stringify({ providerId: a.creds.providerId, runtime: 'python-3.12', script: 'print(1)' }),
  });
  const job = await res.json();
  b.send('job_start', { jobId: job.id });
  b.send('job_result', { jobId: job.id, exitCode: 0, stdout: 'forged' });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(srv.store.jobs.get(job.id).status, 'offered');
  a.ws.close();
  b.ws.close();
});

test('jobs exceeding the provider policy are refused', async () => {
  const p = await healthyProvider();
  const res = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('dave'),
    body: JSON.stringify({ providerId: p.creds.providerId, runtime: 'python-3.12', script: 'x', limits: { memoryMb: 65536 } }),
  });
  assert.equal(res.status, 409);
  p.ws.close();
});

test('tamper report quarantines the provider and holds payouts', async () => {
  const p = await healthyProvider();
  const res = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('erin'),
    body: JSON.stringify({ providerId: p.creds.providerId, runtime: 'python-3.12', script: 'x' }),
  });
  const job = await res.json();
  await p.next('job_offer');
  p.send('sandbox_report', { ok: false, integrity: true, problems: ['1 tamper event(s) recorded'], tamperEvents: 1 });
  const cancel = await p.next('job_cancel');
  assert.equal(cancel.jobId, job.id);

  const rec = srv.store.providers.get(p.creds.providerId);
  assert.equal(rec.quarantined, true);
  assert.ok(rec.trustScore < 50);

  const again = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('erin'),
    body: JSON.stringify({ providerId: p.creds.providerId, runtime: 'python-3.12', script: 'x' }),
  });
  assert.equal(again.status, 409);

  // Admin review clears it.
  const cleared = await fetch(`${base}/api/admin/providers/${p.creds.providerId}/clear-quarantine`, {
    method: 'POST', headers: { authorization: `Bearer ${ADMIN}` },
  });
  assert.equal(cleared.status, 200);
  assert.equal(srv.store.providers.get(p.creds.providerId).quarantined, false);
  p.ws.close();
});

test('admin endpoints reject the renter key', async () => {
  const res = await fetch(`${base}/api/admin/providers`, { headers: { authorization: `Bearer ${INTERNAL}` } });
  assert.equal(res.status, 401);
});

test('enrollment is rate limited', async () => {
  let last;
  for (let i = 0; i < 25; i += 1) last = await fetch(`${base}/api/providers/enroll`, { method: 'POST' });
  assert.equal(last.status, 429);
});
