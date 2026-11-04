// Builds and validates job manifests. The rules mirror
// desktop/src-tauri/sandbox-core/src/manifest.rs; the desktop app re-checks
// everything, this side exists so bad jobs fail fast for the renter.

import crypto from 'node:crypto';

export const MANIFEST_VERSION = 1;
export const ALLOWED_REGISTRIES = ['docker.io', 'ghcr.io', 'nvcr.io'];
export const OFFER_LIFETIME_SECS = 300;

// Curated runtimes for simple "run this script" jobs. Pinned by digest so a
// tag being re-pushed upstream can never change what runs.
export const RUNTIMES = {
  'python-3.12': {
    image: 'docker.io/library/python@sha256:aa943ce411423c7582288f18707ff66eddcbaeb510502d747a72aeb34f30d159',
    command: (file) => ['python', `/work/${file}`],
    file: 'main.py',
  },
  'node-22': {
    image: 'docker.io/library/node@sha256:4b150b48b4116e2a22f2c39cc27025fbf4f153e2078fd3b14d159fdb5c7279da',
    command: (file) => ['node', `/work/${file}`],
    file: 'main.js',
  },
  'pytorch-2.9-cuda12.8': {
    image: 'docker.io/pytorch/pytorch@sha256:7b324d212a4450795b49edba9949b7cdc72429148a64e974334bfe5774d51385',
    command: (file) => ['python', `/work/${file}`],
    file: 'main.py',
    gpu: true,
  },
};

export const LIMIT_RANGES = {
  cpusMilli: [100, 64000],
  memoryMb: [128, 262144],
  pids: [16, 4096],
  scratchMb: [16, 65536],
  timeoutSecs: [1, 604800],
};

export const DEFAULT_LIMITS = { cpusMilli: 1000, memoryMb: 1024, pids: 256, scratchMb: 512, timeoutSecs: 3600, gpu: false };

const MAX_ARGS = 256;
const MAX_ARG_BYTES = 8 * 1024;
const MAX_COMMAND_BYTES = 64 * 1024;
const MAX_ENV = 64;
const MAX_ENV_VALUE = 4096;
const MAX_INPUT_FILES = 32;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;

export class ValidationError extends Error {}
const fail = (msg) => { throw new ValidationError(msg); };

export function isValidImage(image) {
  if (typeof image !== 'string' || image.length > 255) return false;
  const at = image.indexOf('@sha256:');
  if (at < 0) return false;
  const name = image.slice(0, at);
  const digest = image.slice(at + 8);
  if (!/^[0-9a-f]{64}$/.test(digest)) return false;
  const slash = name.indexOf('/');
  if (slash < 0) return false;
  const registry = name.slice(0, slash);
  const path = name.slice(slash + 1);
  if (!ALLOWED_REGISTRIES.includes(registry) || !path) return false;
  return path.split('/').every((p) => /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(p));
}

export const isValidEnvKey = (k) => /^[A-Z_][A-Z0-9_]{0,63}$/.test(k);
export const isValidInputName = (n) => /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/.test(n);

function intInRange(value, [lo, hi], name) {
  if (!Number.isInteger(value) || value < lo || value > hi) fail(`${name} must be an integer between ${lo} and ${hi}`);
  return value;
}

/**
 * Turn a renter's request into a validated manifest body (without the
 * per-offer fields). Accepts either {runtime, script} or {image, command}.
 */
