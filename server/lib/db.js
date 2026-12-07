// SQLite persistence for the coordination server, via node:sqlite (built into
// Node 22.5+, so there is no native dependency). One file holds providers,
// invites, jobs, renter output files and the payout ledger. Tests use
// ':memory:'. Schema changes go in MIGRATIONS and are applied in order.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = [
  `
  CREATE TABLE providers (
    id                TEXT PRIMARY KEY,
    token_hash        TEXT NOT NULL,
    tier              TEXT NOT NULL CHECK (tier IN ('community', 'verified')),
    trust_score       INTEGER NOT NULL,
    quarantined       INTEGER NOT NULL DEFAULT 0,
    quarantine_reason TEXT,
    quarantined_at    INTEGER,
    completed_jobs    INTEGER NOT NULL DEFAULT 0,
    hardware_json     TEXT,
    last_seen         INTEGER,
    stripe_account_id TEXT,
    created_at        INTEGER NOT NULL
  );

  CREATE TABLE invites (
    id          TEXT PRIMARY KEY,
    code_hash   TEXT NOT NULL UNIQUE,
    tier        TEXT NOT NULL CHECK (tier IN ('community', 'verified')),
    label       TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL,
    redeemed_by TEXT,
    redeemed_at INTEGER
  );

  CREATE TABLE jobs (
    id                    TEXT PRIMARY KEY,
    renter_id             TEXT NOT NULL,
    provider_id           TEXT NOT NULL,
    status                TEXT NOT NULL,
    image                 TEXT NOT NULL,
    limits_json           TEXT NOT NULL,
    network               TEXT NOT NULL,
    payout_amount_micros  INTEGER NOT NULL,
    billed_amount_micros  INTEGER,
    created_at            INTEGER NOT NULL,
    offer_expires_at      INTEGER NOT NULL,
    started_at            INTEGER,
    completed_at          INTEGER,
    error                 TEXT,
    result_json           TEXT
  );
  CREATE INDEX jobs_by_renter ON jobs (renter_id, created_at);
  CREATE INDEX jobs_by_status ON jobs (status);

  -- Files a job's provider reported. Deleted with the job (retention purge).
  CREATE TABLE job_outputs (
    job_id  TEXT NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
    name    TEXT NOT NULL,
    size    INTEGER NOT NULL,
    sha256  TEXT NOT NULL,
    content BLOB NOT NULL,
    PRIMARY KEY (job_id, name)
  );

  -- Provider earnings, one row per billed job. Deliberately no foreign key to
  -- jobs: the ledger must outlive the job retention window.
  CREATE TABLE payouts (
    job_id        TEXT PRIMARY KEY,
    provider_id   TEXT NOT NULL,
    amount_micros INTEGER NOT NULL,
    status        TEXT NOT NULL CHECK (status IN ('pending', 'held', 'batched', 'paid', 'recorded')),
    batch_id      TEXT,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL
  );
  CREATE INDEX payouts_by_provider ON payouts (provider_id, status);
  CREATE INDEX payouts_by_batch ON payouts (batch_id);

  -- One transfer attempt per batch. The batch id is also the idempotency key
  -- sent to the payment provider, so retrying a batch cannot pay twice.
  CREATE TABLE payout_batches (
    id           TEXT PRIMARY KEY,
    provider_id  TEXT NOT NULL,
    amount_micros INTEGER NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('creating', 'paid', 'recorded', 'failed')),
    processor    TEXT NOT NULL,
    external_id  TEXT,
    error        TEXT,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL
  );
  `,
  // Renter prepaid credits and job escrow. Append-only: balances are derived from
  // these rows, never stored. 'reserve' escrows a job's maximum cost; 'settle'
  // charges the metered cost and releases the rest. UNIQUE (job_id, kind) means a
  // job is reserved once and settled once, even if a message arrives twice.
  `
  CREATE TABLE credit_ledger (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    renter_id       TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('grant', 'reserve', 'settle')),
    job_id          TEXT,
    amount_micros   INTEGER NOT NULL CHECK (amount_micros >= 0),
    released_micros INTEGER,
    note            TEXT,
    created_at      INTEGER NOT NULL,
    UNIQUE (job_id, kind)
  );
  CREATE INDEX credit_by_renter ON credit_ledger (renter_id, created_at);
  `,
  // Host ownership and renter favorites. A host is owned by the renter who
  // redeemed its link code; NULL means nobody has linked it yet.
  `
  ALTER TABLE providers ADD COLUMN owner_renter_id TEXT;
  CREATE INDEX providers_by_owner ON providers (owner_renter_id);

  -- Link codes are stored as hashes and work once. Expired codes are pruned on issue.
  CREATE TABLE host_link_codes (
    code_hash   TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL REFERENCES providers (id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL,
    used_at     INTEGER
  );

  -- Machines a renter saved. Holds ids only; live status comes from the provider record.
  CREATE TABLE renter_favorites (
    renter_id   TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (renter_id, provider_id)
  );
  `,
  `
  CREATE TABLE swarm_tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    brief TEXT NOT NULL,
    repo TEXT,
    revision TEXT,
    state TEXT NOT NULL CHECK(state IN ('active','completed','stopped')),
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX swarm_one_active ON swarm_tasks(state) WHERE state='active';
  CREATE TABLE swarm_items (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES swarm_tasks(id),
    position INTEGER NOT NULL,
    stage INTEGER NOT NULL,
    brief TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('queued','working','review','accepted')),
    feedback TEXT,
    UNIQUE(task_id, position)
  );
  CREATE TABLE swarm_attempts (
    id TEXT PRIMARY KEY,
    item_id TEXT NOT NULL REFERENCES swarm_items(id),
    token_hash TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK(state IN ('working','expired','released','review','accepted','returned','stopped')),
    started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    report TEXT,
    evidence TEXT,
    note TEXT
  );
  CREATE UNIQUE INDEX swarm_live_attempt ON swarm_attempts(item_id) WHERE state IN ('working','review','accepted');
  CREATE INDEX swarm_attempt_expiry ON swarm_attempts(expires_at) WHERE state='working';
  `,
  `
  ALTER TABLE swarm_items ADD COLUMN local_ok INTEGER NOT NULL DEFAULT 0 CHECK(local_ok IN (0,1));
  `,
  `
  ALTER TABLE swarm_attempts ADD COLUMN worker TEXT;
  ALTER TABLE swarm_attempts ADD COLUMN agent_name TEXT;
  `,
  `
  CREATE TABLE inference_requests (
    id                    TEXT PRIMARY KEY,
    renter_id             TEXT NOT NULL,
    provider_id           TEXT NOT NULL,
    model                 TEXT NOT NULL,
    status                TEXT NOT NULL CHECK (status IN ('in_flight', 'completed', 'failed', 'cancelled')),
    input_rate_per_m      REAL NOT NULL,
    output_rate_per_m     REAL NOT NULL,
    reserved_micros       INTEGER NOT NULL,
    billed_amount_micros  INTEGER,
    prompt_tokens         INTEGER,
    completion_tokens     INTEGER,
    created_at            INTEGER NOT NULL,
    completed_at          INTEGER,
    error                 TEXT
  );
  CREATE INDEX inference_by_renter ON inference_requests (renter_id, created_at);
  CREATE INDEX inference_by_status ON inference_requests (status);
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDatabase(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    try { fs.chmodSync(file, 0o600); } catch { /* not supported on every platform */ }
  }
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    withTransaction(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Run fn inside one IMMEDIATE transaction. fn must be synchronous and must not nest. */
export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
