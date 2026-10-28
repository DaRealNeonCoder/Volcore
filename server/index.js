import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';
import { v4 as uuidv4 } from 'uuid';

const app = express();
app.use(cors());
app.use(express.json());

const server = createServer(app);

// In-memory storage (replace with database in production)
const providers = new Map(); // providerId -> { id, hardware, status, ws, lastSeen }
const jobs = new Map(); // jobId -> { id, providerId, script, status, result, createdAt }
const clientConnections = new Map(); // clientId -> ws

// WebSocket server for real-time communication
const wss = new WebSocketServer({ server });

function broadcastToClients(event, data) {
  const message = JSON.stringify({ event, data });
  clientConnections.forEach(ws => {
    if (ws.readyState === 1) ws.send(message);
  });
}

function sendToProvider(providerId, event, data) {
  const provider = providers.get(providerId);
  if (provider && provider.ws && provider.ws.readyState === 1) {
    provider.ws.send(JSON.stringify({ event, data }));
  }
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const type = url.searchParams.get('type'); // 'provider' or 'client'
  const id = url.searchParams.get('id');

  if (type === 'provider') {
    // Provider (desktop app) connecting
    if (!providers.has(id)) {
      providers.set(id, { id, hardware: null, status: 'offline', ws, lastSeen: Date.now() });
    } else {
      const provider = providers.get(id);
      provider.ws = ws;
      provider.status = 'online';
      provider.lastSeen = Date.now();
    }
    console.log(`Provider ${id} connected`);
  } else if (type === 'client') {
    // Client (website) connecting
    const clientId = id || uuidv4();
    clientConnections.set(clientId, ws);
    console.log(`Client ${clientId} connected`);

    // Send current providers list
    const providersList = Array.from(providers.values()).map(p => ({
      id: p.id,
      hardware: p.hardware,
      status: p.status,
      lastSeen: p.lastSeen
    }));
    ws.send(JSON.stringify({ event: 'providers_list', data: providersList }));
  }

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      handleMessage(ws, message, type, id);
    } catch (e) {
      console.error('Invalid message:', e);
    }
  });

  ws.on('close', () => {
    if (type === 'provider' && id) {
      const provider = providers.get(id);
      if (provider) {
        provider.status = 'offline';
        provider.ws = null;
        broadcastToClients('provider_status', { id, status: 'offline' });
      }
    } else if (type === 'client' && id) {
      clientConnections.delete(id);
    }
  });
});

function handleMessage(ws, message, type, id) {
  switch (message.event) {
    case 'provider_register':
      if (type === 'provider') {
        const { hardware, resources } = message.data;
        providers.set(id, { ...providers.get(id), hardware, resources, status: 'online', lastSeen: Date.now() });
        broadcastToClients('provider_registered', { id, hardware, resources, status: 'online' });
        console.log(`Provider ${id} registered:`, hardware);
      }
      break;

    case 'provider_heartbeat':
      if (type === 'provider') {
        const provider = providers.get(id);
        if (provider) {
          provider.lastSeen = Date.now();
          provider.status = 'online';
        }
      }
      break;

    case 'job_submit':
      if (type === 'client') {
        const { providerId, script, gpuEnabled, payoutAmount } = message.data;
        const provider = providers.get(providerId);
        if (!provider) {
          ws.send(JSON.stringify({ event: 'job_error', data: { error: 'Provider not found' } }));
          return;
        }
        if (provider.status !== 'online') {
          ws.send(JSON.stringify({ event: 'job_error', data: { error: 'Provider offline' } }));
          return;
        }

        const jobId = uuidv4();
        const job = {
          id: jobId,
          providerId,
          script,
          gpuEnabled,
          payoutAmount,
          status: 'pending',
          result: null,
          createdAt: Date.now()
        };
        jobs.set(jobId, job);

        // Send job to provider
        sendToProvider(providerId, 'job_received', { jobId, script, gpuEnabled, payoutAmount });

        // Notify client
        ws.send(JSON.stringify({ event: 'job_created', data: { jobId, status: 'pending' } }));
        broadcastToClients('job_update', { jobId, status: 'pending' });
      }
      break;

    case 'job_start':
      if (type === 'provider') {
        const { jobId } = message.data;
        const job = jobs.get(jobId);
        if (job && job.providerId === id) {
          job.status = 'running';
          job.startedAt = Date.now();
          broadcastToClients('job_update', { jobId, status: 'running' });
        }
      }
      break;

    case 'job_result':
      if (type === 'provider') {
        const { jobId, stdout, stderr, exitCode } = message.data;
        const job = jobs.get(jobId);
        if (job && job.providerId === id) {
          job.status = exitCode === 0 ? 'completed' : 'failed';
          job.result = { stdout, stderr, exitCode };
          job.completedAt = Date.now();

          // Calculate billed amount based on execution time
          const durationHours = (job.completedAt - job.startedAt) / 1000 / 3600;
          job.billedAmount = job.gpuEnabled ? durationHours * 0.50 : durationHours * 0.10;

          broadcastToClients('job_update', { jobId, status: job.status, result: job.result, billedAmount: job.billedAmount });
        }
      }
      break;

    case 'get_providers':
      if (type === 'client') {
        const providersList = Array.from(providers.values()).map(p => ({
          id: p.id,
          hardware: p.hardware,
          resources: p.resources,
          status: p.status,
          lastSeen: p.lastSeen
        }));
        ws.send(JSON.stringify({ event: 'providers_list', data: providersList }));
      }
      break;

    case 'get_jobs':
      if (type === 'client') {
        const providerId = message.data?.providerId;
        const jobsList = Array.from(jobs.values())
          .filter(j => !providerId || j.providerId === providerId)
          .map(j => ({
            id: j.id,
            providerId: j.providerId,
            status: j.status,
            script: j.script,
            gpuEnabled: j.gpuEnabled,
            payoutAmount: j.payoutAmount,
            billedAmount: j.billedAmount,
            createdAt: j.createdAt,
            startedAt: j.startedAt,
            completedAt: j.completedAt,
            result: j.result
          }));
        ws.send(JSON.stringify({ event: 'jobs_list', data: jobsList }));
      }
      break;
  }
}

