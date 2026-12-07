import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

import { createVolcoreServer } from '../app.js';
import { privateKeyFromSeed } from '../lib/signing.js';
import { openStore } from '../lib/store.js';
import { runPayouts } from '../lib/payouts.js';
import { hashToken } from '../lib/auth.js';

const SEED = Buffer.alloc(32, 7).toString('base64');
const INTERNAL = 'i'.repeat(40);
const ADMIN = 'a'.repeat(40);
const quietLog = { warn() {}, error() {}, log() {} };
const RETURN_URL = 'https://volcore.example/host/payouts/return';
const REFRESH_URL = 'https://volcore.example/host/payouts/refresh';

// A stand-in for api.stripe.com. Records every call so tests can check the
// exact parameters, idempotency key and account used.
function fakeStripe() {
  const state = { calls: [], created: 0, payoutsEnabled: false };
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    state.calls.push({
      method: init.method,
      path: u.pathname,
      params: init.body && init.headers?.['content-type'] !== 'application/json' ? new URLSearchParams(init.body) : null,
      json: init.body && init.headers?.['content-type'] === 'application/json' ? JSON.parse(init.body) : null,
      headers: init.headers,
    });
    if (u.pathname === '/v2/core/accounts' && init.method === 'POST') {
      state.created += 1;
      return Response.json({ id: 'acct_test_1' });
    }
    if (u.pathname === '/v1/accounts/acct_test_1' && init.method === 'GET') {
      return Response.json({ id: 'acct_test_1', payouts_enabled: state.payoutsEnabled, details_submitted: true });
    }
    if (u.pathname === '/v1/account_links' && init.method === 'POST') {
      return Response.json({ url: 'https://connect.stripe.com/setup/test', expires_at: 1_900_000_000 });
    }
    return Response.json({ error: { message: 'unexpected request in test' } }, { status: 404 });
  };
  return { fetchImpl, state };
}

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

