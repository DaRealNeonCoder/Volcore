// Server persistence. Everything that must survive a restart (providers,
// invites, jobs, renter output files, the payout ledger) is in SQLite. Live
// WebSocket connections are not stored; they belong to this process.

import fs from 'node:fs';
import { openDatabase, withTransaction } from './db.js';

export const TRUST = {
  initial: 50,
  max: 100,
  completed: +1,
  providerFault: -5,
  tamper: -50,
};

export function adjustTrust(record, delta) {
  record.trustScore = Math.max(0, Math.min(TRUST.max, (record.trustScore ?? TRUST.initial) + delta));
}

// --- value mapping ----------------------------------------------------------

const parseJson = (s) => (s === null || s === undefined ? null : JSON.parse(s));
const toJson = (v) => (v === null || v === undefined ? null : JSON.stringify(v));
const flag = (v) => (v ? 1 : 0);
const toMicros = (usd) => Math.round(usd * 1e6);
const fromMicros = (m) => (m === null || m === undefined ? null : m / 1e6);

/** INSERT ... ON CONFLICT(key) DO UPDATE for a row object keyed by column name. */
function upsertSql(table, key, columns) {
  const sets = columns.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`).join(', ');
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => `@${c}`).join(', ')})
    ON CONFLICT(${key}) DO UPDATE SET ${sets}`;
}

// --- providers --------------------------------------------------------------

const PROVIDER_COLUMNS = ['id', 'token_hash', 'tier', 'trust_score', 'quarantined', 'quarantine_reason',
  'quarantined_at', 'completed_jobs', 'hardware_json', 'last_seen', 'stripe_account_id', 'created_at',
  'owner_renter_id'];

const providerFromRow = (r) => r && ({
  id: r.id,
  tokenHash: r.token_hash,
  tier: r.tier,
  trustScore: r.trust_score,
  quarantined: r.quarantined === 1,
  quarantineReason: r.quarantine_reason,
  quarantinedAt: r.quarantined_at,
  completedJobs: r.completed_jobs,
  hardware: parseJson(r.hardware_json),
  lastSeen: r.last_seen,
  stripeAccountId: r.stripe_account_id,
  createdAt: r.created_at,
  ownerRenterId: r.owner_renter_id ?? null,
});

const providerToRow = (p) => ({
  id: p.id,
  token_hash: p.tokenHash,
  tier: p.tier ?? 'community',
  trust_score: p.trustScore ?? TRUST.initial,
  quarantined: flag(p.quarantined),
  quarantine_reason: p.quarantineReason ?? null,
  quarantined_at: p.quarantinedAt ?? null,
  completed_jobs: p.completedJobs ?? 0,
  hardware_json: toJson(p.hardware ?? null),
  last_seen: p.lastSeen ?? null,
  stripe_account_id: p.stripeAccountId ?? null,
  created_at: p.createdAt ?? Date.now(),
  owner_renter_id: p.ownerRenterId ?? null,
});

class ProviderRepo {
  constructor(db) {
    this.byId = db.prepare('SELECT * FROM providers WHERE id = ?');
    this.every = db.prepare('SELECT * FROM providers ORDER BY created_at');
    this.byOwner = db.prepare('SELECT * FROM providers WHERE owner_renter_id = ? ORDER BY created_at');
    this.upsert = db.prepare(upsertSql('providers', 'id', PROVIDER_COLUMNS));
  }

  get(id) { return providerFromRow(this.byId.get(String(id))); }
  list() { return this.every.all().map(providerFromRow); }
  listOwnedBy(renterId) { return this.byOwner.all(String(renterId)).map(providerFromRow); }
  put(record) { this.upsert.run(providerToRow(record)); return record; }

  /** Read-modify-write. Safe because callers run synchronously inside one process. */
  update(id, fn) {
    const r = this.get(id);
    if (!r) return undefined;
    fn(r);
    this.put(r);
    return r;
  }
}

// --- invites (verified-tier onboarding) -------------------------------------