// REST API endpoints for website
app.get('/api/providers', (req, res) => {
  const providersList = Array.from(providers.values()).map(p => ({
    id: p.id,
    hardware: p.hardware,
    resources: p.resources,
    status: p.status,
    lastSeen: p.lastSeen
  }));
  res.json(providersList);
});

app.get('/api/providers/:id', (req, res) => {
  const provider = providers.get(req.params.id);
  if (!provider) return res.status(404).json({ error: 'Provider not found' });
  res.json({
    id: provider.id,
    hardware: provider.hardware,
    resources: provider.resources,
    status: provider.status,
    lastSeen: provider.lastSeen
  });
});

app.post('/api/jobs', (req, res) => {
  const { providerId, script, gpuEnabled, payoutAmount } = req.body;
  const provider = providers.get(providerId);
  if (!provider) return res.status(404).json({ error: 'Provider not found' });
  if (provider.status !== 'online') return res.status(400).json({ error: 'Provider offline' });

  const jobId = uuidv4();
  const job = {
    id: jobId,
    providerId,
    script,
    gpuEnabled,
    payoutAmount,
    status: 'pending',
    result: null,
    createdAt: Date.now()
  };
  jobs.set(jobId, job);

  // Send job to provider via WebSocket
  sendToProvider(providerId, 'job_received', { jobId, script, gpuEnabled, payoutAmount });

  broadcastToClients('job_update', { jobId, status: 'pending' });
  res.json({ jobId, status: 'pending' });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({
    id: job.id,
    providerId: job.providerId,
    status: job.status,
    script: job.script,
    gpuEnabled: job.gpuEnabled,
    payoutAmount: job.payoutAmount,
    billedAmount: job.billedAmount,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    result: job.result
  });
});

app.get('/api/jobs', (req, res) => {
  const providerId = req.query.providerId;
  const jobsList = Array.from(jobs.values())
    .filter(j => !providerId || j.providerId === providerId)
    .map(j => ({
      id: j.id,
      providerId: j.providerId,
      status: j.status,
      script: j.script,
      gpuEnabled: j.gpuEnabled,
      payoutAmount: j.payoutAmount,
      billedAmount: job.billedAmount,
      createdAt: j.createdAt,
      startedAt: j.startedAt,
      completedAt: j.completedAt,
      result: j.result
    }));
  res.json(jobsList);
});

// Cleanup stale providers every 30 seconds
setInterval(() => {
  const now = Date.now();
  for (const [id, provider] of providers.entries()) {
    if (provider.ws && provider.ws.readyState !== 1) {
      provider.status = 'offline';
      provider.ws = null;
      broadcastToClients('provider_status', { id, status: 'offline' });
    }
    // Mark as offline if no heartbeat for 60 seconds
    if (now - provider.lastSeen > 60000 && provider.status === 'online') {
      provider.status = 'offline';
      broadcastToClients('provider_status', { id, status: 'offline' });
    }
  }
}, 30000);

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Volcore Server running on port ${PORT}`);
  console.log(`WebSocket server ready for connections`);
  console.log(`REST API available at http://localhost:${PORT}/api`);
});