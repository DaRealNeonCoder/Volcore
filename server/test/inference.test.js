import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { openStore } from '../lib/store.js';

const INTERNAL_KEY = 'i'.repeat(32);
const ADMIN_KEY = 'a'.repeat(32);

function makeSigningKey() {
  return crypto.generateKeyPairSync('ed25519').privateKey;
}

async function startServer(opts = {}) {
  const store = opts.store ?? openStore(':memory:');
  const { server, live } = createVolcoreServer({
    signingKey: makeSigningKey(),
    internalApiKey: INTERNAL_KEY,
    adminApiKey: ADMIN_KEY,
    store,
    enrollLimit: { windowMs: 60_000, max: 100 },
    log: { warn() {}, error() {}, info() {} },
    ...opts,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    wsUrl: `ws://127.0.0.1:${port}/ws/provider`,
    store,
    live,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

async function connectProvider(srv, { offer, hardware, tier } = {}) {
  const enrollRes = await fetch(`${srv.base}/api/providers/enroll`, { method: 'POST' });
  assert.equal(enrollRes.status, 201);
  const creds = await enrollRes.json();
  if (tier) {
    srv.store.providers.update(creds.providerId, (r) => { r.tier = tier; });
  }
  const ws = new WebSocket(srv.wsUrl);
  const inbox = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    const idx = waiters.findIndex((w) => w.event === msg.event);
    if (idx >= 0) {
      const [w] = waiters.splice(idx, 1);
      w.resolve(msg.data);
    } else {
      inbox.push(msg);
    }
  });
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  const waitFor = (event, timeoutMs = 4000) => {
    const idx = inbox.findIndex((m) => m.event === event);
    if (idx >= 0) return Promise.resolve(inbox.splice(idx, 1)[0].data);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
      waiters.push({
        event,
        resolve: (data) => {
          clearTimeout(timer);
          resolve(data);
        },
      });
    });
  };
  const send = (event, data) => ws.send(JSON.stringify({ event, data }));
  send('auth', creds);
  await waitFor('auth_ok');
  send('provider_register', {
    hardware: hardware ?? { cpuName: 'Test CPU', cpuCores: 8, ramTotalGb: 32, gpuName: 'RTX 4090', gpuMemoryGb: 24, os: 'Windows' },
    inference: offer ?? null,
  });
  await new Promise((r) => setTimeout(r, 30));
  return { ...creds, ws, send, waitFor, close: () => ws.close() };
}

function renterHeaders(renterId, extra = {}) {
  return {
    authorization: `Bearer ${INTERNAL_KEY}`,
    'x-volcore-renter': renterId,
    'content-type': 'application/json',
    ...extra,
  };
}