class InviteRepo {
  constructor(db) {
    this.db = db;
    this.create = db.prepare(`INSERT INTO invites (id, code_hash, tier, label, created_at, expires_at)
      VALUES (@id, @code_hash, @tier, @label, @created_at, @expires_at)`);
    this.byHash = db.prepare('SELECT * FROM invites WHERE code_hash = ?');
    this.markRedeemed = db.prepare('UPDATE invites SET redeemed_by = ?, redeemed_at = ? WHERE id = ?');
    this.every = db.prepare(`SELECT id, label, tier, created_at, expires_at, redeemed_by, redeemed_at
      FROM invites ORDER BY created_at DESC`);
    this.revokeUnused = db.prepare('DELETE FROM invites WHERE id = ? AND redeemed_by IS NULL');
  }

  add({ id, codeHash, tier, label, createdAt, expiresAt }) {
    this.create.run({ id, code_hash: codeHash, tier, label, created_at: createdAt, expires_at: expiresAt });
  }

  /** Must run inside a transaction together with the provider insert it authorises. */
  redeem(codeHash, redeemedBy, now) {
    const row = this.byHash.get(codeHash);
    if (!row || row.redeemed_by !== null || row.expires_at <= now) return null;
    this.markRedeemed.run(redeemedBy, now, row.id);
    return { id: row.id, tier: row.tier };
  }

  list() {
    return this.every.all().map((r) => ({
      id: r.id, label: r.label, tier: r.tier, createdAt: r.created_at, expiresAt: r.expires_at,
      redeemedBy: r.redeemed_by, redeemedAt: r.redeemed_at,
    }));
  }

  /** Only unused invites can be revoked; redeemed ones are part of the record. */
  revoke(id) { return this.revokeUnused.run(id).changes; }
}

// --- host link codes (website account <-> host machine) --------------------

class LinkCodeRepo {
  constructor(db) {
    this.insert = db.prepare(`INSERT INTO host_link_codes (code_hash, provider_id, created_at, expires_at)
      VALUES (@code_hash, @provider_id, @created_at, @expires_at)`);
    this.byHash = db.prepare('SELECT * FROM host_link_codes WHERE code_hash = ?');
    this.clearUnused = db.prepare('DELETE FROM host_link_codes WHERE provider_id = ? AND used_at IS NULL');
    this.pruneExpired = db.prepare('DELETE FROM host_link_codes WHERE expires_at <= ?');
    this.setUsed = db.prepare('UPDATE host_link_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL');
  }

  /** A host has one live code at a time: a new request replaces the old one. */
  issue({ codeHash, providerId, now, expiresAt }) {
    this.pruneExpired.run(now);
    this.clearUnused.run(providerId);
    this.insert.run({ code_hash: codeHash, provider_id: providerId, created_at: now, expires_at: expiresAt });
  }

  /** The provider a code links to, or null when it is unknown, used or expired. */
  find(codeHash, now) {
    const row = this.byHash.get(codeHash);
    if (!row || row.used_at !== null || row.expires_at <= now) return null;
    return row.provider_id;
  }

  /** Returns true only for the call that consumed the code. */
  consume(codeHash, now) { return this.setUsed.run(now, codeHash).changes === 1; }
}

// --- renter favorites ---------------------------------------------------------

class FavoriteRepo {
  constructor(db) {
    this.add = db.prepare('INSERT OR IGNORE INTO renter_favorites (renter_id, provider_id, created_at) VALUES (?, ?, ?)');
    this.remove = db.prepare('DELETE FROM renter_favorites WHERE renter_id = ? AND provider_id = ?');
    this.forRenter = db.prepare('SELECT provider_id, created_at FROM renter_favorites WHERE renter_id = ? ORDER BY created_at DESC');
  }

  put(renterId, providerId, now) { this.add.run(renterId, providerId, now); }
  delete(renterId, providerId) { return this.remove.run(renterId, providerId).changes; }
  listFor(renterId) {
    return this.forRenter.all(renterId).map((r) => ({ providerId: r.provider_id, savedAt: r.created_at }));
  }
}

// --- jobs -------------------------------------------------------------------

