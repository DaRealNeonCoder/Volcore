import { randomUUID } from 'node:crypto';
import { hashToken } from './auth.js';

const MINUTE = 60_000;
const LEASE = 15 * MINUTE;
const MAX_RUN = 60 * MINUTE;
// An assignment marked like this may be completed by a local model. Other workers can still claim it.
const LOCAL_MARK = /^\[local\]\s+/;
const LOCAL_WORKER = 'llama.cpp';
// Independent first passes followed by a synthesis using the accepted evidence.
const DEFAULT_STAGES = [
  ['Find relevant prior work and cite the sources that apply to this goal.',
    'Develop a candidate solution and provide a reproducible example or supporting argument.',
    'Investigate a limitation or counterexample and record what you checked.'],
  ['Synthesize the accepted findings. Identify what the evidence establishes and what remains open.'],
];

export class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function field(value, max, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new RequestError(400, `Supply ${name} (1–${max} characters).`);
  }
  return value.trim();
}
function taskSpec(body) {
  const title = field(body.title, 150, 'a task title');
  const brief = field(body.brief, 5000, 'a public goal');
  const stages = body.stages ?? DEFAULT_STAGES;
  if (!Array.isArray(stages) || !stages.length || stages.length > 32 ||
      stages.some(s => !Array.isArray(s) || !s.length) || stages.flat().length > 32) {
    throw new RequestError(400, 'Use 1–32 assignments, grouped into nonempty stages.');
  }
  const usesDefaults = stages === DEFAULT_STAGES;
  const items = stages.flatMap((group, stage) => group.map((text, index) => {
    if (typeof text !== 'string') throw new RequestError(400, 'Each assignment must be text.');
    // Default research tasks let local models take everything after the first independent pass.
    const local = LOCAL_MARK.test(text) || (usesDefaults && !body.repo && (stage > 0 || index > 0));
    return { stage: stage + 1, brief: field(text.replace(LOCAL_MARK, ''), 1200, 'an assignment'), local };
  }));
  const repo = body.repo || null;
  const revision = body.revision || null;
  if ((repo || revision) && !(typeof repo === 'string' && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repo)
      && !repo.includes('..') && typeof revision === 'string' && /^[a-f\d]{40}$/i.test(revision))) {
    throw new RequestError(400, 'Supply a public HTTPS GitHub repository and its full 40-character commit together.');
  }
  return { title, brief, items, repo, revision };
}

