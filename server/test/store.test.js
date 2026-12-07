import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openStore } from '../lib/store.js';
import { SCHEMA_VERSION } from '../lib/db.js';
import { DryRunProcessor, createPayoutProcessor, runPayouts } from '../lib/payouts.js';

const LIMITS = { cpusMilli: 1000, memoryMb: 1024, pids: 256, scratchMb: 512, timeoutSecs: 3600, gpu: false };

function job(over = {}) {
  return {
    id: 'job-1', renterId: 'r1', providerId: 'p1', status: 'offered',
    image: `docker.io/library/python@sha256:${'a'.repeat(64)}`, limits: LIMITS, network: 'none',
    payoutAmount: 0.6, createdAt: 1_000, offerExpiresAt: 2_000,
    startedAt: null, completedAt: null, error: null, result: null, billedAmount: null, ...over,
  };
}

test('credits: a reservation is escrowed, a second job cannot overdraw, and settlement happens once', () => {
  const s = openStore(':memory:');
  s.grantCredits('r1', 1, 'unit', 500);
  assert.equal(s.reserveForJob(job({ id: 'a' })), true);
  assert.equal(s.reserveForJob(job({ id: 'b' })), false, 'only 0.4 is still available');
  assert.equal(s.jobs.get('b'), undefined, 'a refused job is not saved');
  assert.deepEqual(s.renterBalance('r1'), { credits: 1, reserved: 0.6, available: 0.4, charged: 0 });

  const settled = s.settleJob(job({ id: 'a' }), 0.25, { now: 600 });
  assert.deepEqual(settled, { renterId: 'r1', billedMicros: 250000, releasedMicros: 350000 });
  assert.equal(s.settleJob(job({ id: 'a' }), 0.6, { now: 700 }), null, 'a settled job cannot be charged again');
  assert.deepEqual(s.renterBalance('r1'), { credits: 0.75, reserved: 0, available: 0.75, charged: 0.25 });
  assert.throws(() => s.grantCredits('r1', -1), RangeError);
  s.close();
});

test('a job can be reserved only once', () => {
  const s = openStore(':memory:');
  s.grantCredits('r1', 5);
  assert.equal(s.reserveForJob(job()), true);
  assert.throws(() => s.reserveForJob(job()), /UNIQUE constraint failed/);
  assert.equal(s.renterBalance('r1').reserved, 0.6, 'the failed attempt left no second hold');
  s.close();
});

test('a charge never exceeds its reservation', () => {
  const s = openStore(':memory:');
  s.grantCredits('r1', 1);
  s.reserveForJob(job({ id: 'c', payoutAmount: 0.1 }));
  const settled = s.settleJob(job({ id: 'c', payoutAmount: 0.1 }), 5);
  assert.equal(settled.billedMicros, 100000);
  assert.equal(s.jobs.get('c').billedAmount, 0.1);
  assert.equal(s.renterBalance('r1').charged, 0.1);
  s.close();
});

test('earnings are pending until paid out, and quarantine holds them until cleared', () => {
  const s = openStore(':memory:');
  s.payouts.add({ jobId: 'e1', providerId: 'p1', amountMicros: 500000, held: false, now: 1 });
  s.payouts.add({ jobId: 'e2', providerId: 'p1', amountMicros: 250000, held: true, now: 2 });
  s.payouts.add({ jobId: 'e3', providerId: 'p2', amountMicros: 100000, held: false, now: 3 });
  let sum = s.payouts.summaryFor('p1');
  assert.equal(sum.pending, 0.5);
  assert.equal(sum.held, 0.25);
  assert.equal(sum.lifetime, 0.75);
  assert.equal(sum.entries.length, 2);

  s.payouts.hold('p1', 4);
  sum = s.payouts.summaryFor('p1');
  assert.equal(sum.pending, 0);
  assert.equal(sum.held, 0.75);

  s.payouts.release('p1', 5);
  assert.equal(s.payouts.summaryFor('p1').pending, 0.75);
  assert.equal(s.payouts.summaryFor('p2').pending, 0.1, 'other providers are untouched');
  s.close();
});