const JOB_COLUMNS = ['id', 'renter_id', 'provider_id', 'status', 'image', 'limits_json', 'network',
  'payout_amount_micros', 'billed_amount_micros', 'created_at', 'offer_expires_at', 'started_at',
  'completed_at', 'error', 'result_json'];

const jobFromRow = (r) => r && ({
  id: r.id,
  renterId: r.renter_id,
  providerId: r.provider_id,
  status: r.status,
  image: r.image,
  limits: JSON.parse(r.limits_json),
  network: r.network,
  payoutAmount: fromMicros(r.payout_amount_micros),
  billedAmount: fromMicros(r.billed_amount_micros),
  createdAt: r.created_at,
  offerExpiresAt: r.offer_expires_at,
  startedAt: r.started_at,
  completedAt: r.completed_at,
  error: r.error,
  result: parseJson(r.result_json),
});

const jobToRow = (j) => ({
  id: j.id,
  renter_id: j.renterId,
  provider_id: j.providerId,
  status: j.status,
  image: j.image,
  limits_json: JSON.stringify(j.limits),
  network: j.network,
  payout_amount_micros: toMicros(j.payoutAmount),
  billed_amount_micros: j.billedAmount === null || j.billedAmount === undefined ? null : toMicros(j.billedAmount),
  created_at: j.createdAt,
  offer_expires_at: j.offerExpiresAt,
  started_at: j.startedAt ?? null,
  completed_at: j.completedAt ?? null,
  error: j.error ?? null,
  result_json: toJson(j.result ?? null),
});

const IN_FLIGHT = ['offered', 'running'];

class JobRepo {
  constructor(db) {
    this.byId = db.prepare('SELECT * FROM jobs WHERE id = ?');
    this.forRenter = db.prepare('SELECT * FROM jobs WHERE renter_id = ? ORDER BY created_at DESC LIMIT ?');
    this.inFlight = db.prepare(`SELECT * FROM jobs WHERE status IN (${IN_FLIGHT.map(() => '?').join(', ')})`);
    this.purgeOld = db.prepare('DELETE FROM jobs WHERE completed_at IS NOT NULL AND completed_at < ?');
    this.upsert = db.prepare(upsertSql('jobs', 'id', JOB_COLUMNS));
  }

  get(id) { return jobFromRow(this.byId.get(String(id))); }
  put(job) { this.upsert.run(jobToRow(job)); return job; }
  listForRenter(renterId, limit = 100) { return this.forRenter.all(renterId, limit).map(jobFromRow); }
  listInFlight() { return this.inFlight.all(...IN_FLIGHT).map(jobFromRow); }

  /** Deletes finished jobs; their output files go with them (ON DELETE CASCADE). The payout ledger is kept. */
  purgeFinishedBefore(ts) { return this.purgeOld.run(ts).changes; }
}

// --- inference requests -----------------------------------------------------

const INFERENCE_COLUMNS = [
  'id', 'renter_id', 'provider_id', 'model', 'status',
  'input_rate_per_m', 'output_rate_per_m', 'reserved_micros', 'billed_amount_micros',
  'prompt_tokens', 'completion_tokens', 'created_at', 'completed_at', 'error',
];

const inferenceFromRow = (r) => r && ({
  id: r.id,
  renterId: r.renter_id,
  providerId: r.provider_id,
  model: r.model,
  status: r.status,
  inputRatePerMillion: r.input_rate_per_m,
  outputRatePerMillion: r.output_rate_per_m,
  reservedMicros: r.reserved_micros,
  reservedAmount: fromMicros(r.reserved_micros),
  billedAmount: fromMicros(r.billed_amount_micros),
  promptTokens: r.prompt_tokens ?? null,
  completionTokens: r.completion_tokens ?? null,
  createdAt: r.created_at,
  completedAt: r.completed_at ?? null,
  error: r.error ?? null,
});

