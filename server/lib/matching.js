// Job matching: choose which online provider should take a renter's job when
// the renter doesn't name one. Eligibility uses the same checks as an explicit
// choice, so auto-matching can never pick a host that an explicit request
// would have been refused by. Among eligible hosts: verified tier first, then
// higher trust, then a stable id order (so the same state always picks the same host).

import { fitsPolicy } from './manifest.js';

const TIER_RANK = { verified: 1, community: 0 };

/**
 * @typedef {object} Candidate
 * @property {string} id
 * @property {string} tier
 * @property {number} trustScore
 * @property {boolean} quarantined
 * @property {boolean} sandboxOk     latest sandbox report was healthy
 * @property {boolean} gpu           sandbox reports a usable GPU
 * @property {boolean} busy          already running a job
 * @property {object|null} policy    the provider's sanitized sharing policy
 */

export function isEligible(c, spec) {
  if (c.quarantined || !c.sandboxOk || c.busy) return false;
  if (spec.limits.gpu && !c.gpu) return false;
  return fitsPolicy(spec.limits, spec.network, c.policy);
}

/** Returns the id of the best eligible candidate, or null if none fit. */
export function pickProvider(candidates, spec) {
  const eligible = candidates.filter((c) => isEligible(c, spec));
  eligible.sort((a, b) => (
    (TIER_RANK[b.tier] ?? 0) - (TIER_RANK[a.tier] ?? 0)
    || b.trustScore - a.trustScore
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  ));
  return eligible[0]?.id ?? null;
}