test('provider advertises a local model without Docker sandbox and /v1/models lists it', async () => {
  const srv = await startServer();
  try {
    const prov = await connectProvider(srv, {
      offer: {
        modelId: 'Qwen3-14B',
        displayName: 'Qwen3 14B',
        quant: 'Q4_K_M',
        contextLength: 8192,
        maxOutputTokens: 2048,
        inputPerMillion: 0.20,
        outputPerMillion: 0.80,
      },
    });

    const modelsRes = await fetch(`${srv.base}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const list = await modelsRes.json();
    assert.equal(list.object, 'list');
    assert.equal(list.data.length, 1);
    assert.equal(list.data[0].id, 'Qwen3-14B');
    assert.equal(list.data[0].owned_by, 'volcore');
    assert.equal(list.data[0].volcore.pricing.inputPerMillion, 0.20);
    assert.equal(list.data[0].volcore.pricing.outputPerMillion, 0.80);
    assert.equal(list.data[0].volcore.providersAvailable, 1);

    const singleRes = await fetch(`${srv.base}/v1/models/qwen3-14b`);
    assert.equal(singleRes.status, 200);
    const single = await singleRes.json();
    assert.equal(single.id, 'Qwen3-14B');

    prov.close();
  } finally {
    await srv.close();
  }
});

test('non-streaming chat completion escrows, settles exact token cost, and credits provider payout ledger', async () => {
  const srv = await startServer();
  try {
    srv.store.grantCredits('renter_1', 5.0, 'test grant');
    const prov = await connectProvider(srv, {
      offer: {
        modelId: 'Qwen3-8B',
        quant: 'Q4_K_M',
        contextLength: 4096,
        maxOutputTokens: 1024,
        inputPerMillion: 0.50,
        outputPerMillion: 1.00,
      },
    });

    const offerPromise = prov.waitFor('inference_offer');
    const reqPromise = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_1'),
      body: JSON.stringify({
        model: 'Qwen3-8B',
        messages: [{ role: 'user', content: 'Say hello in one sentence.' }],
        max_tokens: 128,
      }),
    });

    const offer = await offerPromise;
    assert.equal(offer.stream, false);
    assert.equal(offer.payload.max_tokens, 128);

    // While in flight, credits should be reserved.
    const midBal = srv.store.renterBalance('renter_1');
    assert.ok(midBal.reserved > 0, 'reservation must be held while in flight');

    const replyText = 'Hello! Welcome to the Volcore local model marketplace.';
    prov.send('inference_done', {
      requestId: offer.requestId,
      response: {
        id: 'chatcmpl-local',
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: 'volcore',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: replyText },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32 },
      },
    });

    const res = await reqPromise;
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.model, 'Qwen3-8B');
    assert.equal(body.choices[0].message.content, replyText);
    assert.deepEqual(body.usage, { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32 });

    // Exact cost: 20 * 0.50 + 12 * 1.00 = 22 micros = $0.000022
    const endBal = srv.store.renterBalance('renter_1');
    assert.equal(endBal.reserved, 0);
    assert.equal(endBal.charged, 0.000022);

    const earnings = srv.store.payouts.summaryFor(prov.providerId);
    assert.equal(earnings.pending, 0.000022);

    prov.close();
  } finally {
    await srv.close();
  }
});

test('streaming chat completion forwards SSE chunks, usage, and [DONE] and settles accurately', async () => {
  const srv = await startServer();
  try {
    srv.store.grantCredits('renter_stream', 2.0, 'test');
    const prov = await connectProvider(srv, {
      offer: {
        modelId: 'Qwen3-4B',
        contextLength: 4096,
        maxOutputTokens: 512,
        inputPerMillion: 0.25,
        outputPerMillion: 0.50,
      },
    });

    const offerPromise = prov.waitFor('inference_offer');
    const reqPromise = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_stream'),
      body: JSON.stringify({
        model: 'Qwen3-4B',
        stream: true,
        messages: [{ role: 'user', content: 'Count to three.' }],
      }),
    });

    const offer = await offerPromise;
    assert.equal(offer.stream, true);

    prov.send('inference_chunk', {
      requestId: offer.requestId,
      chunk: {
        id: 'c1',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { role: 'assistant', content: 'One, ' }, finish_reason: null }],
      },
    });
    prov.send('inference_chunk', {
      requestId: offer.requestId,
      chunk: {
        id: 'c1',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { content: 'two, three!' }, finish_reason: 'stop' }],
      },
    });
    prov.send('inference_done', {
      requestId: offer.requestId,
      usage: { prompt_tokens: 16, completion_tokens: 6 },
    });

    const res = await reqPromise;
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
    const text = await res.text();
    assert.match(text, /One, /);
    assert.match(text, /two, three!/);
    assert.match(text, /"total_tokens":22/);
    assert.match(text, /data: \[DONE\]/);

    // 16 * 0.25 + 6 * 0.50 = 4 + 3 = 7 micros = $0.000007
    const bal = srv.store.renterBalance('renter_stream');
    assert.equal(bal.reserved, 0);
    assert.equal(bal.charged, 0.000007);

    prov.close();
  } finally {
    await srv.close();
  }
});

test('insufficient credits are refused with 402 insufficient_quota before contacting the provider', async () => {
  const srv = await startServer();
  try {
    const prov = await connectProvider(srv, {
      offer: { modelId: 'Qwen3-14B', inputPerMillion: 1.0, outputPerMillion: 2.0 },
    });

    const res = await fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('broke_renter'),
      body: JSON.stringify({
        model: 'Qwen3-14B',
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    });
    assert.equal(res.status, 402);
    const body = await res.json();
    assert.equal(body.error.code, 'insufficient_quota');

    prov.close();
  } finally {
    await srv.close();
  }
});

test('dishonest provider inflating completion_tokens is capped by actual delivered output', async () => {
  const srv = await startServer();
  try {
    srv.store.grantCredits('renter_cap', 10.0, 'test');
    const prov = await connectProvider(srv, {
      offer: { modelId: 'Qwen3-14B', maxOutputTokens: 2048, inputPerMillion: 1.0, outputPerMillion: 1.0 },
    });

    const offerPromise = prov.waitFor('inference_offer');
    const reqPromise = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_cap'),
      body: JSON.stringify({
        model: 'Qwen3-14B',
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 2048,
      }),
    });

    const offer = await offerPromise;
    prov.send('inference_done', {
      requestId: offer.requestId,
      response: {
        choices: [{ index: 0, message: { role: 'assistant', content: 'Hello!' }, finish_reason: 'stop' }],
        // Maliciously claim 999,999 completion tokens for a 6-char response!
        usage: { prompt_tokens: 10, completion_tokens: 999_999 },
      },
    });

    const res = await reqPromise;
    assert.equal(res.status, 200);
    const body = await res.json();
    // 6 chars -> plausible upper bound is ceil(6 / 1.5) + 32 = 36 tokens, nowhere near 999,999 or 2048.
    assert.ok(body.usage.completion_tokens <= 40, `expected capped completion tokens, got ${body.usage.completion_tokens}`);

    prov.close();
  } finally {
    await srv.close();
  }
});

test('provider error or disconnect refunds 100% of the renter reservation', async () => {
  const srv = await startServer();
  try {
    srv.store.grantCredits('renter_refund', 1.0, 'test');
    const prov = await connectProvider(srv, {
      offer: { modelId: 'Qwen3-8B', inputPerMillion: 0.5, outputPerMillion: 1.0 },
    });

    const offerPromise = prov.waitFor('inference_offer');
    const reqPromise = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_refund'),
      body: JSON.stringify({
        model: 'Qwen3-8B',
        messages: [{ role: 'user', content: 'Crash test' }],
      }),
    });

    await offerPromise;
    prov.close();

    const res = await reqPromise;
    assert.equal(res.status, 502);
    const bal = srv.store.renterBalance('renter_refund');
    assert.equal(bal.reserved, 0);
    assert.equal(bal.charged, 0);
    assert.equal(bal.available, 1.0);
  } finally {
    await srv.close();
  }
});

test('routing prefers verified tier, supports model@providerId targeting, and returns 404 for unknown models', async () => {
  const srv = await startServer();
  try {
    srv.store.grantCredits('renter_route', 5.0, 'test');
    const community = await connectProvider(srv, {
      tier: 'community',
      offer: { modelId: 'Qwen3-14B', inputPerMillion: 0.10, outputPerMillion: 0.20 },
    });
    const verified = await connectProvider(srv, {
      tier: 'verified',
      offer: { modelId: 'Qwen3-14B', inputPerMillion: 0.20, outputPerMillion: 0.40 },
    });

    // Auto-route picks verified provider
    const verOffer = verified.waitFor('inference_offer');
    const autoReq = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_route'),
      body: JSON.stringify({ model: 'Qwen3-14B', messages: [{ role: 'user', content: 'Auto' }] }),
    });
    const o1 = await verOffer;
    verified.send('inference_done', {
      requestId: o1.requestId,
      response: { choices: [{ index: 0, message: { role: 'assistant', content: 'From verified' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } },
    });
    const r1 = await autoReq;
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('x-volcore-provider'), verified.providerId);

    // Explicit model@providerId targets the community provider
    const comOffer = community.waitFor('inference_offer');
    const pinnedReq = fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_route'),
      body: JSON.stringify({ model: `Qwen3-14B@${community.providerId}`, messages: [{ role: 'user', content: 'Pinned' }] }),
    });
    const o2 = await comOffer;
    community.send('inference_done', {
      requestId: o2.requestId,
      response: { choices: [{ index: 0, message: { role: 'assistant', content: 'From community' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } },
    });
    const r2 = await pinnedReq;
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-volcore-provider'), community.providerId);

    // Unknown model returns 404 model_not_found
    const r3 = await fetch(`${srv.base}/api/renter/v1/chat/completions`, {
      method: 'POST',
      headers: renterHeaders('renter_route'),
      body: JSON.stringify({ model: 'nonexistent-model', messages: [{ role: 'user', content: 'Hi' }] }),
    });
    assert.equal(r3.status, 404);
    const errBody = await r3.json();
    assert.equal(errBody.error.code, 'model_not_found');

    community.close();
    verified.close();
  } finally {
    await srv.close();
  }
});