const inferenceToRow = (req) => ({
  id: req.id,
  renter_id: req.renterId,
  provider_id: req.providerId,
  model: req.model,
  status: req.status,
  input_rate_per_m: req.inputRatePerMillion,
  output_rate_per_m: req.outputRatePerMillion,
  reserved_micros: req.reservedMicros,
  billed_amount_micros: req.billedMicros === null || req.billedMicros === undefined
    ? (req.billedAmount === null || req.billedAmount === undefined ? null : toMicros(req.billedAmount))
    : Math.round(req.billedMicros),
  prompt_tokens: req.promptTokens ?? null,
  completion_tokens: req.completionTokens ?? null,
  created_at: req.createdAt,
  completed_at: req.completedAt ?? null,
  error: req.error ?? null,
});

class InferenceRepo {
  constructor(db) {
    this.byId = db.prepare('SELECT * FROM inference_requests WHERE id = ?');
    this.forRenter = db.prepare('SELECT * FROM inference_requests WHERE renter_id = ? ORDER BY created_at DESC LIMIT ?');
    this.inFlight = db.prepare("SELECT * FROM inference_requests WHERE status = 'in_flight'");
    this.purgeOld = db.prepare('DELETE FROM inference_requests WHERE completed_at IS NOT NULL AND completed_at < ?');
    this.upsert = db.prepare(upsertSql('inference_requests', 'id', INFERENCE_COLUMNS));
  }

  get(id) { return inferenceFromRow(this.byId.get(String(id))); }
  put(req) { this.upsert.run(inferenceToRow(req)); return req; }
  listForRenter(renterId, limit = 100) { return this.forRenter.all(renterId, limit).map(inferenceFromRow); }
  listInFlight() { return this.inFlight.all().map(inferenceFromRow); }
  purgeFinishedBefore(ts) { return this.purgeOld.run(ts).changes; }
}

// --- renter output files ----------------------------------------------------

class OutputRepo {
  constructor(db) {
    this.db = db;
    this.insert = db.prepare(`INSERT INTO job_outputs (job_id, name, size, sha256, content)
      VALUES (@job_id, @name, @size, @sha256, @content)`);
    this.meta = db.prepare('SELECT name, size, sha256 FROM job_outputs WHERE job_id = ? ORDER BY name');
    this.one = db.prepare('SELECT name, size, sha256, content FROM job_outputs WHERE job_id = ? AND name = ?');
  }

  /** Stores a job's output files in one transaction. Callers must not already be inside one. */
  putAll(jobId, outputs) {
    for (const o of outputs) {
      this.insert.run({ job_id: jobId, name: o.name, size: o.content.length, sha256: o.sha256, content: o.content });
    }
  }

  list(jobId) { return this.meta.all(jobId); }
  get(jobId, name) { return this.one.get(jobId, name) ?? null; }
}

// --- payouts ----------------------------------------------------------------

class PayoutRepo {
  constructor(db) {
    this.db = db;
    this.create = db.prepare(`INSERT OR IGNORE INTO payouts
      (job_id, provider_id, amount_micros, status, batch_id, created_at, updated_at)
      VALUES (@job_id, @provider_id, @amount_micros, @status, NULL, @now, @now)`);
    this.pending = db.prepare(`SELECT job_id, amount_micros FROM payouts
      WHERE provider_id = ? AND status = 'pending' ORDER BY created_at`);
    this.owed = db.prepare(`SELECT provider_id, SUM(amount_micros) AS total_micros, COUNT(*) AS jobs
      FROM payouts WHERE status = 'pending' GROUP BY provider_id`);
    this.setForProvider = db.prepare('UPDATE payouts SET status = @to, updated_at = @now WHERE provider_id = @provider_id AND status = @from');
    this.markBatched = db.prepare(`UPDATE payouts SET status = 'batched', batch_id = @batch_id, updated_at = @now
      WHERE job_id = @job_id AND status = 'pending'`);
    this.finishBatch = db.prepare('UPDATE payouts SET status = @to, updated_at = @now WHERE batch_id = @batch_id');
    this.releaseBatch = db.prepare(`UPDATE payouts SET status = 'pending', batch_id = NULL, updated_at = @now
      WHERE batch_id = @batch_id AND status = 'batched'`);
    this.totals = db.prepare('SELECT status, SUM(amount_micros) AS total_micros, COUNT(*) AS jobs FROM payouts GROUP BY status');
    this.byProvider = db.prepare('SELECT status, SUM(amount_micros) AS total_micros FROM payouts WHERE provider_id = ? GROUP BY status');
    this.recentFor = db.prepare('SELECT job_id, amount_micros, status, created_at FROM payouts WHERE provider_id = ? ORDER BY created_at DESC LIMIT ?');
  }

