import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { openStore } from '../lib/store.js';
import { swarmRouter } from '../lib/swarm.js';

const key = 'internal-test-key';
const token = () => randomBytes(32).toString('hex');
const spec = { title: 'Check the sum', brief: 'Establish a reproducible sum.', stages: [['Compute the sum'], ['Check the evidence']] };
const result = { report: 'The sum is 4.', evidence: 'Add 2 to 2.' };

async function start(file = ':memory:', clock = Date.now) {
  const store = openStore(file);
  const app = express();
  app.use('/api/swarm', express.json(), swarmRouter(store, key, clock));
  const server = await new Promise(resolve => {
    const http = app.listen(0, '127.0.0.1', () => resolve(http));
  });
  async function request(path, credential, body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/swarm/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(credential ? { authorization: `Bearer ${credential}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  }
  return {
    request,
    close: async () => { await new Promise(resolve => server.close(resolve)); store.close(); },
  };
}

test('local AI claims only eligible text work in the current stage', async t => {
  const service = await start();
  t.after(service.close);
  const call = service.request;
  const { id } = await call('owner/create', key, {
    ...spec, stages: [['Check the repository', '[local] Compute the sum'], ['[local] Compare the findings']],
  });
  const localToken = token();
  const { assignment } = await call('work/claim', localToken, { taskId: id, worker: 'llama.cpp' });
  assert.equal(assignment.brief, 'Compute the sum');
  const [, localItem, lockedItem] = (await call('status')).task.items;
  assert.equal(localItem.state, 'working');
  assert.equal(localItem.agent.worker, 'llama.cpp');
  assert.equal(lockedItem.agent, null);
  const pending = await call('work/claim', token(), { taskId: id, worker: 'llama.cpp' });
  assert.equal(pending.assignment, null);
  const owner = await call('owner', key);
  assert.deepEqual(owner.items.map(item => item.localOk), [false, true, true]);
  assert.deepEqual(owner.items.map(item => item.brief), ['Check the repository', 'Compute the sum', 'Compare the findings']);
  assert.equal((await call('owner/local', token(), { itemId: owner.items[0].id, allowed: true })).status, 401);
  assert.equal((await call('owner/local', key, { itemId: owner.items[1].id, allowed: false })).status, 409);
  assert.equal((await call('owner/local', key, { itemId: owner.items[0].id, allowed: true })).updated, true);
  const legacy = await call('work/claim', token(), { taskId: id });
  assert.equal(legacy.assignment.brief, 'Check the repository');
});

test('assignment markers are validated before a task is published', async t => {
  const service = await start();
  t.after(service.close);
  const call = service.request;
  assert.equal((await call('owner/create', key, { ...spec, stages: [['[local]   ']] })).status, 400);
  assert.equal((await call('owner/create', key, { ...spec, stages: [[42]] })).status, 400);
  assert.equal((await call('status')).task, null);
  const { id } = await call('owner/create', key, { ...spec, stages: [['[local]Keep this text as written']] });
  const [item] = (await call('owner', key)).items;
  assert.equal(item.brief, '[local]Keep this text as written');
  assert.equal(item.localOk, false);
  assert.ok(id);
});

test('only the owner publishes and reviews, racing claims cannot duplicate work, and acceptance unlocks synthesis', async t => {
  const service = await start();
  t.after(service.close);
  const call = service.request;
  assert.equal((await call('status')).task, null);
  assert.equal((await call('owner/create', token(), spec)).status, 401);
  assert.equal((await call('owner/create', key, { ...spec, repo: 'https://github.com/example/project' })).status, 400);
  const { id } = await call('owner/create', key, spec);
  assert.ok(id);
  assert.equal((await call('owner/create', key, spec)).status, 409);

  const volunteers = [token(), token()];
  assert.equal((await call('work/claim', token(), { taskId: id, agentName: 'private@example.com' })).status, 400);
  const claims = await Promise.all(volunteers.map((secret, index) =>
    call('work/claim', secret, { taskId: id, agentName: `Test Agent ${index + 1}` })));
  const winner = claims.findIndex(c => c.assignment);
  assert.equal(claims.filter(c => c.assignment).length, 1);
  const worker = volunteers[winner];
  const other = volunteers[1 - winner];
  const { attemptId } = claims[winner].assignment;
  const [claimed] = (await call('status')).task.items;
  assert.equal(claimed.state, 'working');
  assert.equal(claimed.agent.name, `Test Agent ${winner + 1}`);
  assert.equal((await call('work/claim', worker, { taskId: id, agentName: 'Renamed' })).assignment.attemptId, attemptId);
  assert.equal((await call('work/submit', other, result)).status, 410);
  assert.equal((await call('work/submit', worker, result)).receipt, attemptId);
  assert.equal((await call('work/submit', worker, result)).receipt, attemptId);
  assert.equal((await call('work/submit', worker, { ...result, report: 'altered' })).status, 409);
  let { task } = await call('status');
  assert.deepEqual(task.counts, { queued: 1, working: 0, review: 1, accepted: 0 });
  assert.deepEqual(task.items[0], { ...claimed, state: 'review' });
  assert.deepEqual(Object.keys(claimed.agent).sort(), ['id', 'name', 'worker']);
  assert.ok(!JSON.stringify(task).includes(attemptId));
  assert.ok(!JSON.stringify(task).includes(result.evidence));
  assert.equal((await call('work/claim', other, { taskId: id })).assignment, null);
  assert.equal((await call('owner/review', worker, { attemptId, decision: 'accept' })).status, 401);
  assert.equal((await call('owner/review', key, { attemptId, decision: 'return' })).status, 400);
  assert.ok((await call('owner/review', key, { attemptId, decision: 'return', note: 'Show your arithmetic.' })).reviewed);
  assert.deepEqual((await call('status')).task.items[0], { ...claimed, state: 'queued', agent: null });

  const retry = await call('work/claim', other, { taskId: id });
  assert.equal(retry.assignment.feedback, 'Show your arithmetic.');
  assert.ok((await call('work/submit', other, result)).receipt);
  assert.ok((await call('owner/review', key, { attemptId: retry.assignment.attemptId, decision: 'accept' })).reviewed);
  assert.equal((await call('owner/review', key, { attemptId: retry.assignment.attemptId, decision: 'accept' })).status, 409);

  const reviewer = token();
  const next = (await call('work/claim', reviewer, { taskId: id })).assignment;
  assert.equal(next.stage, 2);
  assert.equal(next.prior.length, 1);
  assert.equal((await call('work/context/' + next.prior[0].id, reviewer)).evidence, result.evidence);
  assert.equal((await call('work/context/' + next.prior[0].id, other)).status, 410);
  const submission = await call('work/submit', reviewer, result);
  assert.ok((await call('owner/review', key, { attemptId: submission.receipt, decision: 'accept' })).reviewed);
  task = (await call('status')).task;
  assert.equal(task.counts.accepted, task.total);
  assert.equal(task.state, 'completed');
  assert.equal(task.items[0].state, 'accepted');
  assert.notEqual(task.items[0].agent.id, claimed.agent.id);
  assert.equal(task.items[0].agent.name, null);
  assert.equal((await call('work/claim', token(), { taskId: id })).status, 409);
  assert.equal((await call('work/submit', reviewer, result)).state, 'accepted');
});

test('restart preserves claims, abandoned work expires, heartbeats are capped and stopping invalidates leases', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'volcore-swarm-'));
  const file = join(dir, 'volcore.db');
  let time = Date.now();
  let service = await start(file, () => time);
  t.after(async () => { await service.close(); rmSync(dir, { recursive: true, force: true }); });
  const call = (...args) => service.request(...args);
  const { id } = await call('owner/create', key, spec);
  const first = token();
  const { assignment } = await call('work/claim', first, { taskId: id });
  await service.close();
  service = await start(file, () => time);
  assert.equal((await call('work/claim', first, { taskId: id })).assignment.attemptId, assignment.attemptId);
  const startTime = time;
  for (let i = 0; i < 5; i++) {
    time += 11 * 60000;
    assert.equal((await call('work/heartbeat', first, {})).expiresAt, Math.min(time + 15 * 60000, startTime + 60 * 60000));
  }
  time = startTime + 60 * 60000;
  assert.equal((await call('work/submit', first, result)).status, 410);
  const expired = (await call('status')).task;
  assert.equal(expired.counts.queued, 2);
  assert.equal(expired.items[0].agent, null);
  const second = token();
  assert.ok((await call('work/claim', second, { taskId: id })).assignment);
  assert.ok((await call('work/release', second, {})).released);
  assert.ok((await call('work/release', second, {})).released);
  const last = token();
  assert.ok((await call('work/claim', last, { taskId: id })).assignment);
  assert.equal((await call('owner/stop', key, { taskId: id })).state, 'stopped');
  assert.equal((await call('work/submit', last, result)).status, 410);
  assert.equal((await call('work/heartbeat', last, {})).status, 410);
  assert.equal((await call('status')).task.counts.working, 0);
  const replacement = await call('owner/create', key, spec);
  assert.ok(replacement.id);
  assert.equal((await call('owner', key)).previousTaskId, id);
  const archive = await call('owner/' + id, key);
  assert.equal(archive.task.state, 'stopped');
  assert.equal(archive.nextTaskId, replacement.id);
  assert.equal((await call('owner/' + id, token())).status, 401);
  assert.equal((await call('status')).task.id, replacement.id);
});
