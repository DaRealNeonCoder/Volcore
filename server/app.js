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

import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

import { signManifest, publicKeyB64 } from './lib/signing.js';
import { buildJobSpec, createManifest, fitsPolicy, sanitizePolicy, ValidationError } from './lib/manifest.js';
import { newToken, hashToken, safeEqualHex, requireInternalKey, requireRenter, rateLimit } from './lib/auth.js';
import { ProviderStore, TRUST, adjustTrust } from './lib/store.js';

const MAX_RESULT_CHARS = 1024 * 1024;
const AUTH_TIMEOUT_MS = 10_000;
const HEARTBEAT_STALE_MS = 90_000;
const RUN_GRACE_SECS = 1200; // image pull + setup on top of the job's own limit
const RATE = { cpuPerHour: 0.10, gpuPerHour: 0.50 };

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isFinite(v) ? v : null);

function sanitizeHardware(h) {
  if (!h || typeof h !== 'object') return null;
  return {
    cpuName: str(h.cpuName), cpuCores: num(h.cpuCores), ramTotalGb: num(h.ramTotalGb),
    gpuName: str(h.gpuName), gpuMemoryGb: num(h.gpuMemoryGb), os: str(h.os, 100),
  };
}

export function createVolcoreServer(config) {
  const {
    signingKey,              // crypto.KeyObject (Ed25519 private)
    internalApiKey,          // website backend -> server
    adminApiKey,             // ops
    allowedOrigins = [],
    store = new ProviderStore(null),
    trustProxy = false,
    enrollLimit = { windowMs: 3_600_000, max: 5 }, // per IP
    log = console,
  } = config;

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
  app.use(express.json({ limit: '12mb' }));

  const server = createServer(app);
  const live = new Map();     // providerId -> { ws, hardware, policy, sandbox, lastSeen, busyJobId }
  const jobs = new Map();     // jobId -> job
  const publicClients = new Set();

  // --- helpers ---------------------------------------------------------------

  const send = (ws, event, data) => { if (ws?.readyState === 1) ws.send(JSON.stringify({ event, data })); };

  function publicProvider(id) {
    const rec = store.get(id);
    const l = live.get(id);
    return {
      id,
      status: l && !rec?.quarantined ? (l.busyJobId ? 'busy' : 'online') : 'offline',
      tier: rec?.tier ?? 'community',
      trustScore: rec?.trustScore ?? TRUST.initial,
      hardware: l?.hardware ?? rec?.hardware ?? null,
      gpuAvailable: !!(l?.policy?.allowGpu && l?.sandbox?.gpu),
      lastSeen: l?.lastSeen ?? rec?.lastSeen ?? null,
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

  function quarantine(providerId, reason) {
    const rec = store.update(providerId, (r) => {
      if (!r.quarantined) adjustTrust(r, TRUST.tamper);
      r.quarantined = true;
      r.quarantineReason = reason;
      r.quarantinedAt = Date.now();
    });
    if (!rec) return;
    for (const job of jobs.values()) {
      if (job.providerId !== providerId) continue;
      if (job.payoutStatus === 'pending') job.payoutStatus = 'held';
      if (job.status === 'offered' || job.status === 'running') {
        finishJob(job, 'failed', { error: 'provider quarantined' });
        send(live.get(providerId)?.ws, 'job_cancel', { jobId: job.id });
      }
    }
    log.warn(`provider ${providerId} quarantined: ${reason}`);
    broadcastProvider(providerId);
  }

  function finishJob(job, status, extra = {}) {
    if (['completed', 'failed', 'cancelled', 'declined', 'expired'].includes(job.status)) return;
    Object.assign(job, extra, { status, completedAt: Date.now() });
    const l = live.get(job.providerId);
    if (l?.busyJobId === job.id) l.busyJobId = null;
    broadcastProvider(job.providerId);
  }

  // --- provider websocket ----------------------------------------------------

  function handleProviderMessage(ws, state, msg) {
    const { event, data = {} } = msg ?? {};
    if (!state.providerId) {
      if (event !== 'auth') return ws.close(4401, 'auth required');
      const rec = store.get(str(data.providerId, 64));
      if (!rec || !safeEqualHex(hashToken(data.token ?? ''), rec.tokenHash)) {
        return ws.close(4401, 'invalid credentials');
      }
      clearTimeout(state.authTimer);
      state.providerId = rec.id;
      const prev = live.get(rec.id);
      if (prev && prev.ws !== ws) prev.ws.close(4409, 'replaced by a newer connection');
      live.set(rec.id, { ws, hardware: rec.hardware ?? null, policy: null, sandbox: null, lastSeen: Date.now(), busyJobId: null });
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
        l.hardware = sanitizeHardware(data.hardware);
        l.policy = sanitizePolicy(data.policy);
        store.update(id, (r) => { r.hardware = l.hardware; r.lastSeen = l.lastSeen; });
        broadcastProvider(id);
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
        const job = jobs.get(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'offered') return;
        job.status = 'running';
        job.startedAt = Date.now();
        break;
      }
      case 'job_decline': {
        const job = jobs.get(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'offered') return;
        finishJob(job, 'declined', { error: str(data.reason, 300) || 'declined by provider' });
        break;
      }
      case 'job_result': {
        const job = jobs.get(str(data.jobId, 64));
        if (!job || job.providerId !== id || job.status !== 'running') return;
        const exitCode = Number.isInteger(data.exitCode) ? data.exitCode : null;
        const durationHours = (Date.now() - job.startedAt) / 3_600_000;
        const billed = Math.min(job.payoutAmount, durationHours * (job.limits.gpu ? RATE.gpuPerHour : RATE.cpuPerHour));
        const rec = store.get(id);
        finishJob(job, exitCode === 0 ? 'completed' : 'failed', {
          result: {
            exitCode,
            stdout: str(data.stdout, MAX_RESULT_CHARS),
            stderr: str(data.stderr, MAX_RESULT_CHARS),
            timedOut: data.timedOut === true,
            outputTruncated: data.outputTruncated === true,
          },
          billedAmount: Math.round(billed * 1e6) / 1e6,
          payoutStatus: rec?.quarantined ? 'held' : 'pending',
        });
        store.update(id, (r) => { adjustTrust(r, TRUST.completed); r.completedJobs = (r.completedJobs ?? 0) + 1; });
        break;
      }
      default:
        break;
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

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
        send(ws, 'providers_list', store.all().map((r) => publicProvider(r.id)));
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
          broadcastProvider(id);
        }
      });
    });
  });

  // --- public REST -----------------------------------------------------------

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.get('/api/signing-key', (req, res) => res.json({ publicKey: publicKeyB64(signingKey) }));

  app.get('/api/providers', (req, res) => res.json(store.all().map((r) => publicProvider(r.id))));
  app.get('/api/providers/:id', (req, res) => {
    if (!store.get(req.params.id)) return res.status(404).json({ error: 'provider not found' });
    res.json(publicProvider(req.params.id));
  });

  // A new machine gets an id + secret. It starts as an unproven community
  // host; trust is earned through completed work.
  app.post('/api/providers/enroll', rateLimit(enrollLimit), (req, res) => {
    const id = `prov_${crypto.randomUUID().replace(/-/g, '')}`;
    const token = newToken();
    store.put({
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
    const providerId = str(req.body?.providerId, 64);
    const rec = store.get(providerId);
    const l = live.get(providerId);
    if (!rec || !l) return res.status(409).json({ error: 'provider is offline' });
    if (rec.quarantined) return res.status(409).json({ error: 'provider is not accepting work' });
    if (!l.sandbox?.ok) return res.status(409).json({ error: 'provider sandbox is not healthy' });
    if (l.busyJobId) return res.status(409).json({ error: 'provider is busy' });
    if (spec.limits.gpu && !l.sandbox.gpu) return res.status(409).json({ error: 'provider has no GPU available' });
    if (!fitsPolicy(spec.limits, spec.network, l.policy)) return res.status(409).json({ error: 'job exceeds what this provider shares' });

    const hours = spec.limits.timeoutSecs / 3600;
    const payoutAmount = Math.round(hours * (spec.limits.gpu ? RATE.gpuPerHour : RATE.cpuPerHour) * 1e6) / 1e6;
    const manifest = createManifest(spec, { providerId, payoutAmount });
    const offer = signManifest(manifest, signingKey);

    // Keep only what the renter needs to see later; inputs and env (which
    // may hold secrets) are not retained after the offer is sent.
    const job = {
      id: manifest.jobId, renterId: req.renterId, providerId, image: spec.image, limits: spec.limits,
      network: spec.network, payoutAmount, status: 'offered', createdAt: Date.now(),
      offerExpiresAt: manifest.expiresAt * 1000, payoutStatus: 'none',
    };
    jobs.set(job.id, job);
    l.busyJobId = job.id;
    send(l.ws, 'job_offer', { jobId: job.id, offer });
    broadcastProvider(providerId);
    res.status(201).json(renterView(job));
  });

  renter.get('/jobs', (req, res) => {
    res.json([...jobs.values()].filter((j) => j.renterId === req.renterId).map(renterView));
  });

  renter.get('/jobs/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.renterId !== req.renterId) return res.status(404).json({ error: 'job not found' });
    res.json(renterView(job));
  });

  renter.post('/jobs/:id/cancel', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job || job.renterId !== req.renterId) return res.status(404).json({ error: 'job not found' });
    send(live.get(job.providerId)?.ws, 'job_cancel', { jobId: job.id });
    finishJob(job, 'cancelled');
    res.json(renterView(job));
  });

  app.use('/api/renter', renter);

  // --- admin REST ------------------------------------------------------------

  const admin = express.Router();
  admin.use(requireInternalKey(adminApiKey));
  admin.get('/providers', (req, res) => res.json(store.all().map(({ tokenHash, ...r }) => r)));
  admin.post('/providers/:id/clear-quarantine', (req, res) => {
    const rec = store.update(req.params.id, (r) => { r.quarantined = false; r.quarantineReason = null; });
    if (!rec) return res.status(404).json({ error: 'provider not found' });
    for (const job of jobs.values()) if (job.providerId === rec.id && job.payoutStatus === 'held') job.payoutStatus = 'pending';
    broadcastProvider(rec.id);
    res.json({ ok: true });
  });
  admin.post('/providers/:id/tier', (req, res) => {
    const tier = req.body?.tier;
    if (!['community', 'verified'].includes(tier)) return res.status(400).json({ error: 'tier must be community or verified' });
    const rec = store.update(req.params.id, (r) => { r.tier = tier; });
    if (!rec) return res.status(404).json({ error: 'provider not found' });
    res.json({ ok: true });
  });
  admin.post('/providers/:id/revoke', (req, res) => {
    const rec = store.update(req.params.id, (r) => { r.tokenHash = hashToken(newToken()); r.quarantined = true; r.quarantineReason = 'revoked'; });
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
    for (const job of jobs.values()) {
      if (job.status === 'offered' && now > job.offerExpiresAt) {
        finishJob(job, 'expired', { error: 'provider did not start the job in time' });
      } else if (job.status === 'running' && now > job.startedAt + (job.limits.timeoutSecs + RUN_GRACE_SECS) * 1000) {
        finishJob(job, 'failed', { error: 'provider never reported a result' });
        store.update(job.providerId, (r) => adjustTrust(r, TRUST.providerFault));
      }
      // Forget finished jobs after a day (results are the renter's to keep).
      if (job.completedAt && now - job.completedAt > 86_400_000) jobs.delete(job.id);
    }
    for (const [id, l] of live) {
      if (now - l.lastSeen > HEARTBEAT_STALE_MS) {
        l.ws.terminate();
        live.delete(id);
        broadcastProvider(id);
      }
    }
  }, 5_000);
  sweeper.unref();

  server.on('close', () => {
    clearInterval(sweeper);
    store.saveNow();
  });

  return { app, server, jobs, live, store };
}
