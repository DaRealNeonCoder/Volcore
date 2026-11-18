import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { privateKeyFromSeed } from '../lib/signing.js';
import { openStore } from '../lib/store.js';

// End-to-end billing over HTTP and WebSocket: escrow on offer, settlement on
// finish, no charge for provider faults, quarantine holds, payout runs.

const SEED = Buffer.alloc(32, 7).toString('base64');
const INTERNAL = 'i'.repeat(40);
const ADMIN = 'a'.repeat(40);
const quietLog = { warn() {}, error() {}, log() {} };

let srv;
let base;
let wsBase;

before(async () => {
  srv = createVolcoreServer({
    signingKey: privateKeyFromSeed(SEED), internalApiKey: INTERNAL, adminApiKey: ADMIN,
    store: openStore(':memory:'), log: quietLog,
    enrollLimit: { windowMs: 60_000, max: 50 },
  });
  await new Promise((r) => srv.server.listen(0, r));
  const { port } = srv.server.address();
  base = `http://127.0.0.1:${port}`;
  wsBase = `ws://127.0.0.1:${port}`;
  for (const renter of ['alice', 'bob', 'carol', 'dave', 'erin', 'frank']) srv.store.grantCredits(renter, 5, 'test');
});

after(() => new Promise((r) => { for (const l of srv.live.values()) l.ws.terminate(); srv.server.close(r); }));

