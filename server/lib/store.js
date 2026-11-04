// Durable provider records (credential hashes, trust, quarantine). A small
// JSON file with atomic writes keeps auth working across restarts without
// adding a database dependency. Swap for Postgres when running more than one
// server instance.

import fs from 'node:fs';
import path from 'node:path';

export class ProviderStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.records = new Map();
    this.timer = null;
    if (filePath && fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      for (const r of data.providers ?? []) this.records.set(r.id, r);
    }
  }

  get(id) { return this.records.get(id); }
  all() { return [...this.records.values()]; }

  put(record) {
    this.records.set(record.id, record);
    this.scheduleSave();
    return record;
  }

  update(id, fn) {
    const r = this.records.get(id);
    if (!r) return undefined;
    fn(r);
    this.scheduleSave();
    return r;
  }

  scheduleSave() {
    if (!this.filePath || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.saveNow(); }, 200);
    this.timer.unref?.();
  }

  saveNow() {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ providers: this.all() }), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }
}

// Trust: everyone starts as an unproven community host; reliable work earns
// trust, failures and tamper reports cost it.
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
