// Provider payouts. Earnings are recorded per completed job (see app.js); this
// module turns the pending ledger into batched transfers.
//
// Money only moves when VOLCORE_PAYOUT_MODE=stripe_connect. The default
// 'dry_run' processor closes out the same batches but moves nothing, so the
// ledger can be checked before any real transfer is made.
//
// Idempotency: every batch id is sent to Stripe as the Idempotency-Key. A batch
// whose outcome is unknown (timeout, 5xx, crash) stays 'creating' and the next
// run retries it with the same key, so a retry cannot pay twice. A definitive
// refusal fails the batch and returns its jobs to 'pending'.
//
// Stripe keeps idempotency keys for 24 hours. A batch still 'creating' after
// that needs a manual check in the Stripe dashboard before it is retried.

import crypto from 'node:crypto';

export const CENTS_PER_MICRO = 10_000;      // ledger amounts are USD micro-units
export const DEFAULT_MIN_PAYOUT_MICROS = 25_000_000; // $25.00 (covers Stripe Express monthly/payout overhead)

export class PayoutError extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.name = 'PayoutError';
    this.retryable = retryable;
  }
}

/** Default processor: no money moves. Batches end as 'recorded'. */
export class DryRunProcessor {
  name = 'dry_run';
  movesMoney = false;
  async transfer() { return { externalId: null }; }
}

/** Stripe Connect: one transfer per batch to the provider's connected account. */
export class StripeConnectProcessor {
  name = 'stripe_connect';
  movesMoney = true;

  constructor({ secretKey, fetchImpl = globalThis.fetch, timeoutMs = 15_000, apiBase = 'https://api.stripe.com' }) {
    if (!secretKey) throw new Error('stripe_connect payouts need STRIPE_SECRET_KEY');
    this.secretKey = secretKey;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.apiBase = apiBase;
  }

  async transfer({ batchId, providerId, destination, amountCents }) {
    if (!destination) throw new PayoutError('provider has no payout account');
    const body = new URLSearchParams({
      amount: String(amountCents),
      currency: 'usd',
      destination,
      description: 'Volcore compute payout',
    });
    body.set('metadata[batch_id]', batchId);
    body.set('metadata[provider_id]', providerId);

    let res;
    try {
      res = await this.fetchImpl(`${this.apiBase}/v1/transfers`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.secretKey}`,
          'content-type': 'application/x-www-form-urlencoded',
          'idempotency-key': batchId,
        },
        body: body.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new PayoutError('payment provider did not respond', { retryable: true });
    }

    const data = await res.json().catch(() => ({}));
    if (res.ok && typeof data.id === 'string') return { externalId: data.id };
    const detail = typeof data?.error?.message === 'string' ? data.error.message.slice(0, 200) : `HTTP ${res.status}`;
    throw new PayoutError(`payment provider rejected the transfer: ${detail}`, {
      retryable: res.status === 409 || res.status === 429 || res.status >= 500,
    });
  }
}

export function createPayoutProcessor({ mode = 'dry_run', stripeSecretKey, fetchImpl } = {}) {
  if (mode === 'dry_run') return new DryRunProcessor();
  if (mode === 'stripe_connect') return new StripeConnectProcessor({ secretKey: stripeSecretKey, fetchImpl });
  throw new Error(`unknown payout mode "${mode}"; use dry_run or stripe_connect`);
}

const running = new WeakSet(); // one run per store at a time

/**
 * Settles unfinished batches, then opens a batch for every provider whose
 * pending earnings reach minMicros (or any amount with force).
 * Returns one result per batch touched by this run.
 */
export async function runPayouts(store, processor, { minMicros = DEFAULT_MIN_PAYOUT_MICROS, force = false } = {}) {
  if (running.has(store)) throw new PayoutError('a payout run is already in progress');
  running.add(store);
  try {
    const results = [];
    for (const batch of store.batches.listUnfinished()) {
      results.push(await settle(store, processor, batch));
    }
    for (const { provider_id: providerId } of store.payouts.owedByProvider()) {
      // A host without a connected account cannot receive money yet. Its earnings
      // wait as pending instead of opening a batch that would fail every run.
      if (processor.movesMoney && !store.providers.get(providerId)?.stripeAccountId) continue;
      const batch = store.transaction(() => claimBatch(store, processor, providerId, { minMicros, force }));
      if (batch) results.push(await settle(store, processor, batch));
    }
    return results;
  } finally {
    running.delete(store);
  }
}

/** Moves a provider's pending jobs into a new batch. Runs inside a transaction. */
function claimBatch(store, processor, providerId, { minMicros, force }) {
  const rows = store.payouts.pendingFor(providerId);
  const total = rows.reduce((sum, r) => sum + r.amount_micros, 0);
  const amountCents = Math.floor(total / CENTS_PER_MICRO);
  if (amountCents < 1 || (!force && total < minMicros)) return null;

  // Sub-cent remainders in a batch are not paid. The amount is at most one cent per batch.
  const batch = {
    id: crypto.randomUUID(),
    providerId,
    amountMicros: amountCents * CENTS_PER_MICRO,
    processor: processor.name,
  };
  const now = Date.now();
  store.batches.create({ ...batch, now });
  store.payouts.claimForBatch(rows.map((r) => r.job_id), batch.id, now);
  return batch;
}

async function settle(store, processor, batch) {
  const provider = store.providers.get(batch.providerId);
  const summary = { batchId: batch.id, providerId: batch.providerId, amountMicros: batch.amountMicros };
  try {
    const { externalId } = await processor.transfer({
      batchId: batch.id,
      providerId: batch.providerId,
      destination: provider?.stripeAccountId ?? null,
      amountCents: batch.amountMicros / CENTS_PER_MICRO,
    });
    const final = processor.movesMoney ? 'paid' : 'recorded';
    const now = Date.now();
    store.transaction(() => {
      store.batches.setOutcome(batch.id, { status: final, externalId, now });
      store.payouts.settleBatch(batch.id, final, now);
    });
    return { ...summary, status: final, processor: processor.name, externalId };
  } catch (err) {
    const message = String(err?.message ?? 'payout failed').slice(0, 300);
    const now = Date.now();
    if (err instanceof PayoutError && !err.retryable) {
      store.transaction(() => {
        store.batches.setOutcome(batch.id, { status: 'failed', error: message, now });
        store.payouts.releaseFailedBatch(batch.id, now);
      });
      return { ...summary, status: 'failed', error: message };
    }
    // Outcome unknown: leave the batch 'creating' so the next run retries it with the same key.
    store.batches.setOutcome(batch.id, { status: 'creating', error: message, now });
    return { ...summary, status: 'retry_pending', error: message };
  }
}
