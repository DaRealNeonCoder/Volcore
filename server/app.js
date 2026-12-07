// Volcore coordination server.
//
// Security model (see SECURITY.md):
//  - Providers authenticate with a per-machine secret before receiving work.
//  - Every job offer is an Ed25519-signed manifest; hosts refuse anything else.
//  - Renter endpoints are only callable by the website backend (shared key)
//    and are scoped to the renter it names. Nobody can list other renters'
//    jobs, scripts or results.
//  - Sandbox integrity / tamper reports quarantine a provider and hold its
//    payouts until reviewed.
//  - Money: renters hold prepaid credits. A job escrows its maximum cost when
//    a host accepts it and settles with the metered cost. Provider earnings are
//    recorded per job and paid out in batches (see lib/payouts.js). The SQLite
//    store (lib/store.js) is the single source of truth for all of it.

import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

import { signManifest, publicKeyB64 } from './lib/signing.js';
import { buildJobSpec, createManifest, fitsPolicy, sanitizePolicy, ValidationError } from './lib/manifest.js';
import { newToken, hashToken, safeEqualHex, requireInternalKey, requireRenter, rateLimit } from './lib/auth.js';
import { openStore, TRUST, adjustTrust } from './lib/store.js';
import { runPayouts, createPayoutProcessor, PayoutError } from './lib/payouts.js';
import { pickProvider } from './lib/matching.js';
import {
  aggregatePublicModels,
  calculateReservation,
  calculateSettlement,
  InferenceValidationError,
  openAiError,
  parseChatCompletionRequest,
  pickInferenceProvider,
  sanitizeInferenceOffer,
} from './lib/inference.js';
import { swarmRouter } from './lib/swarm.js';
import { newLinkCode, normalizeLinkCode, LINK_CODE_LENGTH, LINK_CODE_TTL_MS, LINK_CODE_COOLDOWN_MS } from './lib/link-codes.js';
import { startOnboarding, accountReadiness, OnboardingError } from './lib/stripe-onboarding.js';

const MAX_RESULT_CHARS = 1024 * 1024;
// Output files a job may return (the desktop app enforces the same limits).
const MAX_OUTPUT_FILES = 50;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const OUTPUT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// Room for the text output plus 2 MiB of files, base64 encoded, in one message.
const WS_MAX_PAYLOAD = 8 * 1024 * 1024;
const AUTH_TIMEOUT_MS = 10_000;
const HEARTBEAT_STALE_MS = 90_000;
const RUN_GRACE_SECS = 1200; // image pull + setup on top of the job's own limit
const RATE = { cpuPerHour: 0.10, gpuPerHour: 0.50 };
const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'declined', 'expired']);

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isFinite(v) ? v : null);

// Checks the output files a provider sent with a job result. Names must be
// flat and simple, sizes are capped, and the hash is computed here, not taken
// from the provider. Anything wrong is dropped and explained in `notes`.
function parseJobOutputs(list, notes) {
  const problems = Array.isArray(notes)
    ? notes.filter((n) => typeof n === 'string').slice(0, 10).map((n) => str(n, 300))
    : [];
  const files = [];
  if (!Array.isArray(list)) return { files, notes: problems };
  if (list.length > MAX_OUTPUT_FILES) {
    problems.push(`more than ${MAX_OUTPUT_FILES} files: the rest were not kept`);
  }
  const seen = new Set();
  let total = 0;
  for (const item of list.slice(0, MAX_OUTPUT_FILES)) {
    const name = typeof item?.name === 'string' ? item.name : '';
    if (!OUTPUT_NAME.test(name) || name.includes('..') || seen.has(name)) {
      problems.push(`${str(name, 40) || 'a file'} was not kept: unsupported name`);
      continue;
    }
    if (typeof item.contentBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.contentBase64)) {
      problems.push(`${name} was not kept: the contents were not valid`);
      continue;
    }
    const content = Buffer.from(item.contentBase64, 'base64');
    if (total + content.length > MAX_OUTPUT_BYTES) {
      problems.push(`the files are over 2 MiB: ${name} and the rest were not kept`);
      break;
    }
    total += content.length;
    seen.add(name);
    files.push({ name, content, sha256: crypto.createHash('sha256').update(content).digest('hex') });
  }
  return { files, notes: problems };
}

function sanitizeHardware(h) {
  if (!h || typeof h !== 'object') return null;
  return {
    cpuName: str(h.cpuName), cpuCores: num(h.cpuCores), ramTotalGb: num(h.ramTotalGb),
    storageTotalGb: num(h.storageTotalGb),
    gpuName: str(h.gpuName), gpuMemoryGb: num(h.gpuMemoryGb), os: str(h.os, 100),
  };
}