test('payout runs skip batches under $25 unless forced, and dry runs record without moving money', async () => {
  const s = openStore(':memory:');
  s.payouts.add({ jobId: 'd1', providerId: 'p1', amountMicros: 500000, held: false, now: 1 });
  const dry = new DryRunProcessor();
  assert.deepEqual(await runPayouts(s, dry), [], 'under the minimum');
  assert.equal(s.payouts.summaryFor('p1').pending, 0.5);

  const [result] = await runPayouts(s, dry, { force: true });
  assert.equal(result.status, 'recorded');
  assert.equal(result.amountMicros, 500000);
  const sum = s.payouts.summaryFor('p1');
  assert.equal(sum.recorded, 0.5);
  assert.equal(sum.pending, 0);
  assert.equal(s.batches.get(result.batchId).processor, 'dry_run');
  s.close();
});

test('stripe transfers use the batch id as the idempotency key, and an unknown outcome is retried with the same key', async () => {
  const s = openStore(':memory:');
  s.providers.put({ id: 'p1', tokenHash: 'x', stripeAccountId: 'acct_1' });
  s.payouts.add({ jobId: 'w1', providerId: 'p1', amountMicros: 25_500_000, held: false, now: 1 });
  const calls = [];
  const flaky = async (url, init) => {
    calls.push({ url, init });
    if (calls.length === 1) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ id: 'tr_123' }) };
  };
  const processor = createPayoutProcessor({ mode: 'stripe_connect', stripeSecretKey: 'sk_test_example', fetchImpl: flaky });

  const [first] = await runPayouts(s, processor);
  assert.equal(first.status, 'retry_pending');
  assert.equal(s.payouts.summaryFor('p1').batched, 25.5, 'still batched: not lost, not paid twice');
  assert.equal(s.payouts.summaryFor('p1').pending, 0);

  const [second] = await runPayouts(s, processor);
  assert.equal(second.status, 'paid');
  assert.equal(second.externalId, 'tr_123');
  assert.equal(second.batchId, first.batchId, 'the retry reuses the same batch');
  assert.equal(calls[0].init.headers['idempotency-key'], first.batchId);
  assert.equal(calls[1].init.headers['idempotency-key'], first.batchId);
  const body = new URLSearchParams(calls[1].init.body);
  assert.equal(body.get('amount'), '2550', 'amount is sent in cents');
  assert.equal(body.get('destination'), 'acct_1');
  assert.equal(s.payouts.summaryFor('p1').paid, 25.5);
  s.close();
});

test('a refused transfer fails its batch and returns the earnings to pending', async () => {
  const s = openStore(':memory:');
  s.providers.put({ id: 'p2', tokenHash: 'x', stripeAccountId: 'acct_2' });
  s.payouts.add({ jobId: 'x1', providerId: 'p2', amountMicros: 30_000_000, held: false, now: 1 });
  const refuse = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'No such destination' } }) });
  const processor = createPayoutProcessor({ mode: 'stripe_connect', stripeSecretKey: 'sk_test_example', fetchImpl: refuse });
  const [result] = await runPayouts(s, processor);
  assert.equal(result.status, 'failed');
  assert.match(result.error, /No such destination/);
  const sum = s.payouts.summaryFor('p2');
  assert.equal(sum.pending, 30, 'the earnings are owed again');
  assert.equal(sum.batched, 0);
  s.close();
});

test('the database is migrated to the current schema version', () => {
  const s = openStore(':memory:');
  assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  s.close();
});

test('balances, earnings and jobs survive a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volcore-store-'));
  const file = path.join(dir, 'volcore.db');
  try {
    const a = openStore(file);
    a.grantCredits('r9', 2);
    a.reserveForJob(job({ id: 'open', renterId: 'r9', payoutAmount: 0.5 }));
    a.reserveForJob(job({ id: 'done', renterId: 'r9', providerId: 'p9', payoutAmount: 0.3 }));
    a.settleJob(job({ id: 'done', renterId: 'r9', providerId: 'p9', payoutAmount: 0.3 }), 0.2);
    a.close();

    const b = openStore(file);
    assert.deepEqual(b.renterBalance('r9'), { credits: 1.8, reserved: 0.5, available: 1.3, charged: 0.2 });
    assert.equal(b.payouts.summaryFor('p9').pending, 0.2);
    assert.equal(b.settleJob(job({ id: 'done', renterId: 'r9', providerId: 'p9', payoutAmount: 0.3 }), 0.3), null,
      'a settled job stays settled after a restart');
    assert.equal(b.settleJob(job({ id: 'open', renterId: 'r9', payoutAmount: 0.5 }), 0.1).billedMicros, 100000);
    assert.deepEqual(b.renterBalance('r9'), { credits: 1.7, reserved: 0, available: 1.7, charged: 0.3 });
    b.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