export function buildJobSpec(req) {
  if (!req || typeof req !== 'object') fail('request body must be an object');

  let image;
  let command;
  const inputs = {};
  let runtimeGpu = false;

  if (req.runtime !== undefined) {
    const rt = RUNTIMES[req.runtime];
    if (!rt) fail(`unknown runtime; choose one of: ${Object.keys(RUNTIMES).join(', ')}`);
    if (typeof req.script !== 'string' || req.script.length === 0) fail('script is required with a runtime');
    image = rt.image;
    command = rt.command(rt.file);
    inputs[rt.file] = Buffer.from(req.script, 'utf8').toString('base64');
    runtimeGpu = !!rt.gpu;
  } else {
    image = req.image;
    command = req.command;
    if (!isValidImage(image)) fail('image must be from docker.io, ghcr.io or nvcr.io and pinned by @sha256 digest');
  }

  if (!Array.isArray(command) || command.length < 1 || command.length > MAX_ARGS) fail('command must have 1-256 arguments');
  let total = 0;
  for (const a of command) {
    if (typeof a !== 'string' || Buffer.byteLength(a) > MAX_ARG_BYTES || a.includes('\0')) fail('invalid command argument');
    total += Buffer.byteLength(a);
  }
  if (total > MAX_COMMAND_BYTES) fail('command too long');

  const env = {};
  const reqEnv = req.env ?? {};
  if (typeof reqEnv !== 'object' || Array.isArray(reqEnv)) fail('env must be an object');
  const envKeys = Object.keys(reqEnv);
  if (envKeys.length > MAX_ENV) fail('too many environment variables');
  for (const k of envKeys) {
    const v = reqEnv[k];
    if (!isValidEnvKey(k)) fail(`invalid environment variable name: ${k}`);
    if (typeof v !== 'string' || Buffer.byteLength(v) > MAX_ENV_VALUE || /[\0\r\n]/.test(v)) fail(`invalid value for ${k}`);
    env[k] = v;
  }

  const reqInputs = req.inputs ?? {};
  if (typeof reqInputs !== 'object' || Array.isArray(reqInputs)) fail('inputs must be an object of name -> base64');
  for (const [name, b64] of Object.entries(reqInputs)) {
    if (!isValidInputName(name)) fail(`invalid input file name: ${name}`);
    if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) fail(`input ${name} must be base64`);
    if (inputs[name]) fail(`input ${name} conflicts with the runtime's script file`);
    inputs[name] = b64;
  }
  if (Object.keys(inputs).length > MAX_INPUT_FILES) fail('too many input files');
  const inputBytes = Object.values(inputs).reduce((n, b64) => n + Buffer.from(b64, 'base64').length, 0);
  if (inputBytes > MAX_INPUT_BYTES) fail('inputs too large (max 8 MiB)');

  const reqLimits = { ...DEFAULT_LIMITS, ...(req.limits ?? {}) };
  const limits = {
    cpusMilli: intInRange(reqLimits.cpusMilli, LIMIT_RANGES.cpusMilli, 'limits.cpusMilli'),
    memoryMb: intInRange(reqLimits.memoryMb, LIMIT_RANGES.memoryMb, 'limits.memoryMb'),
    pids: intInRange(reqLimits.pids, LIMIT_RANGES.pids, 'limits.pids'),
    scratchMb: intInRange(reqLimits.scratchMb, LIMIT_RANGES.scratchMb, 'limits.scratchMb'),
    timeoutSecs: intInRange(reqLimits.timeoutSecs, LIMIT_RANGES.timeoutSecs, 'limits.timeoutSecs'),
    gpu: reqLimits.gpu === true || runtimeGpu,
  };
  if (inputBytes > limits.scratchMb * 1024 * 1024) fail('inputs do not fit in scratch space');

  const network = req.network ?? 'none';
  if (network !== 'none' && network !== 'egress') fail('network must be "none" or "egress"');

  return { image, command, env, inputs, limits, network };
}

/** Add the per-offer fields; the result is exactly what gets signed. */
export function createManifest(spec, { providerId, payoutAmount, nowSecs = Math.floor(Date.now() / 1000) }) {
  if (!Number.isFinite(payoutAmount) || payoutAmount < 0) fail('invalid payout amount');
  return {
    v: MANIFEST_VERSION,
    jobId: crypto.randomUUID(),
    providerId,
    image: spec.image,
    command: spec.command,
    env: spec.env,
    inputs: spec.inputs,
    limits: spec.limits,
    network: spec.network,
    payoutAmount,
    issuedAt: nowSecs,
    expiresAt: nowSecs + OFFER_LIFETIME_SECS,
  };
}

/** Does the provider's declared sharing policy fit this job? */
export function fitsPolicy(limits, network, policy) {
  if (!policy) return false;
  return limits.cpusMilli <= policy.maxCpusMilli
    && limits.memoryMb <= policy.maxMemoryMb
    && limits.scratchMb <= policy.maxScratchMb
    && limits.timeoutSecs <= policy.maxTimeoutSecs
    && (!limits.gpu || policy.allowGpu === true)
    && (network !== 'egress' || policy.allowEgress === true);
}

export function sanitizePolicy(p) {
  if (!p || typeof p !== 'object') return null;
  const n = (v, [, hi]) => (Number.isInteger(v) && v > 0 ? Math.min(v, hi) : 0);
  return {
    maxCpusMilli: n(p.maxCpusMilli, LIMIT_RANGES.cpusMilli),
    maxMemoryMb: n(p.maxMemoryMb, LIMIT_RANGES.memoryMb),
    maxScratchMb: n(p.maxScratchMb, LIMIT_RANGES.scratchMb),
    maxTimeoutSecs: n(p.maxTimeoutSecs, LIMIT_RANGES.timeoutSecs),
    allowGpu: p.allowGpu === true,
    allowEgress: p.allowEgress === true,
  };
}
