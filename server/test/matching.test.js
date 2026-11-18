import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pickProvider } from '../lib/matching.js';

const POLICY = { maxCpusMilli: 4000, maxMemoryMb: 8192, maxScratchMb: 4096, maxTimeoutSecs: 86400, allowGpu: false, allowEgress: true };
const CPU_JOB = { limits: { gpu: false, cpusMilli: 1000, memoryMb: 1024, scratchMb: 512, timeoutSecs: 3600 }, network: 'none' };

test('matching prefers verified hosts, then trust, and skips ineligible hosts', () => {
  const base = { tier: 'community', trustScore: 50, quarantined: false, sandboxOk: true, gpu: false, busy: false, policy: POLICY };
  const candidates = [
    { ...base, id: 'c-high', trustScore: 90 },
    { ...base, id: 'v-low', tier: 'verified', trustScore: 60 },
    { ...base, id: 'v-busy', tier: 'verified', trustScore: 99, busy: true },
    { ...base, id: 'v-quarantined', tier: 'verified', trustScore: 99, quarantined: true },
    { ...base, id: 'v-no-policy', tier: 'verified', trustScore: 99, policy: null },
    { ...base, id: 'v-unhealthy', tier: 'verified', trustScore: 99, sandboxOk: false },
  ];
  assert.equal(pickProvider(candidates, CPU_JOB), 'v-low');
  assert.equal(pickProvider(candidates.filter((c) => c.id !== 'v-low'), CPU_JOB), 'c-high');
  assert.equal(pickProvider([], CPU_JOB), null);
});

test('matching never places a GPU job on a host without a GPU', () => {
  const gpuPolicy = { ...POLICY, allowGpu: true };
  const base = { tier: 'verified', trustScore: 50, quarantined: false, sandboxOk: true, busy: false, policy: gpuPolicy };
  const gpuJob = { ...CPU_JOB, limits: { ...CPU_JOB.limits, gpu: true } };
  assert.equal(pickProvider([{ ...base, id: 'no-gpu', gpu: false }], gpuJob), null);
  assert.equal(pickProvider([{ ...base, id: 'no-gpu', gpu: false }, { ...base, id: 'gpu', gpu: true }], gpuJob), 'gpu');
});

test('matching breaks ties by id so the same state always picks the same host', () => {
  const base = { tier: 'community', trustScore: 50, quarantined: false, sandboxOk: true, gpu: false, busy: false, policy: POLICY };
  assert.equal(pickProvider([{ ...base, id: 'prov_b' }, { ...base, id: 'prov_a' }], CPU_JOB), 'prov_a');
});