  /** Records what a completed job earned. A quarantined provider's earnings start held. */
  add({ jobId, providerId, amountMicros, held, now }) {
    this.create.run({ job_id: jobId, provider_id: providerId, amount_micros: amountMicros,
      status: held ? 'held' : 'pending', now });
  }

  /** Quarantine holds the provider's unpaid earnings; clearing it releases them. */
  hold(providerId, now) { return this.setForProvider.run({ to: 'held', from: 'pending', provider_id: providerId, now }).changes; }
  release(providerId, now) { return this.setForProvider.run({ to: 'pending', from: 'held', provider_id: providerId, now }).changes; }

  pendingFor(providerId) { return this.pending.all(providerId); }
  owedByProvider() { return this.owed.all(); }

  claimForBatch(jobIds, batchId, now) {
    for (const jobId of jobIds) this.markBatched.run({ batch_id: batchId, job_id: jobId, now });
  }

  settleBatch(batchId, to, now) { this.finishBatch.run({ to, batch_id: batchId, now }); }
  releaseFailedBatch(batchId, now) { this.releaseBatch.run({ batch_id: batchId, now }); }
  totalsByStatus() { return this.totals.all(); }

  /** A provider's earnings in USD by status, plus recent entries. */
  summaryFor(providerId, limit = 50) {
    const totals = { pending: 0, held: 0, batched: 0, paid: 0, recorded: 0 };
    for (const row of this.byProvider.all(providerId)) totals[row.status] = row.total_micros;
    const usd = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, fromMicros(v)]));
    const lifetime = Object.values(totals).reduce((sum, v) => sum + v, 0);
    const entries = this.recentFor.all(providerId, limit).map((r) => ({
      jobId: r.job_id, amount: fromMicros(r.amount_micros), status: r.status, at: r.created_at,
    }));
    return { ...usd, lifetime: fromMicros(lifetime), entries };
  }
}

// --- renter credits and job escrow ------------------------------------------
// Renters hold prepaid credits (operators add them until card payments exist).
// A job escrows its maximum cost when a host accepts it; settling charges the
// metered cost and releases the rest. Rows are append-only and balances are
// derived from them, so a balance can't drift from its history.