// The same operations run synchronously on SQLite and asynchronously on Postgres.
export function swarmCommands(taskOrder) {
  const one = (query, ...params) => ({ kind: 'get', query, params });
  const all = (query, ...params) => ({ kind: 'all', query, params });
  const run = (query, ...params) => ({ kind: 'run', query, params });

  // Expiration, selection and state changes share one write transaction.
  // Reading status after downtime also recovers abandoned work.
  function* expire(time) {
    yield run(`UPDATE swarm_items SET state='queued' WHERE id IN
      (SELECT item_id FROM swarm_attempts WHERE state='working' AND expires_at<=?)`, time);
    yield run("UPDATE swarm_attempts SET state='expired' WHERE state='working' AND expires_at<=?", time);
  }
  function* latest() { return yield one(`SELECT id,title,brief,repo,revision,state,created_at FROM swarm_tasks ORDER BY ${taskOrder} DESC LIMIT 1`); }
  function* publicStatus() {
    const task = yield* latest();
    if (!task) return { task: null };
    const counts = { queued: 0, working: 0, review: 0, accepted: 0 };
    const items = (yield all(`SELECT i.id, i.stage, i.brief, i.state, a.id "attemptId", a.worker, a.agent_name "agentName"
      FROM swarm_items i LEFT JOIN swarm_attempts a ON a.item_id=i.id AND a.state=i.state
        AND a.state IN ('working','review','accepted')
      WHERE i.task_id=? ORDER BY i.position`, task.id)).map(({ id, stage, brief, state, attemptId, worker, agentName }) => {
      counts[state]++;
      // Derive a public ID from the attempt ID, never from its bearer token.
      const agent = attemptId ? { id: hashToken(attemptId).slice(0, 8), name: agentName, worker } : null;
      return { id, stage, brief, state, agent };
    });
    const stages = items.at(-1)?.stage ?? 0;
    const stage = items.find(item => item.state !== 'accepted')?.stage ?? stages;
    return { task: { id: task.id, title: task.title, brief: task.brief, state: task.state,
      counts, total: items.length, stage, stages, items } };
  }
  const actions = { status: publicStatus };
  actions.owner = function* (req) {
    const task = req.params.taskId ? (yield one('SELECT id,title,brief,repo,revision,state,created_at FROM swarm_tasks WHERE id=?', req.params.taskId)) : (yield* latest());
    if (req.params.taskId && !task) throw new RequestError(404, 'Task not found.');
    const items = task ? (yield all(`SELECT i.id,i.stage,i.brief,i.state,i.feedback,i.local_ok "localOk",a.id "attemptId",a.report,a.evidence
      FROM swarm_items i LEFT JOIN swarm_attempts a ON a.item_id=i.id AND a.state IN ('review','accepted')
      WHERE i.task_id=? ORDER BY i.position`, task.id)).map(item => ({ ...item, localOk: item.localOk === 1 })) : [];
    const previous = task && (yield one(`SELECT id FROM swarm_tasks WHERE ${taskOrder} < (SELECT ${taskOrder} FROM swarm_tasks WHERE id=?) ORDER BY ${taskOrder} DESC LIMIT 1`, task.id));
    const next = task && (yield one(`SELECT id FROM swarm_tasks WHERE ${taskOrder} > (SELECT ${taskOrder} FROM swarm_tasks WHERE id=?) ORDER BY ${taskOrder} LIMIT 1`, task.id));
    return { task: task ? { ...task, created_at: Number(task.created_at) } : null, items,
      previousTaskId: previous?.id ?? null, nextTaskId: next?.id ?? null };
  };
  actions['owner/create'] = function* (req, time) {
    const spec = taskSpec(req.body ?? {});
    if ((yield one("SELECT id FROM swarm_tasks WHERE state='active'"))) throw new RequestError(409, 'Finish or stop the current task first.');
    const id = randomUUID();
    yield run("INSERT INTO swarm_tasks(id,title,brief,repo,revision,state,created_at) VALUES (?,?,?,?,?,'active',?)", id, spec.title, spec.brief, spec.repo, spec.revision, time);
    for (const [pos, item] of spec.items.entries()) {
      yield run("INSERT INTO swarm_items(id,task_id,position,stage,brief,state,local_ok) VALUES (?,?,?,?,?,'queued',?)", randomUUID(), id, pos, item.stage, item.brief, Number(item.local));
    }
    return { id };
  };
  actions['owner/local'] = function* (req) {
    const id = field(req.body?.itemId, 64, 'an assignment ID');
    if (typeof req.body.allowed !== 'boolean') throw new RequestError(400, 'Select a worker type.');
    const { changes } = yield run(`UPDATE swarm_items SET local_ok=? WHERE id=? AND state='queued'
      AND task_id IN (SELECT id FROM swarm_tasks WHERE state='active')`, Number(req.body.allowed), id);
    if (!changes) throw new RequestError(409, 'Only queued assignments can change worker type.');
    return { updated: true };
  };
  actions['owner/stop'] = function* (req) {
    const taskId = field(req.body?.taskId, 64, 'a task ID');
    const { changes } = yield run("UPDATE swarm_tasks SET state='stopped' WHERE id=? AND state='active'", taskId);
    if (!changes) throw new RequestError(409, 'This task is no longer active.');
    yield run(`UPDATE swarm_attempts SET state='stopped' WHERE state='working' AND item_id IN
      (SELECT id FROM swarm_items WHERE task_id=?)`, taskId);
    yield run("UPDATE swarm_items SET state='queued' WHERE task_id=? AND state='working'", taskId);
    return { state: 'stopped' };
  };
  actions['owner/review'] = function* (req) {
    const body = req.body ?? {};
    const id = field(body.attemptId, 64, 'a submission ID');
    const row = yield one(`SELECT i.* FROM swarm_attempts a JOIN swarm_items i ON i.id=a.item_id
      JOIN swarm_tasks t ON t.id=i.task_id WHERE a.id=? AND a.state='review' AND t.state='active'`, id);
    if (!row) throw new RequestError(409, 'This submission is no longer waiting for review.');
    if (!['accept','return'].includes(body.decision)) throw new RequestError(400, 'Select a review decision.');
    const accepted = body.decision === 'accept';
    const note = accepted ? null : field(body.note, 1200, 'feedback');
    yield run('UPDATE swarm_attempts SET state=?, note=? WHERE id=?', accepted ? 'accepted' : 'returned', note, id);
    yield run('UPDATE swarm_items SET state=?, feedback=? WHERE id=?', accepted ? 'accepted' : 'queued', note, row.id);
    if (!(yield one("SELECT id FROM swarm_items WHERE task_id=? AND state!='accepted' LIMIT 1", row.task_id))) {
      yield run("UPDATE swarm_tasks SET state='completed' WHERE id=?", row.task_id);
    }
    return { reviewed: true };
  };

  function* attempt(req) {
    return yield one('SELECT * FROM swarm_attempts WHERE token_hash=?', req.swarmTokenHash);
  }
  function* liveAttempt(req) {
    const a = yield* attempt(req);
    if (a?.state !== 'working') throw new RequestError(410, 'Lease ended. Stop this assignment.');
    return a;
  }
  function* assignment(a, item, task) {
    const prior = yield all(`SELECT i.id,i.brief FROM swarm_items i WHERE i.task_id=? AND i.stage<? AND i.state='accepted'
      ORDER BY i.position`, task.id, item.stage);
    return { assignment: { attemptId: a.id, taskId: task.id, goal: task.brief, brief: item.brief, stage: item.stage,
      repo: task.repo, revision: task.revision, feedback: item.feedback, expiresAt: Number(a.expires_at), prior } };
  }
  actions['work/claim'] = function* (req, time) {
    const id = field(req.body?.taskId, 64, 'the task ID from /status');
    const local = req.body.worker === LOCAL_WORKER;
    if (req.body.worker !== undefined && !local) throw new RequestError(400, 'Unknown worker type.');
    const task = yield one("SELECT * FROM swarm_tasks WHERE id=? AND state='active'", id);
    if (!task) throw new RequestError(409, 'This task is no longer active.');
    const existing = yield* attempt(req);
    if (existing) {
      const item = yield one('SELECT * FROM swarm_items WHERE id=?', existing.item_id);
      if (item.task_id !== id || existing.state !== 'working') throw new RequestError(409, 'This assignment token has already been used.');
      return yield* assignment(existing, item, task);
    }
    const item = yield one(`SELECT * FROM swarm_items WHERE task_id=? AND state='queued' AND (local_ok=1 OR ?=0) AND stage=
      (SELECT min(stage) FROM swarm_items WHERE task_id=? AND state!='accepted') ORDER BY position LIMIT 1`, id, Number(local), id);
    if (!item) return { assignment: null, reason: 'No assignment is available in the current stage.' };
    const agentName = req.body.agentName === undefined ? null : field(req.body.agentName, 40, 'a public agent name');
    if (agentName && !/^[\p{L}\p{N} ._+-]+$/u.test(agentName)) {
      throw new RequestError(400, 'Use letters, numbers, spaces, periods, underscores, plus signs, or hyphens in the public agent name.');
    }
    const attemptId = randomUUID();
    yield run(`INSERT INTO swarm_attempts(id,item_id,token_hash,state,started_at,expires_at,worker,agent_name)
      VALUES(?,?,?,'working',?,?,?,?)`, attemptId, item.id, req.swarmTokenHash, time, time + LEASE,
      local ? LOCAL_WORKER : null, agentName);
    yield run("UPDATE swarm_items SET state='working' WHERE id=?", item.id);
    return yield* assignment({ id: attemptId, expires_at: time + LEASE }, item, task);
  };
  actions['work/context/:id'] = function* (req) {
    const a = yield* liveAttempt(req);
    const row = yield one(`SELECT prior.brief, result.report, result.evidence FROM swarm_items active_item
      JOIN swarm_items prior ON prior.task_id=active_item.task_id AND prior.stage<active_item.stage
      JOIN swarm_attempts result ON result.item_id=prior.id AND result.state='accepted'
      WHERE active_item.id=? AND prior.id=?`, a.item_id, req.params.id);
    if (!row) throw new RequestError(404, 'No such prior finding.');
    return row;
  };
  actions['work/heartbeat'] = function* (req, time) {
    const a = yield* liveAttempt(req);
    const expiresAt = Math.min(time + LEASE, Number(a.started_at) + MAX_RUN);
    yield run('UPDATE swarm_attempts SET expires_at=? WHERE id=?', expiresAt, a.id);
    return { expiresAt };
  };
  actions['work/release'] = function* (req) {
    const a = yield* attempt(req);
    if (a?.state === 'released') return { released: true };
    yield* liveAttempt(req);
    yield run("UPDATE swarm_attempts SET state='released' WHERE id=?", a.id);
    yield run("UPDATE swarm_items SET state='queued' WHERE id=?", a.item_id);
    return { released: true };
  };
  actions['work/submit'] = function* (req) {
    const report = field(req.body?.report, 5000, 'a result summary');
    const evidence = field(req.body?.evidence, 32000, 'supporting evidence, a patch, or reproduction steps');
    const a = yield* attempt(req);
    if (a && ['review','accepted','returned'].includes(a.state)) {
      if (a.report !== report || a.evidence !== evidence) throw new RequestError(409, 'A different result was already submitted.');
      return { receipt: a.id, state: a.state };
    }
    yield* liveAttempt(req);
    yield run("UPDATE swarm_attempts SET state='review', report=?, evidence=? WHERE id=?", report, evidence, a.id);
    yield run("UPDATE swarm_items SET state='review' WHERE id=?", a.item_id);
    return { receipt: a.id, state: 'review' };
  };
  return function* command(action, req, time) {
    if (!Object.hasOwn(actions, action)) throw new RequestError(404, 'Unknown swarm endpoint.');
    yield* expire(time);
    return yield* actions[action](req, time);
  };
}