const renterHeaders = (renter) => ({ 'content-type': 'application/json', authorization: `Bearer ${INTERNAL}`, 'x-volcore-renter': renter });
const adminHeaders = { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` };
const settle = () => new Promise((r) => setTimeout(r, 60));
const near = (a, b) => Math.abs(a - b) < 1e-6;

async function connectProvider() {
  const enrolled = await fetch(`${base}/api/providers/enroll`, { method: 'POST' });
  const creds = await enrolled.json();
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
      send('provider_register', {
        hardware: { cpuName: 'Test CPU', cpuCores: 8, ramTotalGb: 32 },
        policy: { maxCpusMilli: 4000, maxMemoryMb: 8192, maxScratchMb: 4096, maxTimeoutSecs: 86400, allowGpu: false, allowEgress: true },
      });
      send('sandbox_report', { ok: true, integrity: true, problems: [], tamperEvents: 0, gpu: false });
      await settle();
      resolve({ ws, next, send, id: creds.providerId });
    });
    ws.on('error', reject);
  });
}

async function offer(renter, providerId, script = 'print(1)') {
  return fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders(renter), body: JSON.stringify({ providerId, runtime: 'python-3.12', script }),
  });
}

async function billing(renter) {
  return (await fetch(`${base}/api/renter/billing`, { headers: renterHeaders(renter) })).json();
}

test('escrow: the reservation is held while the job is offered and released when it is cancelled', async () => {
  const p = await connectProvider();
  const res = await offer('alice', p.id);
  assert.equal(res.status, 201);
  const job = await res.json();
  assert.equal(job.payoutAmount, 0.1, 'one CPU hour is the maximum cost');
  assert.equal((await p.next('job_offer')).jobId, job.id);

  let b = await billing('alice');
  assert.ok(near(b.reserved, 0.1));
  assert.ok(near(b.available, 4.9));

  const cancel = await fetch(`${base}/api/renter/jobs/${job.id}/cancel`, { method: 'POST', headers: renterHeaders('alice') });
  assert.equal(cancel.status, 200);
  assert.equal((await p.next('job_cancel')).jobId, job.id);
  b = await billing('alice');
  assert.equal(b.reserved, 0);
  assert.equal(b.charged, 0, 'a job that never ran is not charged');
  assert.ok(near(b.available, 5));

  const again = await fetch(`${base}/api/renter/jobs/${job.id}/cancel`, { method: 'POST', headers: renterHeaders('alice') });
  assert.equal(again.status, 409, 'a finished job cannot be cancelled twice');
  p.ws.close();
});

test('a completed job is charged its metered time, and the host earns it as pending until paid out', async () => {
  const p = await connectProvider();
  const job = await (await offer('bob', p.id)).json();
  await p.next('job_offer');
  p.send('job_start', { jobId: job.id });
  p.send('job_result', { jobId: job.id, exitCode: 0, stdout: 'ok', stderr: '' });
  await settle();

  const done = await (await fetch(`${base}/api/renter/jobs/${job.id}`, { headers: renterHeaders('bob') })).json();
  assert.equal(done.status, 'completed');
  assert.ok(done.billedAmount >= 0 && done.billedAmount <= 0.1);
  const b = await billing('bob');
  assert.equal(b.reserved, 0);
  assert.ok(near(b.charged, done.billedAmount));
  assert.ok(near(b.credits, 5 - done.billedAmount));

  p.send('provider_earnings_request', {});
  const before = await p.next('provider_earnings');
  assert.ok(near(before.pending, done.billedAmount));
  assert.equal(before.recorded, 0);

  // Forced run so a few cents still produce a batch. dry_run records it and moves no money.
  const run = await fetch(`${base}/api/admin/payouts/run`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ force: true }) });
  assert.equal(run.status, 200, await run.clone().text());
  assert.equal((await run.json()).mode, 'dry_run');
  p.send('provider_earnings_request', {});
  const after = await p.next('provider_earnings');
  assert.equal(after.pending, 0);
  assert.ok(near(after.recorded, done.billedAmount));
  p.ws.close();
});

test('a quarantined host does not charge the renter, and its earnings stay held until cleared', async () => {
  const p = await connectProvider();
  const first = await (await offer('carol', p.id, 'one')).json();
  await p.next('job_offer');
  p.send('job_start', { jobId: first.id });
  p.send('job_result', { jobId: first.id, exitCode: 0, stdout: '1' });
  await settle();
  const earnedFirst = (await (await fetch(`${base}/api/renter/jobs/${first.id}`, { headers: renterHeaders('carol') })).json()).billedAmount;

  const second = await (await offer('carol', p.id, 'two')).json();
  await p.next('job_offer');
  p.send('sandbox_report', { ok: false, integrity: true, problems: ['1 tamper event(s) recorded'], tamperEvents: 1 });
  assert.equal((await p.next('job_cancel')).jobId, second.id);
  await settle();

  const b = await billing('carol');
  assert.equal(b.reserved, 0, 'the interrupted job releases its reservation');
  assert.ok(near(b.charged, earnedFirst), 'only the completed job was charged');

  p.send('provider_earnings_request', {});
  const held = await p.next('provider_earnings');
  assert.ok(near(held.held, earnedFirst));
  assert.equal(held.pending, 0);

  const cleared = await fetch(`${base}/api/admin/providers/${p.id}/clear-quarantine`, { method: 'POST', headers: adminHeaders });
  assert.equal(cleared.status, 200);
  p.send('provider_earnings_request', {});
  const back = await p.next('provider_earnings');
  assert.equal(back.held, 0);
  assert.ok(near(back.pending, earnedFirst));
  p.ws.close();
});

test('renters without enough credits are refused before the host is offered anything', async () => {
  const p = await connectProvider();
  const res = await offer('nocredits', p.id);
  assert.equal(res.status, 402);
  const quiet = await Promise.race([p.next('job_offer').then(() => 'offered'), new Promise((r) => setTimeout(() => r('none'), 150))]);
  assert.equal(quiet, 'none');
  p.ws.close();
});

test('operators can grant credits, and the renter key cannot', async () => {
  let res = await fetch(`${base}/api/admin/renters/dave/credits`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ amount: 0 }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/admin/renters/bad%20id/credits`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ amount: 1 }) });
  assert.equal(res.status, 400);
  res = await fetch(`${base}/api/admin/renters/dave/credits`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${INTERNAL}` }, body: JSON.stringify({ amount: 1 }),
  });
  assert.equal(res.status, 401);
  res = await fetch(`${base}/api/admin/renters/dave/credits`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ amount: 2, note: 'test' }) });
  assert.equal(res.status, 201);
  assert.ok(near((await res.json()).available, 7));
});

test('jobs without a named provider go to the verified host', async () => {
  const community = await connectProvider();
  const verified = await connectProvider();
  const tier = await fetch(`${base}/api/admin/providers/${verified.id}/tier`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ tier: 'verified' }) });
  assert.equal(tier.status, 200);
  const res = await fetch(`${base}/api/renter/jobs`, {
    method: 'POST', headers: renterHeaders('frank'), body: JSON.stringify({ runtime: 'python-3.12', script: 'print(1)' }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  const job = await res.json();
  assert.equal(job.providerId, verified.id);
  assert.equal((await verified.next('job_offer')).jobId, job.id);
  verified.send('job_start', { jobId: job.id });
  verified.send('job_result', { jobId: job.id, exitCode: 0, stdout: '1' });
  await settle();
  community.ws.close();
  verified.ws.close();
});

test('the public listing advertises the same per-hour rates the escrow charges', async () => {
  const p = await connectProvider();
  const list = await (await fetch(`${base}/api/providers`)).json();
  const mine = list.find((x) => x.id === p.id);
  assert.ok(mine, 'the connected host is listed');
  assert.deepEqual(mine.rates, { cpuPerHour: 0.1, gpuPerHour: 0.5 });
  p.ws.close();
});