const adminHeaders = { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` };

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

test('admin creates invite codes; the code is shown once and never listed', async () => {
  const t = await startServer();
  try {
    const res = await fetch(`${t.base}/api/admin/invites`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ label: 'Partner A' }),
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.tier, 'verified', 'invites default to the verified tier');
    assert.ok(created.code.length >= 40, 'the code is a long random value');

    const list = await (await fetch(`${t.base}/api/admin/invites`, { headers: { authorization: `Bearer ${ADMIN}` } })).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].label, 'Partner A');
    assert.equal(list[0].code, undefined, 'the list never includes the code');
    assert.equal(list[0].codeHash, undefined);

    const withInternal = await fetch(`${t.base}/api/admin/invites`, { headers: { authorization: `Bearer ${INTERNAL}` } });
    assert.ok(withInternal.status >= 400, 'the renter/website key cannot manage invites');

    const bad = await fetch(`${t.base}/api/admin/invites`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ label: 'x', expiresInDays: 365 }),
    });
    assert.equal(bad.status, 400);
  } finally {
    await t.stop();
  }
});

test('a provider redeems an invite over its socket and becomes verified; a code works once', async () => {
  const t = await startServer();
  try {
    const invite = await (await fetch(`${t.base}/api/admin/invites`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ label: 'Partner B' }),
    })).json();

    const creds = await enroll(t.base);
    const p = await connectProvider(t.wsBase, creds);
    p.send('redeem_invite', { code: invite.code });
    assert.deepEqual(await p.next('invite_result'), { ok: true, tier: 'verified' });
    assert.equal(t.srv.store.providers.get(creds.providerId).tier, 'verified');

    const other = await enroll(t.base);
    const second = await connectProvider(t.wsBase, other);
    second.send('redeem_invite', { code: invite.code });
    const again = await second.next('invite_result');
    assert.equal(again.ok, false, 'a used code is refused');
    assert.equal(t.srv.store.providers.get(other.providerId).tier, 'community');

    p.ws.close();
    second.ws.close();
  } finally {
    await t.stop();
  }
});

test('expired and revoked invites are refused, and a used invite cannot be revoked', async () => {
  const t = await startServer();
  try {
    const now = Date.now();
    t.srv.store.invites.add({
      id: 'inv_expired', codeHash: hashToken('expired-code'), tier: 'verified', label: 'old',
      createdAt: now - 2_000, expiresAt: now - 1_000,
    });
    const creds = await enroll(t.base);
    const p = await connectProvider(t.wsBase, creds);
    p.send('redeem_invite', { code: 'expired-code' });
    assert.equal((await p.next('invite_result')).ok, false, 'an expired code is refused');

    const revokable = await (await fetch(`${t.base}/api/admin/invites`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ label: 'Revoked' }),
    })).json();
    const del = await fetch(`${t.base}/api/admin/invites/${revokable.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ADMIN}` } });
    assert.equal(del.status, 200);
    p.send('redeem_invite', { code: revokable.code });
    assert.equal((await p.next('invite_result')).ok, false, 'a revoked code is refused');

    const used = await (await fetch(`${t.base}/api/admin/invites`, {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ label: 'Used' }),
    })).json();
    p.send('redeem_invite', { code: used.code });
    assert.equal((await p.next('invite_result')).ok, true);
    const delUsed = await fetch(`${t.base}/api/admin/invites/${used.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ADMIN}` } });
    assert.equal(delUsed.status, 404, 'a redeemed invite is part of the record and cannot be revoked');

    p.ws.close();
  } finally {
    await t.stop();
  }
});

test('payout accounts are unavailable when the server is not in stripe_connect mode', async () => {
  const t = await startServer({ payoutMode: 'dry_run' });
  try {
    const creds = await enroll(t.base);
    const p = await connectProvider(t.wsBase, creds);
    p.send('payout_account_request', {});
    const reply = await p.next('payout_account');
    assert.equal(reply.status, 'unavailable');
    p.ws.close();
  } finally {
    await t.stop();
  }
});

test('stripe onboarding creates one connected account, then reports ready once Stripe enables payouts', async () => {
  const stripe = fakeStripe();
  const t = await startServer({
    payoutMode: 'stripe_connect', stripeSecretKey: 'sk_test_example', fetchImpl: stripe.fetchImpl,
    payoutOnboarding: { returnUrl: RETURN_URL, refreshUrl: REFRESH_URL, country: 'US' },
    payoutRequestCooldownMs: 0,
  });
  try {
    const creds = await enroll(t.base);
    const p = await connectProvider(t.wsBase, creds);

    // First request: create the account and return an onboarding link.
    p.send('payout_account_request', {});
    const first = await p.next('payout_account');
    assert.equal(first.status, 'onboarding');
    assert.equal(first.url, 'https://connect.stripe.com/setup/test');
    assert.equal(stripe.state.created, 1);
    const create = stripe.state.calls.find((c) => c.path === '/v2/core/accounts' && c.method === 'POST');
    assert.equal(create.headers['idempotency-key'], `acct-${creds.providerId}`, 'account creation is idempotent per host');
    assert.equal(create.json.dashboard, 'express');
    assert.equal(create.json.metadata.provider_id, creds.providerId);
    assert.equal(create.json.configuration.recipient.capabilities.stripe_balance.stripe_transfers.requested, true);
    const link = stripe.state.calls.find((c) => c.path === '/v1/account_links');
    assert.equal(link.params.get('account'), 'acct_test_1');
    assert.equal(link.params.get('type'), 'account_onboarding');
    assert.equal(link.params.get('return_url'), RETURN_URL);
    assert.equal(link.params.get('refresh_url'), REFRESH_URL);
    assert.equal(t.srv.store.providers.get(creds.providerId).stripeAccountId, 'acct_test_1');

    // Still not enabled: a new link for the same account, no second account.
    p.send('payout_account_request', {});
    assert.equal((await p.next('payout_account')).status, 'onboarding');
    assert.equal(stripe.state.created, 1, 'a host never gets a second account');

    // Stripe now enables payouts: the host is ready and no link is needed.
    stripe.state.payoutsEnabled = true;
    const linksBefore = stripe.state.calls.filter((c) => c.path === '/v1/account_links').length;
    p.send('payout_account_request', {});
    assert.deepEqual(await p.next('payout_account'), { status: 'ready' });
    assert.equal(stripe.state.calls.filter((c) => c.path === '/v1/account_links').length, linksBefore);

    p.ws.close();
  } finally {
    await t.stop();
  }
});

test('a host cannot trigger Stripe lookups faster than the cooldown allows', async () => {
  const stripe = fakeStripe();
  const t = await startServer({
    payoutMode: 'stripe_connect', stripeSecretKey: 'sk_test_example', fetchImpl: stripe.fetchImpl,
    payoutOnboarding: { returnUrl: RETURN_URL, refreshUrl: REFRESH_URL },
  });
  try {
    const creds = await enroll(t.base);
    const p = await connectProvider(t.wsBase, creds);
    p.send('payout_account_request', {});
    assert.equal((await p.next('payout_account')).status, 'onboarding');
    p.send('payout_account_request', {});
    const again = await p.next('payout_account');
    assert.equal(again.status, 'error', 'the second request right after the first is refused');
    assert.equal(stripe.state.calls.filter((c) => c.path === '/v1/accounts/acct_test_1').length, 0);
    assert.equal(stripe.state.calls.filter((c) => c.path === '/v2/core/accounts' && c.method === 'POST').length, 1);
    p.ws.close();
  } finally {
    await t.stop();
  }
});

test('payouts wait for hosts that have no connected account yet', async () => {
  const store = openStore(':memory:');
  store.payouts.add({ jobId: 'job_1', providerId: 'prov_unlinked', amountMicros: 2_000_000, held: false, now: Date.now() });
  let transferred = 0;
  const processor = {
    name: 'stripe_connect',
    movesMoney: true,
    async transfer() { transferred += 1; return { externalId: 'tr_x' }; },
  };
  const results = await runPayouts(store, processor, { force: true });
  assert.deepEqual(results, [], 'no batch is opened for a host without an account');
  assert.equal(transferred, 0);
  assert.equal(store.payouts.summaryFor('prov_unlinked').pending, 2, 'the earnings stay pending');
  store.close();
});
