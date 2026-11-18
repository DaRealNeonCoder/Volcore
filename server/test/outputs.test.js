import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { privateKeyFromSeed } from '../lib/signing.js';
import { openStore } from '../lib/store.js';

const SEED = Buffer.alloc(32, 9).toString('base64');
const INTERNAL = 'i'.repeat(40);
const ADMIN = 'a'.repeat(40);
const quietLog = { warn() {}, error() {}, log() {} };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const renterHeaders = (renter) => ({ authorization: `Bearer ${INTERNAL}`, 'x-volcore-renter': renter });

async function startServer() {
  const srv = createVolcoreServer({
    signingKey: privateKeyFromSeed(SEED), internalApiKey: INTERNAL, adminApiKey: ADMIN,
    store: openStore(':memory:'), log: quietLog, enrollLimit: { windowMs: 60_000, max: 50 },
  });
  await new Promise((r) => srv.server.listen(0, r));
  const { port } = srv.server.address();
  const base = `http://127.0.0.1:${port}`;
  const stop = () => new Promise((r) => { for (const l of srv.live.values()) l.ws.terminate(); srv.server.close(r); });
  return { srv, base, wsBase: `ws://127.0.0.1:${port}`, stop };
}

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
      ws.once('close', (code) => reject(new Error(`closed ${code}`)));
      await next('auth_ok');
      resolve({ ws, next, send });
    });
    ws.on('error', reject);
  });
}

async function readyProvider(ctx) {
  const creds = await (await fetch(`${ctx.base}/api/providers/enroll`, { method: 'POST' })).json();
  const p = await connectProvider(ctx.wsBase, creds);
  p.send('provider_register', {
    hardware: { cpuName: 'Test CPU', cpuCores: 8, ramTotalGb: 32 },
    policy: { maxCpusMilli: 4000, maxMemoryMb: 8192, maxScratchMb: 4096, maxTimeoutSecs: 86400, allowGpu: false, allowEgress: true },
  });
  p.send('sandbox_report', { ok: true, integrity: true, problems: [], tamperEvents: 0, gpu: false });
  await wait(50);
  return { ...p, creds };
}

// Runs one job for `renter` on `provider` and has the provider report `result`.
async function runJob(ctx, provider, renter, result) {
  ctx.srv.store.grantCredits(renter, 5, 'test');
  const res = await fetch(`${ctx.base}/api/renter/jobs`, {
    method: 'POST',
    headers: { ...renterHeaders(renter), 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: provider.creds.providerId, runtime: 'python-3.12', script: 'print(1)' }),
  });
  assert.equal(res.status, 201, await res.clone().text());
  const job = await res.json();
  await provider.next('job_offer');
  provider.send('job_start', { jobId: job.id });
  provider.send('job_result', { jobId: job.id, ...result });
  await wait(50);
  return job.id;
}

const getJob = async (ctx, renter, jobId) => (await fetch(`${ctx.base}/api/renter/jobs/${jobId}`, { headers: renterHeaders(renter) })).json();

test('a finished job keeps its files; the server hashes them and only the renter can download them', async () => {
  const ctx = await startServer();
  try {
    const p = await readyProvider(ctx);
    const body = Buffer.from('hello');
    const jobId = await runJob(ctx, p, 'alice', {
      exitCode: 0, stdout: '', stderr: '',
      outputs: [{ name: 'result.txt', contentBase64: body.toString('base64') }],
      outputNotes: ['sub/x was not returned: subfolders are not returned'],
    });

    const job = await getJob(ctx, 'alice', jobId);
    assert.equal(job.status, 'completed');
    assert.deepEqual(job.outputs, [{ name: 'result.txt', size: 5, sha256: sha256(body) }]);
    const list = await (await fetch(`${ctx.base}/api/renter/jobs`, { headers: renterHeaders('alice') })).json();
    assert.deepEqual(list[0].outputs, job.outputs, 'the job list carries the same file details');
    assert.deepEqual(await (await fetch(`${ctx.base}/api/renter/jobs`, { headers: renterHeaders('bob') })).json(), []);
    assert.deepEqual(job.result.outputNotes, ['sub/x was not returned: subfolders are not returned']);

    const file = await fetch(`${ctx.base}/api/renter/jobs/${jobId}/outputs/result.txt`, { headers: renterHeaders('alice') });
    assert.equal(file.status, 200);
    assert.equal(Buffer.from(await file.arrayBuffer()).toString(), 'hello');
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(file.headers.get('content-type'), 'application/octet-stream');
    assert.match(file.headers.get('content-disposition'), /^attachment; filename="result\.txt"$/);

    const other = await fetch(`${ctx.base}/api/renter/jobs/${jobId}/outputs/result.txt`, { headers: renterHeaders('bob') });
    assert.equal(other.status, 404, 'another renter cannot read the files');
    const missing = await fetch(`${ctx.base}/api/renter/jobs/${jobId}/outputs/missing.txt`, { headers: renterHeaders('alice') });
    assert.equal(missing.status, 404);
    p.ws.close();
  } finally {
    await ctx.stop();
  }
});

test('unsafe names, bad encodings, repeated names and oversize sets are not kept, and the renter is told why', async () => {
  const ctx = await startServer();
  try {
    const p = await readyProvider(ctx);
    const half = Buffer.alloc(1.5 * 1024 * 1024, 1).toString('base64');
    const jobId = await runJob(ctx, p, 'alice', {
      exitCode: 0,
      outputs: [
        { name: '../escape.txt', contentBase64: 'aGk=' },
        { name: '.env', contentBase64: 'aGk=' },
        { name: 'broken.txt', contentBase64: '!!!' },
        { name: 'dup.txt', contentBase64: 'aGk=' },
        { name: 'dup.txt', contentBase64: 'Ynll' },
        { name: 'big.bin', contentBase64: half },
        { name: 'too-big.bin', contentBase64: half },
      ],
    });
    const job = await getJob(ctx, 'alice', jobId);
    assert.deepEqual(job.outputs.map((o) => o.name), ['big.bin', 'dup.txt']);
    assert.equal(job.outputs.find((o) => o.name === 'dup.txt').size, 2, 'the first copy of a repeated name is the one kept');
    assert.equal(job.result.outputNotes.length, 5);
    assert.ok(job.result.outputNotes.some((n) => n.includes('over 2 MiB')));
    p.ws.close();
  } finally {
    await ctx.stop();
  }
});

test('a purged job takes its files with it', async () => {
  const ctx = await startServer();
  try {
    const p = await readyProvider(ctx);
    const jobId = await runJob(ctx, p, 'alice', {
      exitCode: 0, outputs: [{ name: 'result.txt', contentBase64: 'aGk=' }],
    });
    assert.equal(ctx.srv.store.outputs.list(jobId).length, 1);
    ctx.srv.store.jobs.purgeFinishedBefore(Date.now() + 60_000);
    assert.deepEqual(ctx.srv.store.outputs.list(jobId), []);
    p.ws.close();
  } finally {
    await ctx.stop();
  }
});