export function createVolcoreServer(config) {
  const {
    signingKey,              // crypto.KeyObject (Ed25519 private)
    internalApiKey,          // website backend -> server
    adminApiKey,             // ops
    allowedOrigins = [],
    store = openStore(':memory:'),
    payoutMode = 'dry_run',  // 'dry_run' records batches and moves no money; 'stripe_connect' transfers
    stripeSecretKey,
    fetchImpl = globalThis.fetch, // injectable so tests never call Stripe
    payoutOnboarding = {},   // { returnUrl, refreshUrl, country } for Stripe's hosted onboarding
    payoutRequestCooldownMs = 10_000, // one Stripe lookup per host this often
    linkCodeCooldownMs = LINK_CODE_COOLDOWN_MS, // one new link code per host this often
    inferenceTimeoutMs = 180_000, // max wait for a local model response / stall
    trustProxy = false,
    enrollLimit = { windowMs: 3_600_000, max: 5 }, // per IP
    log = console,
  } = config;
  const processor = createPayoutProcessor({ mode: payoutMode, stripeSecretKey, fetchImpl });

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });
  app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false }));
  app.use('/api/swarm', express.json({ limit: '256kb' }), swarmRouter(store, internalApiKey));
  app.use(express.json({ limit: '12mb' }));

  const server = createServer(app);
  // Only live connections live here; everything that must survive a restart is in the store.
  const live = new Map();     // providerId -> { ws, hardware, policy, sandbox, inference, activeInferenceIds, lastSeen, busyJobId }
  const inFlightInference = new Map(); // requestId -> active inference session
  const publicClients = new Set();
  const payoutRequestedAt = new Map(); // providerId -> time of its last payout_account_request
  const linkCodeRequestedAt = new Map(); // providerId -> time of its last link_code_request

  // --- helpers ---------------------------------------------------------------

  const send = (ws, event, data) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };
  const getJob = (id) => store.jobs.get(id);
  const saveJob = (job) => store.jobs.put(job);

  function publicProvider(id) {
    const rec = store.providers.get(id);
    const l = live.get(id);
    const activeInferenceCount = l?.activeInferenceIds?.size ?? 0;
    const inference = l?.inference && !rec?.quarantined
      ? {
        ...l.inference,
        activeRequests: activeInferenceCount,
        available: activeInferenceCount < l.inference.maxConcurrent,
      }
      : null;
    const inferenceFull = Boolean(inference && !inference.available);
    const canCompute = Boolean(l?.sandbox?.ok);
    const isBusy = Boolean(l?.busyJobId || (inferenceFull && !canCompute));
    return {
      id,
      status: l && !rec?.quarantined ? (isBusy ? 'busy' : 'online') : 'offline',
      tier: rec?.tier ?? 'community',
      trustScore: rec?.trustScore ?? TRUST.initial,
      hardware: l?.hardware ?? rec?.hardware ?? null,
      gpuAvailable: !!(l?.policy?.allowGpu && l?.sandbox?.gpu),
      inference,
      lastSeen: l?.lastSeen ?? rec?.lastSeen ?? null,
      // What a renter is charged per hour of runtime. Same numbers the escrow uses.
      rates: { cpuPerHour: RATE.cpuPerHour, gpuPerHour: RATE.gpuPerHour },
    };
  }

  function broadcastProvider(id) {
    const msg = JSON.stringify({ event: 'provider_status', data: publicProvider(id) });
    for (const ws of publicClients) if (ws.readyState === 1) ws.send(msg);
  }

  function renterView(job) {
    return {
      id: job.id, providerId: job.providerId, status: job.status, image: job.image,
      limits: job.limits, network: job.network, payoutAmount: job.payoutAmount,
      billedAmount: job.billedAmount ?? null, createdAt: job.createdAt, startedAt: job.startedAt ?? null,
      completedAt: job.completedAt ?? null, error: job.error ?? null, result: job.result ?? null,
    };
  }

  const round6 = (n) => Math.round(n * 1e6) / 1e6;

  // What a job has cost so far at the provider's rate, never above its reservation.
  function meteredAmount(job, now = Date.now()) {
    if (!job.startedAt) return 0;
    const hours = (now - job.startedAt) / 3_600_000;
    return round6(Math.min(job.payoutAmount, hours * (job.limits.gpu ? RATE.gpuPerHour : RATE.cpuPerHour)));
  }

  // Settles a job exactly once (the store enforces it): charges `billed` up to
  // the reservation, releases the rest, and records the host's earning.
  function settleJob(job, billed, { held = false } = {}) {
    const amount = round6(Math.min(job.payoutAmount, Math.max(0, billed)));
    store.settleJob(job, amount, { held, now: Date.now() });
  }

  // Everything the matcher needs, per connected provider.
  function candidates() {
    return [...live].map(([id, l]) => {
      const rec = store.providers.get(id) ?? {};
      return {
        id,
        tier: rec.tier ?? 'community',
        trustScore: rec.trustScore ?? TRUST.initial,
        quarantined: !!rec.quarantined,
        sandboxOk: !!l.sandbox?.ok,
        gpu: !!l.sandbox?.gpu,
        busy: !!l.busyJobId,
        policy: l.policy,
      };
    });
  }

  function inferenceCandidates() {
    return [...live].map(([id, l]) => {
      const rec = store.providers.get(id) ?? {};
      return {
        id,
        tier: rec.tier ?? 'community',
        trustScore: rec.trustScore ?? TRUST.initial,
        quarantined: !!rec.quarantined,
        inference: l.inference ?? null,
        activeInferenceCount: l.activeInferenceIds?.size ?? 0,
      };
    });
  }

  function finalizeInference(requestId, { status, billedMicros = 0, promptTokens = null, completionTokens = null, error = null }) {
    const entry = inFlightInference.get(requestId);
    if (!entry || entry.finished) return null;
    entry.finished = true;
    inFlightInference.delete(requestId);
    const l = live.get(entry.providerId);
    if (l?.activeInferenceIds) l.activeInferenceIds.delete(requestId);
    const rec = store.providers.get(entry.providerId);
    const now = Date.now();
    entry.record.status = status;
    entry.record.promptTokens = promptTokens;
    entry.record.completionTokens = completionTokens;
    entry.record.error = error;
    entry.record.completedAt = now;
    store.settleInference(entry.record, billedMicros, { held: !!rec?.quarantined, now });
    broadcastProvider(entry.providerId);
    return entry;
  }

  function failProviderInference(providerId, message, httpStatus = 502) {
    for (const [requestId, entry] of [...inFlightInference]) {
      if (entry.providerId !== providerId) continue;
      finalizeInference(requestId, { status: 'failed', billedMicros: 0, error: message });
      if (!entry.res.writableEnded) {
        if (entry.res.headersSent) {
          if (entry.stream) {
            entry.res.write(`data: ${JSON.stringify({ error: { message, type: 'server_error', code: 'provider_disconnected' } })}\n\n`);
            entry.res.write('data: [DONE]\n\n');
          }
          entry.res.end();
        } else {
          openAiError(entry.res, httpStatus, message, 'server_error', 'provider_disconnected');
        }
      }
    }
  }

  function quarantine(providerId, reason) {
    const rec = store.providers.update(providerId, (r) => {
      if (!r.quarantined) adjustTrust(r, TRUST.tamper);
      r.quarantined = true;
      r.quarantineReason = reason;
      r.quarantinedAt = Date.now();
    });
    if (!rec) return;
    store.payouts.hold(providerId, Date.now());
    for (const job of store.jobs.listInFlight()) {
      if (job.providerId !== providerId) continue;
      // Provider fault: the renter is not charged for a host we can't trust.
      finishJob(job, 'failed', { error: 'provider quarantined' });
      settleJob(job, 0);
      send(live.get(providerId)?.ws, 'job_cancel', { jobId: job.id });
    }
    failProviderInference(providerId, 'provider quarantined', 503);
    log.warn(`provider ${providerId} quarantined: ${reason}`);
    broadcastProvider(providerId);
  }

  function finishJob(job, status, extra = {}) {
    if (TERMINAL.has(job.status)) return;
    Object.assign(job, extra, { status, completedAt: Date.now() });
    saveJob(job);
    const l = live.get(job.providerId);
    if (l?.busyJobId === job.id) l.busyJobId = null;
    broadcastProvider(job.providerId);
  }

  // Hosted Stripe onboarding for a provider's payout account. Says "ready" when
  // Stripe can pay the host, otherwise gives a link to finish onboarding.
  async function payoutAccountFor(providerId) {
    if (payoutMode !== 'stripe_connect') {
      return { status: 'unavailable', message: 'Payouts are not enabled on this server yet.' };
    }
    if (!payoutOnboarding.returnUrl || !payoutOnboarding.refreshUrl) {
      return { status: 'unavailable', message: 'Payout onboarding is not configured on this server.' };
    }
    const rec = store.providers.get(providerId);
    if (!rec) return { status: 'unavailable', message: 'This machine is not enrolled.' };
    if (rec.stripeAccountId) {
      const { payoutsEnabled } = await accountReadiness({ secretKey: stripeSecretKey, fetchImpl, accountId: rec.stripeAccountId });
      if (payoutsEnabled) return { status: 'ready' };
    }
    const link = await startOnboarding({
      secretKey: stripeSecretKey, fetchImpl, providerId, accountId: rec.stripeAccountId ?? null,
      returnUrl: payoutOnboarding.returnUrl, refreshUrl: payoutOnboarding.refreshUrl, country: payoutOnboarding.country,
    });
    if (link.accountId !== rec.stripeAccountId) {
      store.providers.update(providerId, (r) => { r.stripeAccountId = link.accountId; });
    }
    return { status: 'onboarding', url: link.url, expiresAt: link.expiresAt };
  }

  // --- provider websocket ----------------------------------------------------

  function handleProviderMessage(ws, state, msg) {
    const { event, data = {} } = msg ?? {};
    if (!state.providerId) {
      if (event !== 'auth') return ws.close(4401, 'auth required');
      const rec = store.providers.get(str(data.providerId, 64));
      if (!rec || !safeEqualHex(hashToken(data.token ?? ''), rec.tokenHash)) {
        return ws.close(4401, 'invalid credentials');
      }
      clearTimeout(state.authTimer);
      state.providerId = rec.id;
      const prev = live.get(rec.id);
      if (prev && prev.ws !== ws) prev.ws.close(4409, 'replaced by a newer connection');
      live.set(rec.id, {
        ws,
        hardware: rec.hardware ?? null,
        policy: null,
        sandbox: null,
        inference: null,
        activeInferenceIds: new Set(),
        lastSeen: Date.now(),
        busyJobId: null,
      });
      send(ws, 'auth_ok', { providerId: rec.id, quarantined: !!rec.quarantined, trustScore: rec.trustScore, tier: rec.tier });
      broadcastProvider(rec.id);
      return;
    }

    const id = state.providerId;
    const l = live.get(id);
    if (!l || l.ws !== ws) return;
    l.lastSeen = Date.now();

    switch (event) {
      case 'provider_register': {
        if (data.hardware !== undefined) l.hardware = sanitizeHardware(data.hardware);
        if (data.policy !== undefined) l.policy = sanitizePolicy(data.policy);
        if (data.inference !== undefined) l.inference = sanitizeInferenceOffer(data.inference);
        store.providers.update(id, (r) => { r.hardware = l.hardware; r.lastSeen = l.lastSeen; });
        broadcastProvider(id);
        break;
      }
      case 'inference_register': {
        l.inference = sanitizeInferenceOffer(data?.offer === undefined ? data : data.offer);
        broadcastProvider(id);
        break;
      }
      case 'inference_chunk': {
        const requestId = str(data?.requestId, 64);
        const entry = inFlightInference.get(requestId);
        if (!entry || entry.providerId !== id || entry.finished) return;
        entry.deadline = Date.now() + inferenceTimeoutMs;
        const chunk = data?.chunk;
        if (chunk && typeof chunk === 'object') {
          if (chunk.usage && typeof chunk.usage === 'object') {
            entry.reportedUsage = chunk.usage;
          }
          const delta = chunk.choices?.[0]?.delta;
          if (typeof delta?.content === 'string') entry.outputChars += delta.content.length;
          if (typeof delta?.reasoning_content === 'string') entry.outputChars += delta.reasoning_content.length;
          if (Array.isArray(delta?.tool_calls)) entry.outputChars += JSON.stringify(delta.tool_calls).length;
          if (entry.stream && !entry.res.writableEnded) {
            const outChunk = { ...chunk, id: chunk.id || entry.record.id, model: entry.record.model };
            entry.res.write(`data: ${JSON.stringify(outChunk)}\n\n`);
            entry.chunksSent += 1;
          }
        }
        break;
      }
      case 'inference_done': {
        const requestId = str(data?.requestId, 64);
        const entry = inFlightInference.get(requestId);
        if (!entry || entry.providerId !== id || entry.finished) return;
        const responseObj = data?.response && typeof data.response === 'object' ? data.response : null;
        if (responseObj) {
          const msg = responseObj.choices?.[0]?.message;
          if (typeof msg?.content === 'string') entry.outputChars = Math.max(entry.outputChars, msg.content.length);
          if (typeof msg?.reasoning_content === 'string') entry.outputChars = Math.max(entry.outputChars, msg.reasoning_content.length);
          if (Array.isArray(msg?.tool_calls)) entry.outputChars = Math.max(entry.outputChars, JSON.stringify(msg.tool_calls).length);
        }
        const usage = data?.usage ?? responseObj?.usage ?? entry.reportedUsage ?? {};
        const settled = calculateSettlement({
          reportedPromptTokens: usage.prompt_tokens,
          reportedCompletionTokens: usage.completion_tokens,
          outputChars: entry.outputChars,
          maxPromptTokens: entry.maxPromptTokens,
          effectiveMaxTokens: entry.effectiveMaxTokens,
          pricing: entry.pricing,
          reservedMicros: entry.record.reservedMicros,
        });
        finalizeInference(requestId, {
          status: 'completed',
          billedMicros: settled.billedMicros,
          promptTokens: settled.promptTokens,
          completionTokens: settled.completionTokens,
        });
        store.providers.update(id, (r) => { adjustTrust(r, TRUST.completed); r.completedJobs = (r.completedJobs ?? 0) + 1; });

        const finalUsage = {
          prompt_tokens: settled.promptTokens,
          completion_tokens: settled.completionTokens,
          total_tokens: settled.promptTokens + settled.completionTokens,
        };
        if (!entry.res.writableEnded) {
          if (entry.stream) {
            entry.res.write(`data: ${JSON.stringify({
              id: entry.record.id,
              object: 'chat.completion.chunk',
              created: Math.floor(entry.record.createdAt / 1000),
              model: entry.record.model,
              choices: [],
              usage: finalUsage,
            })}\n\n`);
            entry.res.write('data: [DONE]\n\n');
            entry.res.end();
          } else if (responseObj) {
            entry.res.status(200).json({
              ...responseObj,
              id: responseObj.id || entry.record.id,
              object: responseObj.object || 'chat.completion',
              created: responseObj.created || Math.floor(entry.record.createdAt / 1000),
              model: entry.record.model,
              usage: finalUsage,
            });
          } else {
            entry.res.status(200).json({
              id: entry.record.id,
              object: 'chat.completion',
              created: Math.floor(entry.record.createdAt / 1000),
              model: entry.record.model,
              choices: [{
                index: 0,
                message: { role: 'assistant', content: str(data?.content, MAX_RESULT_CHARS) },
                finish_reason: str(data?.finishReason, 32) || 'stop',
              }],
              usage: finalUsage,
            });
          }
        }
        break;
      }
      case 'inference_error': {
        const requestId = str(data?.requestId, 64);
        const entry = inFlightInference.get(requestId);
        if (!entry || entry.providerId !== id || entry.finished) return;
        const message = str(data?.message, 300) || 'local model failed to process request';
        const httpStatus = Number.isInteger(data?.status) && data.status >= 400 && data.status < 600
          ? data.status
          : 502;
        finalizeInference(requestId, { status: 'failed', billedMicros: 0, error: message });
        if (!entry.res.writableEnded) {
          if (entry.res.headersSent) {
            if (entry.stream) {
              entry.res.write(`data: ${JSON.stringify({ error: { message, type: 'server_error', code: 'inference_error' } })}\n\n`);
              entry.res.write('data: [DONE]\n\n');
            }
            entry.res.end();
          } else {
            openAiError(entry.res, httpStatus, message, httpStatus < 500 ? 'invalid_request_error' : 'server_error', 'inference_error');
          }
        }
        break;
      }
      case 'provider_heartbeat':
        break;
      case 'sandbox_report': {
        const problems = Array.isArray(data.problems) ? data.problems.map((p) => str(p, 300)).slice(0, 20) : [];
        l.sandbox = { ok: data.ok === true && problems.length === 0, gpu: data.gpu === true, problems, at: Date.now() };
        const tamper = Number.isInteger(data.tamperEvents) && data.tamperEvents > 0;
        // A modified sandbox or a person shelling into it means renter
        // workloads on this machine can no longer be trusted.
        if (tamper || (data.integrity === false)) {
          quarantine(id, tamper ? 'tamper event reported by sandbox' : `sandbox modified: ${problems.join('; ')}`);
        }
        broadcastProvider(id);
        break;
      }
      case 'job_accept':
      case 'job_start': {
        const job = getJob(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'offered') return;
        job.status = 'running';
        job.startedAt = Date.now();
        saveJob(job);
        break;
      }
      case 'job_decline': {
        const job = getJob(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'offered') return;
        finishJob(job, 'declined', { error: str(data.reason, 300) || 'declined by provider' });
        settleJob(job, 0);
        break;
      }
      case 'job_result': {
        const job = getJob(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'running') return;
        const exitCode = Number.isInteger(data.exitCode) ? data.exitCode : null;
        const rec = store.providers.get(id);
        const outputs = parseJobOutputs(data.outputs, data.outputNotes);
        // Stored before the job is marked finished, so a renter who sees the
        // result can always download its files.
        store.transaction(() => store.outputs.putAll(job.id, outputs.files));
        finishJob(job, exitCode === 0 ? 'completed' : 'failed', {
          result: {
            exitCode,
            stdout: str(data.stdout, MAX_RESULT_CHARS),
            stderr: str(data.stderr, MAX_RESULT_CHARS),
            timedOut: data.timedOut === true,
            outputTruncated: data.outputTruncated === true,
            outputNotes: outputs.notes,
          },
        });
        // The job ran, so the renter pays for the metered time and the host earns it.
        settleJob(job, meteredAmount(job), { held: !!rec?.quarantined });
        store.providers.update(id, (r) => { adjustTrust(r, TRUST.completed); r.completedJobs = (r.completedJobs ?? 0) + 1; });
        break;
      }
      case 'provider_earnings_request':
        send(ws, 'provider_earnings', store.payouts.summaryFor(id));
        break;
      case 'redeem_invite': {
        // Invite codes are 256-bit random values, so guessing one is not practical.
        const code = str(data.code, 200);
        const now = Date.now();
        const redeemed = code
          ? store.transaction(() => {
            const invite = store.invites.redeem(hashToken(code), id, now);
            if (invite) store.providers.update(id, (r) => { r.tier = invite.tier; });
            return invite;
          })
          : null;
        send(ws, 'invite_result', redeemed
          ? { ok: true, tier: redeemed.tier }
          : { ok: false, error: 'That invite code is not valid, has expired, or was already used.' });
        break;
      }
      case 'payout_account_request': {
        // Each request can call Stripe, so one host cannot ask over and over.
        const now = Date.now();
        if (now - (payoutRequestedAt.get(id) ?? 0) < payoutRequestCooldownMs) {
          send(ws, 'payout_account', { status: 'error', message: 'Wait a few seconds before checking payout setup again.' });
          break;
        }
        payoutRequestedAt.set(id, now);
        payoutAccountFor(id)
          .then((reply) => send(ws, 'payout_account', reply))
          .catch((err) => {
            if (!(err instanceof OnboardingError)) log.error(err);
            send(ws, 'payout_account', {
              status: 'error',
              message: err instanceof OnboardingError ? err.message : 'Could not reach the payment provider. Try again later.',
            });
          });
        break;
      }
      case 'link_code_request': {
        // The owner enters this code on the website to claim the machine. A new
        // request replaces the previous code; the cooldown stops bursts.
        const now = Date.now();
        if (now - (linkCodeRequestedAt.get(id) ?? 0) < linkCodeCooldownMs) {
          send(ws, 'link_code', { ok: false, error: 'Wait a few seconds before asking for another code.' });
          break;
        }
        linkCodeRequestedAt.set(id, now);
        const code = newLinkCode();
        const expiresAt = now + LINK_CODE_TTL_MS;
        store.linkCodes.issue({ codeHash: hashToken(normalizeLinkCode(code)), providerId: id, now, expiresAt });
        send(ws, 'link_code', { ok: true, code, expiresAt });
        break;
      }
      default:
        break;
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/ws/provider' && pathname !== '/ws/public') {
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (pathname === '/ws/public' && origin && allowedOrigins.length && !allowedOrigins.includes(origin)) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (pathname === '/ws/public') {
        publicClients.add(ws);
        send(ws, 'providers_list', store.providers.list().map((r) => publicProvider(r.id)));
        ws.on('message', () => {}); // read-only feed
        ws.on('close', () => publicClients.delete(ws));
        return;
      }
      const state = { providerId: null, authTimer: setTimeout(() => ws.close(4401, 'auth timeout'), AUTH_TIMEOUT_MS) };
      ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return ws.close(4400, 'invalid json'); }
        handleProviderMessage(ws, state, msg);
      });
      ws.on('close', () => {
        clearTimeout(state.authTimer);
        const id = state.providerId;
        if (id && live.get(id)?.ws === ws) {
          live.delete(id);
          failProviderInference(id, 'provider disconnected', 502);
          broadcastProvider(id);
        }
      });
    });
  });

  // --- public REST -----------------------------------------------------------

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.get('/api/signing-key', (req, res) => res.json({ publicKey: publicKeyB64(signingKey) }));

  app.get('/api/providers', (req, res) => res.json(store.providers.list().map((r) => publicProvider(r.id))));
  app.get('/api/providers/:id', (req, res) => {
    if (!store.providers.get(req.params.id)) return res.status(404).json({ error: 'provider not found' });
    res.json(publicProvider(req.params.id));
  });

  function listPublicModels() {
    return aggregatePublicModels(store.providers.list().map((r) => publicProvider(r.id)));
  }
  function findPublicModel(id) {
    const needle = String(id ?? '').toLowerCase();
    return listPublicModels().data.find((m) => m.id.toLowerCase() === needle) ?? null;
  }

  app.get(['/api/models', '/v1/models'], (req, res) => {
    res.json(listPublicModels());
  });
  app.get(['/api/models/:id', '/v1/models/:id'], (req, res) => {
    const model = findPublicModel(req.params.id);
    if (!model) return openAiError(res, 404, `model '${req.params.id}' not found`, 'invalid_request_error', 'model_not_found');
    res.json(model);
  });

  // A new machine gets an id + secret. It starts as an unproven community
  // host; trust is earned through completed work.
  app.post('/api/providers/enroll', rateLimit(enrollLimit), (req, res) => {
    const id = `prov_${crypto.randomUUID().replace(/-/g, '')}`;
    const token = newToken();
    store.providers.put({
      id, tokenHash: hashToken(token), createdAt: Date.now(), tier: 'community',
      trustScore: TRUST.initial, quarantined: false, completedJobs: 0, hardware: null,
    });
    res.status(201).json({ providerId: id, token });
  });

  // --- renter REST (website backend only) -----------------------------------

  const renter = express.Router();
  renter.use(requireInternalKey(internalApiKey), requireRenter);
  renter.use(rateLimit({ windowMs: 60_000, max: 120, key: (req) => req.renterId }));

  renter.post('/jobs', (req, res) => {
    let spec;
    try {
      spec = buildJobSpec(req.body);
    } catch (e) {
      if (e instanceof ValidationError) return res.status(400).json({ error: e.message });
      throw e;
    }
    // Maximum cost: the job at its full time limit. This is escrowed up front.
    const hours = spec.limits.timeoutSecs / 3600;
    const payoutAmount = round6(hours * (spec.limits.gpu ? RATE.gpuPerHour : RATE.cpuPerHour));

    // A named provider is checked exactly as before. Without one, the server
    // matches the best eligible online provider.
    const named = str(req.body?.providerId, 64);
    let providerId;
    if (named) {
      const rec = store.providers.get(named);
      const l = live.get(named);
      if (!rec || !l) return res.status(409).json({ error: 'provider is offline' });
      if (rec.quarantined) return res.status(409).json({ error: 'provider is not accepting work' });
      if (!l.sandbox?.ok) return res.status(409).json({ error: 'provider sandbox is not healthy' });
      if (l.busyJobId) return res.status(409).json({ error: 'provider is busy' });
      if (spec.limits.gpu && !l.sandbox.gpu) return res.status(409).json({ error: 'provider has no GPU available' });
      if (!fitsPolicy(spec.limits, spec.network, l.policy)) return res.status(409).json({ error: 'job exceeds what this provider shares' });
      providerId = named;
    } else {
      providerId = pickProvider(candidates(), spec);
      if (!providerId) return res.status(409).json({ error: 'no provider is available for this job right now' });
    }

    const manifest = createManifest(spec, { providerId, payoutAmount });
    const offer = signManifest(manifest, signingKey);

    // Keep only what the renter needs to see later; inputs and env (which
    // may hold secrets) are not retained after the offer is sent.
    const job = {
      id: manifest.jobId, renterId: req.renterId, providerId, image: spec.image, limits: spec.limits,
      network: spec.network, payoutAmount, status: 'offered', createdAt: Date.now(),
      startedAt: null, completedAt: null, error: null, result: null, billedAmount: null,
      offerExpiresAt: manifest.expiresAt * 1000,
    };
    // The renter must be able to cover the maximum cost before anything runs.
    // The escrow and the job are saved in one transaction.
    if (!store.reserveForJob(job)) {
      const { available } = store.renterBalance(req.renterId);
      return res.status(402).json({ error: `not enough credits: this job can cost up to ${payoutAmount} and you have ${available} available` });
    }
    const l = live.get(providerId);
    l.busyJobId = job.id;
    send(l.ws, 'job_offer', { jobId: job.id, offer });
    broadcastProvider(providerId);
    res.status(201).json(renterView(job));
  });

  renter.get('/billing', (req, res) => {
    res.json(store.renterSummary(req.renterId));
  });

  renter.get('/inference', (req, res) => {
    res.json(store.inference.listForRenter(req.renterId));
  });

  renter.get('/v1/models', (req, res) => {
    res.json(listPublicModels());
  });

  renter.get('/v1/models/:id', (req, res) => {
    const model = findPublicModel(req.params.id);
    if (!model) return openAiError(res, 404, `model '${req.params.id}' not found`, 'invalid_request_error', 'model_not_found');
    res.json(model);
  });

  renter.post('/v1/chat/completions', (req, res) => {
    let spec;
    try {
      spec = parseChatCompletionRequest(req.body, {
        headerProviderId: req.header('x-volcore-provider') ?? '',
      });
    } catch (e) {
      if (e instanceof InferenceValidationError) {
        return openAiError(res, e.status, e.message, e.type, e.code);
      }
      throw e;
    }

    const allCandidates = inferenceCandidates();
    const provider = pickInferenceProvider(allCandidates, {
      modelId: spec.modelId,
      providerId: spec.providerId,
    });
    if (!provider) {
      const needle = spec.modelId.toLowerCase();
      const anyMatching = allCandidates.some((c) => !c.quarantined && c.inference?.modelId.toLowerCase() === needle
        && (!spec.providerId || c.id === spec.providerId));
      if (anyMatching) {
        return openAiError(res, 503, `All providers serving '${spec.modelId}' are currently busy. Retry shortly.`, 'server_error', 'server_overloaded');
      }
      return openAiError(res, 404, `No online provider is offering model '${spec.modelId}'.`, 'invalid_request_error', 'model_not_found');
    }

    const offer = provider.inference;
    const { maxPromptTokens, effectiveMaxTokens, reservedMicros } = calculateReservation(spec, offer);
    const now = Date.now();
    const requestId = `inf_${crypto.randomUUID().replace(/-/g, '')}`;
    const record = {
      id: requestId,
      renterId: req.renterId,
      providerId: provider.id,
      model: offer.modelId,
      status: 'in_flight',
      inputRatePerMillion: offer.pricing.inputPerMillion,
      outputRatePerMillion: offer.pricing.outputPerMillion,
      reservedMicros,
      billedMicros: null,
      billedAmount: null,
      promptTokens: null,
      completionTokens: null,
      createdAt: now,
      completedAt: null,
      error: null,
    };

    if (!store.reserveForInference(record)) {
      const { available } = store.renterBalance(req.renterId);
      const neededUsd = round6(reservedMicros / 1e6);
      return openAiError(
        res,
        402,
        `Not enough credits: this request reserves up to $${neededUsd} and you have $${available} available.`,
        'insufficient_quota',
        'insufficient_quota',
      );
    }

    const l = live.get(provider.id);
    if (!l) {
      store.settleInference(record, 0, { now: Date.now() });
      return openAiError(res, 503, 'Selected provider went offline.', 'server_error', 'provider_offline');
    }

    l.activeInferenceIds.add(requestId);
    const entry = {
      record,
      providerId: provider.id,
      stream: spec.stream,
      res,
      maxPromptTokens,
      effectiveMaxTokens,
      pricing: offer.pricing,
      outputChars: 0,
      reportedUsage: null,
      chunksSent: 0,
      startedAt: now,
      deadline: now + inferenceTimeoutMs,
      finished: false,
    };
    inFlightInference.set(requestId, entry);
    broadcastProvider(provider.id);

    res.setHeader('X-Volcore-Request-Id', requestId);
    res.setHeader('X-Volcore-Provider', provider.id);
    if (spec.stream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    }

    // If the renter disconnects mid-request, cancel generation on the host and
    // settle only for tokens already delivered (0 if nothing was streamed yet).
    res.on('close', () => {
      if (res.writableEnded || entry.finished) return;
      send(live.get(provider.id)?.ws, 'inference_cancel', { requestId });
      const billed = entry.chunksSent > 0
        ? calculateSettlement({
          reportedPromptTokens: entry.reportedUsage?.prompt_tokens,
          reportedCompletionTokens: entry.reportedUsage?.completion_tokens,
          outputChars: entry.outputChars,
          maxPromptTokens: entry.maxPromptTokens,
          effectiveMaxTokens: entry.effectiveMaxTokens,
          pricing: entry.pricing,
          reservedMicros: entry.record.reservedMicros,
        })
        : { promptTokens: 0, completionTokens: 0, billedMicros: 0 };
      finalizeInference(requestId, {
        status: 'cancelled',
        billedMicros: billed.billedMicros,
        promptTokens: billed.promptTokens,
        completionTokens: billed.completionTokens,
        error: 'client disconnected',
      });
    });

    send(l.ws, 'inference_offer', {
      requestId,
      stream: spec.stream,
      payload: {
        ...spec.payload,
        max_tokens: effectiveMaxTokens,
      },
    });
  });

  renter.get('/jobs', (req, res) => {
    res.json(store.jobs.listForRenter(req.renterId).map((job) => ({ ...renterView(job), outputs: store.outputs.list(job.id) })));
  });

  renter.get('/jobs/:id', (req, res) => {
    const job = getJob(req.params.id);
    if (!job || job.renterId !== req.renterId) return res.status(404).json({ error: 'job not found' });
    res.json({ ...renterView(job), outputs: store.outputs.list(job.id) });
  });

  renter.get('/jobs/:id/outputs/:name', (req, res) => {
    const job = getJob(req.params.id);
    if (!job || job.renterId !== req.renterId) return res.status(404).json({ error: 'job not found' });
    const file = store.outputs.get(job.id, req.params.name);
    if (!file) return res.status(404).json({ error: 'file not found' });
    // Names were checked when stored (flat, no quotes), so the header is safe.
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${file.name}"`,
      'Content-Length': String(file.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.send(Buffer.from(file.content));
  });

  renter.post('/jobs/:id/cancel', (req, res) => {
    const job = getJob(req.params.id);
    if (!job || job.renterId !== req.renterId) return res.status(404).json({ error: 'job not found' });
    if (TERMINAL.has(job.status)) return res.status(409).json({ error: 'job already finished' });
    const wasRunning = job.status === 'running';
    send(live.get(job.providerId)?.ws, 'job_cancel', { jobId: job.id });
    // Cancelled before it started: nothing is charged. Cancelled while running: the time used is charged.
    const billed = wasRunning ? meteredAmount(job) : 0;
    finishJob(job, 'cancelled');
    settleJob(job, billed, { held: !!store.providers.get(job.providerId)?.quarantined });
    res.json(renterView(job));
  });

  // Machines this renter has linked from the desktop app. Earnings come from the ledger.
  renter.get('/hosts', (req, res) => {
    res.json(store.providers.listOwnedBy(req.renterId).map((rec) => ({
      ...publicProvider(rec.id),
      quarantined: rec.quarantined,
      quarantineReason: rec.quarantineReason ?? null,
      completedJobs: rec.completedJobs,
      earnings: store.payouts.summaryFor(rec.id, 10),
    })));
  });

  // The owner enters the code shown in Volcore Host. Codes work once, and a
  // machine already linked to another account cannot be taken over.
  renter.post('/hosts/claim', (req, res) => {
    const code = normalizeLinkCode(req.body?.code);
    if (code.length !== LINK_CODE_LENGTH) {
      return res.status(400).json({ error: `Enter the ${LINK_CODE_LENGTH}-character code shown in Volcore Host.` });
    }
    const now = Date.now();
    const codeHash = hashToken(code);
    const outcome = store.transaction(() => {
      const providerId = store.linkCodes.find(codeHash, now);
      if (!providerId) return { status: 400, error: 'That code is not valid or has expired. Ask Volcore Host for a new one.' };
      const rec = store.providers.get(providerId);
      if (!rec) return { status: 400, error: 'That code is not valid or has expired. Ask Volcore Host for a new one.' };
      if (rec.ownerRenterId && rec.ownerRenterId !== req.renterId) {
        return { status: 409, error: 'This machine is already linked to another account.' };
      }
      store.linkCodes.consume(codeHash, now);
      store.providers.update(providerId, (r) => { r.ownerRenterId = req.renterId; });
      return { status: 201, providerId };
    });
    if (outcome.error) return res.status(outcome.status).json({ error: outcome.error });
    res.status(201).json({ ...publicProvider(outcome.providerId), linked: true });
  });

  renter.delete('/hosts/:id', (req, res) => {
    const rec = store.providers.get(req.params.id);
    if (!rec || rec.ownerRenterId !== req.renterId) return res.status(404).json({ error: 'machine not found' });
    store.providers.update(rec.id, (r) => { r.ownerRenterId = null; });
    res.json({ ok: true });
  });

  renter.get('/favorites', (req, res) => {
    const saved = store.favorites.listFor(req.renterId).filter((f) => store.providers.get(f.providerId));
    res.json(saved.map((f) => ({ providerId: f.providerId, savedAt: f.savedAt, host: publicProvider(f.providerId) })));
  });

  // Saving is idempotent: saving twice keeps one favorite.
  renter.put('/favorites/:providerId', (req, res) => {
    if (!store.providers.get(req.params.providerId)) return res.status(404).json({ error: 'machine not found' });
    store.favorites.put(req.renterId, req.params.providerId, Date.now());
    res.json({ ok: true, providerId: req.params.providerId });
  });

  renter.delete('/favorites/:providerId', (req, res) => {
    store.favorites.delete(req.renterId, req.params.providerId);
    res.json({ ok: true });
  });

  app.use('/api/renter', renter);

  // --- admin REST ------------------------------------------------------------

  const admin = express.Router();
  admin.use(requireInternalKey(adminApiKey));
  admin.get('/providers', (req, res) => res.json(store.providers.list().map(({ tokenHash, ...r }) => r)));
  admin.post('/providers/:id/clear-quarantine', (req, res) => {
    const rec = store.providers.update(req.params.id, (r) => { r.quarantined = false; r.quarantineReason = null; });
    if (!rec) return res.status(404).json({ error: 'provider not found' });
    store.payouts.release(rec.id, Date.now());
    broadcastProvider(rec.id);
    res.json({ ok: true });
  });
  // Prepaid credits. There is no card payment yet, so an operator grants them.
  admin.post('/renters/:id/credits', (req, res) => {
    const renterId = req.params.id;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(renterId)) return res.status(400).json({ error: 'invalid renter id' });
    const amount = req.body?.amount;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000) return res.status(400).json({ error: 'amount must be greater than 0 and at most 10000' });
    res.status(201).json(store.grantCredits(renterId, round6(amount), str(req.body?.note, 200)));
  });
  // Runs a payout batch for each provider whose pending earnings reach the minimum
  // ($1), or any amount with force. In dry_run mode the batch is recorded and no
  // money moves. Unfinished batches are retried with the same idempotency key.
  admin.post('/payouts/run', async (req, res, next) => {
    try {
      const results = await runPayouts(store, processor, { force: req.body?.force === true });
      res.json({ mode: processor.name, results });
    } catch (err) {
      if (err instanceof PayoutError) return res.status(409).json({ error: err.message });
      next(err);
    }
  });
  // Invite codes onboard vetted partners as verified hosts. A code is shown once;
  // only its hash is stored. The partner redeems it from the desktop app.
  admin.post('/invites', (req, res) => {
    const tier = req.body?.tier ?? 'verified';
    if (!['community', 'verified'].includes(tier)) return res.status(400).json({ error: 'tier must be community or verified' });
    const label = str(req.body?.label, 100).trim();
    if (!label) return res.status(400).json({ error: 'label is required (for example the partner name)' });
    const days = req.body?.expiresInDays ?? 14;
    if (!Number.isInteger(days) || days < 1 || days > 30) return res.status(400).json({ error: 'expiresInDays must be a whole number from 1 to 30' });
    const now = Date.now();
    const code = newToken();
    const invite = {
      id: `inv_${crypto.randomUUID().replace(/-/g, '')}`, codeHash: hashToken(code), tier, label,
      createdAt: now, expiresAt: now + days * 86_400_000,
    };
    store.invites.add(invite);
    res.status(201).json({ id: invite.id, code, tier, label, expiresAt: invite.expiresAt });
  });
  admin.get('/invites', (req, res) => res.json(store.invites.list()));
  admin.delete('/invites/:id', (req, res) => {
    if (!store.invites.revoke(req.params.id)) return res.status(404).json({ error: 'no unused invite with that id' });
    res.json({ ok: true });
  });
  admin.post('/providers/:id/tier', (req, res) => {
    const tier = req.body?.tier;
    if (!['community', 'verified'].includes(tier)) return res.status(400).json({ error: 'tier must be community or verified' });
    const rec = store.providers.update(req.params.id, (r) => { r.tier = tier; });
    if (!rec) return res.status(404).json({ error: 'provider not found' });
    res.json({ ok: true });
  });
  admin.post('/providers/:id/revoke', (req, res) => {
    const rec = store.providers.update(req.params.id, (r) => { r.tokenHash = hashToken(newToken()); r.quarantined = true; r.quarantineReason = 'revoked'; });
    if (!rec) return res.status(404).json({ error: 'provider not found' });
    live.get(rec.id)?.ws.close(4403, 'revoked');
    res.json({ ok: true });
  });
  app.use('/api/admin', admin);

  // Errors never leak stack traces.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'request too large' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid json' });
    log.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  // --- housekeeping ----------------------------------------------------------

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const job of store.jobs.listInFlight()) {
      if (job.status === 'offered' && now > job.offerExpiresAt) {
        finishJob(job, 'expired', { error: 'provider did not start the job in time' });
        settleJob(job, 0);
      } else if (job.status === 'running' && now > job.startedAt + (job.limits.timeoutSecs + RUN_GRACE_SECS) * 1000) {
        // The provider went silent: a provider fault, so the renter is not charged.
        finishJob(job, 'failed', { error: 'provider never reported a result' });
        settleJob(job, 0);
        store.providers.update(job.providerId, (r) => adjustTrust(r, TRUST.providerFault));
      }
    }
    // Clean up timed-out or orphaned inference requests so renter credits never stay stuck.
    for (const [requestId, entry] of [...inFlightInference]) {
      if (now > entry.deadline) {
        send(live.get(entry.providerId)?.ws, 'inference_cancel', { requestId });
        finalizeInference(requestId, { status: 'failed', billedMicros: 0, error: 'provider timed out' });
        store.providers.update(entry.providerId, (r) => adjustTrust(r, TRUST.providerFault));
        if (!entry.res.writableEnded) {
          if (entry.res.headersSent) {
            if (entry.stream) {
              entry.res.write(`data: ${JSON.stringify({ error: { message: 'provider timed out', type: 'server_error', code: 'timeout' } })}\n\n`);
              entry.res.write('data: [DONE]\n\n');
            }
            entry.res.end();
          } else {
            openAiError(entry.res, 504, 'Provider timed out before completing the request.', 'server_error', 'timeout');
          }
        }
      }
    }
    for (const row of store.inference.listInFlight()) {
      if (!inFlightInference.has(row.id)) {
        row.status = 'failed';
        row.error = 'interrupted by server restart';
        row.completedAt = now;
        store.settleInference(row, 0, { now });
      }
    }
    // Finished jobs are forgotten after a day (results are the renter's to keep).
    // Their payout rows stay: the ledger outlives the job retention window.
    store.jobs.purgeFinishedBefore(now - 86_400_000);
    store.inference.purgeFinishedBefore(now - 86_400_000);
    for (const [id, l] of live) {
      if (now - l.lastSeen > HEARTBEAT_STALE_MS) {
        l.ws.terminate();
        live.delete(id);
        failProviderInference(id, 'provider heartbeat timed out', 504);
        broadcastProvider(id);
      }
    }
  }, 5_000);
  sweeper.unref();

  server.on('close', () => clearInterval(sweeper));

  return { app, server, live, store };
}