class CreditRepo {
  constructor(db) {
    this.insert = db.prepare(`INSERT INTO credit_ledger
      (renter_id, kind, job_id, amount_micros, released_micros, note, created_at)
      VALUES (@renter_id, @kind, @job_id, @amount_micros, @released_micros, @note, @created_at)`);
    this.totals = db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN kind = 'grant' THEN amount_micros END), 0) AS granted,
        COALESCE(SUM(CASE WHEN kind = 'settle' THEN amount_micros END), 0) AS charged
      FROM credit_ledger WHERE renter_id = ?`);
    this.openReserved = db.prepare(`SELECT COALESCE(SUM(r.amount_micros), 0) AS reserved
      FROM credit_ledger r
      WHERE r.renter_id = ? AND r.kind = 'reserve'
        AND NOT EXISTS (SELECT 1 FROM credit_ledger s WHERE s.kind = 'settle' AND s.job_id = r.job_id)`);
    this.reserveFor = db.prepare(`SELECT * FROM credit_ledger WHERE kind = 'reserve' AND job_id = ?`);
    this.settleFor = db.prepare(`SELECT 1 FROM credit_ledger WHERE kind = 'settle' AND job_id = ?`);
    this.recent = db.prepare(`SELECT * FROM credit_ledger r
      WHERE r.renter_id = ? AND (r.kind <> 'reserve' OR NOT EXISTS
        (SELECT 1 FROM credit_ledger s WHERE s.kind = 'settle' AND s.job_id = r.job_id))
      ORDER BY id DESC LIMIT ?`);
  }

  // Raw reads and writes. Store methods wrap them in a transaction when they must be atomic together.

  balanceMicros(renterId) {
    const { granted, charged } = this.totals.get(renterId);
    const { reserved } = this.openReserved.get(renterId);
    return { credits: granted - charged, reserved, available: granted - charged - reserved, charged };
  }

  grant(renterId, amountMicros, note, now) {
    this.insert.run({ renter_id: renterId, kind: 'grant', job_id: null, amount_micros: amountMicros,
      released_micros: null, note, created_at: now });
  }

  reserve(renterId, jobId, amountMicros, now) {
    this.insert.run({ renter_id: renterId, kind: 'reserve', job_id: jobId, amount_micros: amountMicros,
      released_micros: null, note: null, created_at: now });
  }

  /** Returns null if the job has no open reservation (never reserved, or already settled). */
  settle(jobId, billedMicros, now) {
    const hold = this.reserveFor.get(jobId);
    if (!hold || this.settleFor.get(jobId)) return null;
    const billed = Math.min(hold.amount_micros, Math.max(0, Math.round(billedMicros)));
    const released = hold.amount_micros - billed;
    this.insert.run({ renter_id: hold.renter_id, kind: 'settle', job_id: jobId, amount_micros: billed,
      released_micros: released, note: null, created_at: now });
    return { renterId: hold.renter_id, billedMicros: billed, releasedMicros: released };
  }

  summary(renterId, limit = 50) {
    const balance = this.balanceMicros(renterId);
    const entries = this.recent.all(renterId, limit).map((r) => ({
      type: r.kind,
      amount: fromMicros(r.amount_micros),
      released: r.kind === 'settle' ? fromMicros(r.released_micros) : undefined,
      jobId: r.job_id,
      status: r.kind === 'grant' ? 'granted' : r.kind === 'reserve' ? 'reserved' : 'charged',
      at: r.created_at,
    }));
    return { ...toCredits(balance), entries };
  }
}

const toCredits = (b) => ({
  credits: fromMicros(b.credits),
  reserved: fromMicros(b.reserved),
  available: fromMicros(b.available),
  charged: fromMicros(b.charged),
});

// --- payout batches ---------------------------------------------------------

class BatchRepo {
  constructor(db) {
    this.db = db;
    this.insert = db.prepare(`INSERT INTO payout_batches
      (id, provider_id, amount_micros, status, processor, external_id, error, created_at, updated_at)
      VALUES (@id, @provider_id, @amount_micros, 'creating', @processor, NULL, NULL, @now, @now)`);
    this.byId = db.prepare('SELECT * FROM payout_batches WHERE id = ?');
    this.unfinished = db.prepare("SELECT * FROM payout_batches WHERE status = 'creating' ORDER BY created_at");
    this.finish = db.prepare(`UPDATE payout_batches SET status = @status, external_id = @external_id,
      error = @error, updated_at = @now WHERE id = @id`);
    this.recent = db.prepare('SELECT * FROM payout_batches ORDER BY created_at DESC LIMIT ?');
  }

  create({ id, providerId, amountMicros, processor, now }) {
    this.insert.run({ id, provider_id: providerId, amount_micros: amountMicros, processor, now });
  }

  get(id) { return batchFromRow(this.byId.get(id)); }
  listUnfinished() { return this.unfinished.all().map(batchFromRow); }
  listRecent(limit = 50) { return this.recent.all(limit).map(batchFromRow); }

  /** status 'creating' means the outcome is still unknown; a later run retries it with the same id. */
  setOutcome(id, { status, externalId = null, error = null, now }) {
    this.finish.run({ id, status, external_id: externalId, error, now });
  }
}

const batchFromRow = (r) => r && ({
  id: r.id,
  providerId: r.provider_id,
  amountMicros: r.amount_micros,
  status: r.status,
  processor: r.processor,
  externalId: r.external_id,
  error: r.error,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

// --- facade -----------------------------------------------------------------

export class Store {
  constructor(db) {
    this.db = db;
    this.providers = new ProviderRepo(db);
    this.invites = new InviteRepo(db);
    this.linkCodes = new LinkCodeRepo(db);
    this.favorites = new FavoriteRepo(db);
    this.jobs = new JobRepo(db);
    this.inference = new InferenceRepo(db);
    this.outputs = new OutputRepo(db);
    this.payouts = new PayoutRepo(db);
    this.batches = new BatchRepo(db);
    this.credits = new CreditRepo(db);
  }

  transaction(fn) { return withTransaction(this.db, fn); }
  close() { this.db.close(); }

  /** Adds prepaid credits and returns the renter's balance. */
  grantCredits(renterId, credits, note = '', now = Date.now()) {
    if (!Number.isFinite(credits) || credits <= 0) throw new RangeError('credits must be a positive number');
    return this.transaction(() => {
      this.credits.grant(renterId, toMicros(credits), String(note).slice(0, 200), now);
      return toCredits(this.credits.balanceMicros(renterId));
    });
  }

  renterBalance(renterId) { return toCredits(this.credits.balanceMicros(renterId)); }
  renterSummary(renterId) { return this.credits.summary(renterId); }

  /** Escrows a job's maximum cost and records the job, atomically. Returns false if the renter can't cover it. */
  reserveForJob(job) {
    return this.transaction(() => {
      const amount = toMicros(job.payoutAmount);
      if (this.credits.balanceMicros(job.renterId).available < amount) return false;
      this.credits.reserve(job.renterId, job.id, amount, job.createdAt);
      this.jobs.put(job);
      return true;
    });
  }

  /**
   * Settles a job exactly once: charges `billedCredits` (capped at its reservation),
   * releases the rest, records the host's earning (held if quarantined) and saves
   * the job. Returns null if the job was already settled.
   */
  settleJob(job, billedCredits, { held = false, now = Date.now() } = {}) {
    return this.transaction(() => {
      const settled = this.credits.settle(job.id, toMicros(billedCredits), now);
      if (settled) {
        job.billedAmount = fromMicros(settled.billedMicros);
        if (settled.billedMicros > 0) {
          this.payouts.add({ jobId: job.id, providerId: job.providerId, amountMicros: settled.billedMicros, held, now });
        }
      }
      this.jobs.put(job);
      return settled;
    });
  }

  /** Escrows an inference request's maximum token cost and records it atomically. */
  reserveForInference(req) {
    return this.transaction(() => {
      const amount = Math.max(0, Math.round(req.reservedMicros));
      if (this.credits.balanceMicros(req.renterId).available < amount) return false;
      this.credits.reserve(req.renterId, req.id, amount, req.createdAt);
      this.inference.put(req);
      return true;
    });
  }

  /**
   * Settles an inference request exactly once: charges `billedMicros` (capped at
   * reservation), releases the remainder, records the host's earning in the same
   * payout ledger, and saves the request.
   */
  settleInference(req, billedMicros, { held = false, now = Date.now() } = {}) {
    return this.transaction(() => {
      const settled = this.credits.settle(req.id, Math.max(0, Math.round(billedMicros)), now);
      if (settled) {
        req.billedMicros = settled.billedMicros;
        req.billedAmount = fromMicros(settled.billedMicros);
        if (settled.billedMicros > 0) {
          this.payouts.add({ jobId: req.id, providerId: req.providerId, amountMicros: settled.billedMicros, held, now });
        }
      }
      this.inference.put(req);
      return settled;
    });
  }
}

export function openStore(file = ':memory:') {
  return new Store(openDatabase(file));
}

/**
 * One-time import of the JSON provider file used before the database. Imported
 * rows are skipped if the id already exists; the file is renamed, not deleted.
 */
export function importLegacyProviders(store, filePath) {
  if (!filePath || !fs.existsSync(filePath)) return 0;
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const list = Array.isArray(data.providers) ? data.providers : [];
  const imported = store.transaction(() => {
    let n = 0;
    for (const record of list) {
      if (!record?.id || store.providers.get(record.id)) continue;
      store.providers.put(record);
      n += 1;
    }
    return n;
  });
  fs.renameSync(filePath, `${filePath}.imported`);
  return imported;
}
