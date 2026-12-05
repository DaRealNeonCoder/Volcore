import express from 'express';
import { hashToken, rateLimit, requireInternalKey } from './auth.js';
import { RequestError, swarmCommands } from './swarm-service.js';

const command = swarmCommands('rowid');

export function swarmRouter(store, internalKey, now = Date.now) {
  const router = express.Router();

  function handle(action) {
    return (req, res, next) => {
      try {
        const data = store.transaction(() => {
          const steps = command(action, req, now());
          let step = steps.next();
          while (!step.done) {
            const { kind, query, params } = step.value;
            step = steps.next(store.db.prepare(query)[kind](...params));
          }
          return step.value;
        });
        res.json(data);
      } catch (error) {
        if (error instanceof RequestError) res.status(error.status).json({ error: error.message });
        else next(error);
      }
    };
  }

  router.get('/status', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, handle('status'));

  router.use('/owner', requireInternalKey(internalKey));
  router.get(['/owner', '/owner/:taskId'], handle('owner'));
  for (const action of ['create', 'local', 'stop', 'review']) {
    router.post('/owner/' + action, handle('owner/' + action));
  }

  router.use('/work', rateLimit({ windowMs: 60_000, max: 240 }), (req, res, next) => {
    const match = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') ?? '');
    if (!match) return res.status(401).json({ error: 'Use a fresh random 32-byte hex bearer token for each assignment.' });
    req.swarmTokenHash = hashToken(match[1]);
    next();
  });
  router.get('/work/context/:id', handle('work/context/:id'));
  for (const action of ['claim', 'release', 'heartbeat', 'submit']) {
    router.post('/work/' + action, handle('work/' + action));
  }
  return router;
}
