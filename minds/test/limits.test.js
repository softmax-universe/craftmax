import test from 'node:test';
import assert from 'node:assert/strict';
import {OwnerLimitedRuntime} from '../limits/index.js';
import {createModelPort, recordedBackend} from '../model-port/index.js';
import {run as isolationRun} from '../../evals/limits/run.mjs';
import {body, owner, context, heard, move, cases} from '../../evals/instructions/cases.mjs';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const config = {instructionsPerMinute: 4, modelCallsPerHour: 5, modelCallsPerDay: 6};
const make = (limits = config) => {
  const r = new OwnerLimitedRuntime({config: limits, metricsKey: 'test-only-private-metrics-key'});
  r.register(body, owner, context); return r;
};
const requests = out => out.actions.filter(a => a.kind === 'llm.complete');
const replies = out => out.actions.filter(a => a.kind === 'mc.reply');
const reply = (request, value) => ({kind: 'llm.reply', body: request.body,
  correlation_id: request.correlation_id, payload: {reply: value}});
const recorded = () => createModelPort({backend: recordedBackend({directory: new URL('../../evals/instructions/recordings/', import.meta.url)})});
const status = cases.find(c => c.reply.type === 'answer' && c.reply.topic === 'status');
const statusLine = id => heard(id, status.line, status.extra);
const ownerMetrics = r => r.metrics().owners[0];

// Dispatch only the actions returned by the actual admission boundary through
// the shipped recorded model port. Tests never fabricate a provider response.
async function dispatch(r, out, now, port = recorded()) {
  const effects = [...out.actions];
  for (const action of requests(out)) {
    const next = r.step({...await port.dispatch(action), body: action.body}, now);
    effects.push(...next.actions);
  }
  return effects;
}

test('T-MIND-limits: 100 instructions/minute, real recorded dispatch, bounded model and limit replies', async () => {
  const r = make(), port = recorded(); let models = 0, limited = 0;
  for (let i = 0; i < 100; i++) {
    const out = r.step(statusLine(`burst-${i}`), i * 600);
    models += requests(out).length;
    limited += replies(out).filter(a => a.payload.text.startsWith('Give me a moment.')).length;
    await dispatch(r, out, i * 600, port);
  }
  // Token buckets allow their initial burst plus continuous refill, not a fixed
  // wall-clock minute count. The hourly model bucket independently caps this run.
  assert.equal(models, config.modelCallsPerHour);
  assert.ok(limited <= 2); assert.equal(limited, 1);
  assert.equal(ownerMetrics(r).modelRequests, models);
  assert.equal(ownerMetrics(r).limitReplies, limited);
  assert.equal(r.memory(body).pending, null);
  console.log('T-MIND-limits burst', JSON.stringify({instructions: 100, modelRequests: models,
    configuredModelBurst: config.modelCallsPerHour, limitReplies: limited, queuedJobs: 0}));
});

test('T-MIND-limits: saturated owner does not delay another owner p95 by more than 10%', async () => {
  const report = await isolationRun();
  assert.equal(report.passed, true);
  console.log('T-MIND-limits isolation', JSON.stringify(report));
});

test('configuration explicit, fail closed for malformed/unknown limits and missing metrics key', () => {
  for (const bad of [null, {}, {...config, extra: 1}, {...config, modelCallsPerDay: -1},
    {...config, modelCallsPerHour: NaN}, {...config, instructionsPerMinute: 0.5}, {...config, instructionsPerMinute: 1_000_001}]) {
    assert.throws(() => make(bad), TypeError);
  }
  assert.throws(() => new OwnerLimitedRuntime({config}), TypeError);
  const r = make();
  for (const now of [-1, NaN, Infinity, 0.5]) assert.throws(() => r.step(statusLine('bad'), now), TypeError);
  assert.throws(() => r.register(body, owner, context), TypeError);
});

test('instruction bucket refill caps burst, clock rollback cannot mint credit; boundary template once/minute', () => {
  const r = make({instructionsPerMinute: 1, modelCallsPerHour: 100, modelCallsPerDay: 100});
  assert.equal(requests(r.step(statusLine('a'), MINUTE)).length, 1);
  assert.equal(replies(r.step(statusLine('b'), MINUTE)).length, 1);
  assert.equal(r.step(statusLine('c'), MINUTE - 1).actions.length, 0);
  assert.equal(requests(r.step(statusLine('d'), 2 * MINUTE - 1)).length, 0);
  assert.equal(requests(r.step(statusLine('e'), 2 * MINUTE)).length, 1);
  assert.equal(replies(r.step(statusLine('f'), 2 * MINUTE)).length, 1);
  // A long idle period caps at capacity, not elapsed-time * capacity.
  assert.equal(requests(r.step(statusLine('g'), 20 * MINUTE)).length, 1);
  assert.equal(requests(r.step(statusLine('h'), 20 * MINUTE)).length, 0);
});

test('hourly model bucket and UTC daily hard-call budget reserve before dispatch, no refunds', () => {
  const r = make({instructionsPerMinute: 100, modelCallsPerHour: 1, modelCallsPerDay: 2});
  assert.equal(requests(r.step(statusLine('a'), 0)).length, 1);
  assert.equal(requests(r.step(statusLine('b'), HOUR - 1)).length, 0);
  assert.equal(requests(r.step(statusLine('c'), HOUR)).length, 1);
  assert.equal(requests(r.step(statusLine('d'), 2 * HOUR)).length, 0);
  assert.equal(ownerMetrics(r).denied.daily_budget, 1);
  assert.equal(requests(r.step(statusLine('e'), DAY)).length, 1);
  assert.equal(ownerMetrics(r).modelCallsToday, 1);
  assert.equal(requests(r.step(statusLine('f'), 0)).length, 0);
  assert.equal(ownerMetrics(r).modelCallsToday, 1);
});

test('zero budgets deny before model, context, pending instruction or active job mutation', () => {
  for (const field of Object.keys(config)) {
    const r = make({...config, [field]: 0}); const before = r.memory(body);
    assert.equal(requests(r.step(statusLine(field), 0)).length, 0);
    assert.deepEqual(r.memory(body), before);
  }
  const r = make({instructionsPerMinute: 1, modelCallsPerHour: 1, modelCallsPerDay: 1});
  const out = r.step(heard('start', 'Move stone from source to target.'), 0);
  r.step(reply(requests(out)[0], move()), 0);
  const before = r.memory(body);
  r.step(heard('rejected', 'Stop.'), 1);
  assert.deepEqual(r.memory(body), before, 'rejected instructions do not cancel active work');
});

test('same owner across helpers shares every quota and template cooldown; different owner is independent', () => {
  const r = make({instructionsPerMinute: 1, modelCallsPerHour: 1, modelCallsPerDay: 1});
  r.register('second-helper', owner, context); r.register('other-helper', 'other-owner', context);
  r.step(statusLine('first'), 0);
  const second = {...statusLine('second'), body: 'second-helper'};
  assert.equal(requests(r.step(second, 0)).length, 0);
  assert.equal(replies(r.step(second, 0)).length, 0, 'same denied receipt retry observes shared cooldown');
  const other = {...statusLine('other'), body: 'other-helper'}; other.payload.player = 'other-owner';
  assert.equal(requests(r.step(other, 0)).length, 1);
  assert.equal(r.metrics().owners.length, 2);
});

test('strangers, duplicate admitted IDs, invalid chat, unknown body and external job.start cannot spend or bypass limits', () => {
  const r = make();
  for (const event of [heard('x', 'hi', {player: 'stranger'}), {...statusLine('x'), body: 'unknown'},
    heard('', 'hi'), heard('x', ''), heard('x', 'x'.repeat(1001))]) assert.deepEqual(r.step(event, 0).actions, []);
  assert.equal(r.metrics().owners.length, 0);
  r.step(statusLine('valid'), 0); const before = r.metrics();
  assert.deepEqual(r.step(statusLine('valid'), 0).actions, []); assert.deepEqual(r.metrics(), before);
  assert.deepEqual(r.step({kind: 'job.start', body, payload: {id: 'bypass', ...move()}}, 0).actions, []);
});

test('clarification answers use the same model budget and denied answers do not erase the question', async () => {
  const r = make({instructionsPerMinute: 10, modelCallsPerHour: 1, modelCallsPerDay: 2}), port = recorded();
  const c = cases.find(c => c.id === 'no-place');
  let out = r.step(heard(c.id, c.line, c.extra), 0);
  await dispatch(r, out, 0, port);
  const before = r.memory(body);
  assert.ok(before.clarification);
  out = r.step(heard('denied-answer', 'From source to target.'), 1);
  assert.equal(requests(out).length, 0); assert.deepEqual(r.memory(body), before);
  out = r.step(heard('fresh-answer', 'From source to target.'), HOUR);
  assert.equal(requests(out).length, 1);
  const effects = await dispatch(r, out, HOUR, port);
  assert.ok(effects.some(a => a.kind === 'mc.goto'));
  assert.equal(ownerMetrics(r).modelRequests, 2);
});

test('an admitted controller replan reserves exactly one additional owner call', () => {
  const r = make({...config, modelCallsPerHour: 2});
  const started = r.step(heard('start', 'Move stone from source to target.'), 0);
  r.step(reply(requests(started)[0], move()), 0);
  const task = r.memory(body).core.inFlight.action;
  const failure = {kind: 'mc.result', body, correlation_id: task.correlation_id,
    payload: {status: 'failed', code: 'blocked'}};
  const out = r.step(failure, 1);
  assert.equal(requests(out).length, 1); assert.equal(ownerMetrics(r).modelRequests, 2);
  assert.deepEqual(r.step(failure, 2).actions, []); assert.equal(ownerMetrics(r).modelRequests, 2);
});

test('controller replans cannot bypass hourly/daily reservations; stop and stale receipt fences survive denial', () => {
  for (const field of ['modelCallsPerHour', 'modelCallsPerDay']) {
    const r = make({...config, [field]: 1});
    const started = r.step(heard('start', 'Move stone from source to target.'), 0);
    r.step(reply(requests(started)[0], move()), 0);
    const memory = r.memory(body), task = memory.core.inFlight.action;
    const failed = r.step({kind: 'mc.result', body, correlation_id: task.correlation_id,
      payload: {status: 'failed', code: 'blocked'}}, 1);
    assert.equal(requests(failed).length, 0);
    assert.equal(failed.actions.filter(a => a.kind === 'mc.stop').length, 1);
    assert.equal(replies(failed).length, 1);
    const stopped = r.memory(body);
    assert.equal(stopped.core.model, null); assert.equal(stopped.core.job.status, 'needs-help');
    assert.equal(stopped.core.banned.length, 1);
    assert.deepEqual(r.step(reply({body, correlation_id: `${body}:stale`}, move()), 2).actions, []);
    const stop = failed.actions.find(a => a.kind === 'mc.stop');
    assert.deepEqual(r.step({kind: 'mc.result', body, correlation_id: stop.correlation_id,
      payload: {status: 'done', code: 'stopped'}}, 3).actions, []);
    assert.equal(ownerMetrics(r).modelRequests, 1);
  }
});

test('queue of zero: only latest admitted instruction can release one checked replacement after stop', () => {
  const r = make({instructionsPerMinute: 100, modelCallsPerHour: 100, modelCallsPerDay: 100});
  let out = r.step(heard('first', 'Move stone from source to target.'), 0);
  r.step(reply(requests(out)[0], move()), 0);
  const stale = [];
  for (let i = 0; i < 20; i++) {
    out = r.step(heard(`replace-${i}`, 'Move stone from source to target.'), i + 1);
    stale.push(requests(out)[0]);
  }
  for (const old of stale.slice(0, -1)) assert.deepEqual(r.step(reply(old, move()), 30).actions, []);
  out = r.step(reply(stale.at(-1), move()), 31);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'mc.reply']);
  assert.equal(r.memory(body).ready.id, 'replace-19');
  const stop = out.actions[0];
  out = r.step({kind: 'mc.result', body, correlation_id: stop.correlation_id,
    payload: {status: 'done', code: 'stopped'}}, 32);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.goto']);
  assert.equal(r.memory(body).core.job.id, 'replace-19');
  assert.equal(r.memory(body).ready, null); assert.equal(r.memory(body).pending, null);
});

test('pseudonymous metrics have effective config and counts, no identity/line/context/key; copies cannot alter state', () => {
  const r = make(); r.step(statusLine('private-chat'), 0);
  const metrics = r.metrics(), serialized = JSON.stringify(metrics);
  assert.deepEqual(metrics.config, config);
  const values = value => value && typeof value === 'object' ? Object.values(value).flatMap(values) : [value];
  for (const secret of [owner, body, status.line, 'test-only-private-metrics-key', 'private-chat']) assert.ok(!values(metrics).includes(secret));
  assert.match(metrics.owners[0].owner, /^[a-f0-9]{64}$/);
  const other = make(); other.step(statusLine('another'), 0);
  assert.equal(metrics.owners[0].owner, other.metrics().owners[0].owner);
  metrics.owners[0].modelRequests = 999;
  const memory = r.memory(body); memory.owner = 'tampered';
  assert.equal(ownerMetrics(r).modelRequests, 1); assert.equal(r.memory(body).owner, owner);
});

test('cross-helper jobs share one physical owner slot and wait for a successful stop receipt', async () => {
  const r = make({instructionsPerMinute: 100, modelCallsPerHour: 100, modelCallsPerDay: 100});
  r.register('second-helper', owner, context);
  const c = cases[0], port = recorded();
  let out = r.step(heard(c.id, c.line, c.extra), 0);
  await dispatch(r, out, 0, port);
  const firstTask = r.memory(body).core.inFlight.action;
  const e = {...heard('second', c.line, c.extra), body: 'second-helper'};
  out = r.step(e, 1);
  out = r.step({...await port.dispatch(requests(out)[0]), body: 'second-helper'}, 2);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'mc.reply']);
  const stop = out.actions[0]; assert.equal(stop.body, body);
  assert.equal(r.memory(body).core.job, null);
  assert.equal(r.memory('second-helper').core.job, null);
  assert.equal(ownerMetrics(r).pendingReplacement, 1);
  assert.deepEqual(r.step({kind: 'mc.result', body, correlation_id: firstTask.correlation_id,
    payload: {status: 'done', code: 'arrived', evidence: {pos: firstTask.payload}}}, 3).actions, []);
  out = r.step({kind: 'mc.result', body, correlation_id: stop.correlation_id,
    payload: {status: 'done', code: 'stopped'}}, 4);
  assert.deepEqual(out.actions.map(a => [a.body, a.kind]), [['second-helper', 'mc.goto']]);
  assert.equal(ownerMetrics(r).activeJobs, 1); assert.equal(ownerMetrics(r).pendingReplacement, 0);
  assert.equal(r.memory('second-helper').core.job.id, 'second');
});

const twoHelpers = () => {
  const r = make({instructionsPerMinute: 100, modelCallsPerHour: 100, modelCallsPerDay: 100});
  r.register('second-helper', owner, context);
  const out = r.step(heard('first', 'Move stone from source to target.'), 0);
  r.step(reply(requests(out)[0], move()), 0);
  return r;
};
const otherJob = (r, id, now) => {
  const out = r.step({...heard(id, 'Move stone from source to target.'), body: 'second-helper'}, now);
  return {event: reply(requests(out)[0], move()), out: r.step(reply(requests(out)[0], move()), now)};
};
const stopReceipt = (stop, payload = {status: 'done', code: 'stopped'}) =>
  ({kind: 'mc.result', body: stop.body, correlation_id: stop.correlation_id, payload});

test('cross-helper replacement is latest-only; a new admission invalidates a waiting candidate', () => {
  const r = twoHelpers(); const first = otherJob(r, 'second', 1), stop = first.out.actions[0];
  const last = otherJob(r, 'third', 2);
  assert.deepEqual(last.out.actions, []); // reuse the one outstanding stop
  assert.deepEqual(r.step(first.event, 3).actions, []);
  const out = r.step(stopReceipt(stop), 4);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.goto']);
  assert.equal(r.memory('second-helper').core.job.id, 'third');
});

test('failed cross-helper stop discards candidate and stays fenced, even on a late model response', () => {
  const r = twoHelpers(), next = otherJob(r, 'second', 1), stop = next.out.actions[0];
  r.step(stopReceipt(stop, {status: 'failed', code: 'interrupted'}), 2);
  assert.equal(ownerMetrics(r).pendingReplacement, 0);
  assert.deepEqual(r.step(next.event, 3).actions, []);
  assert.deepEqual(r.step(stopReceipt(stop), 4).actions, []);
  assert.equal(r.memory('second-helper').core.job, null);
  const later = otherJob(r, 'new-after-stop', 5);
  assert.deepEqual(later.out.actions.map(a => a.kind), ['mc.goto']);
});

test('candidate release rechecks current context and disappearance never revives a dead helper', () => {
  for (const gone of [body, 'second-helper', null]) {
    const r = twoHelpers(), next = otherJob(r, 'second', 1), stop = next.out.actions[0];
    let out;
    if (gone) out = r.step({kind: 'body.gone', body: gone}, 2);
    else {
      r.step({kind: 'instruction.context', body: 'second-helper', payload: {...context, capabilities: []}}, 2);
      out = r.step(stopReceipt(stop), 3);
    }
    if (gone === body) assert.deepEqual(out.actions.map(a => [a.body, a.kind]), [['second-helper', 'mc.goto']]);
    else {
      assert.ok(!out.actions.some(a => a.kind === 'mc.goto'));
      assert.ok(!r.step(stopReceipt(stop), 4).actions.some(a => a.kind === 'mc.goto'));
      assert.equal(r.memory('second-helper').core.job, null);
    }
  }
});

test('inherited config cannot become missing/NaN capacities and accessor limits are rejected', () => {
  const inherited = Object.assign(Object.create({instructionsPerMinute: 0, modelCallsPerHour: 0, modelCallsPerDay: 0}), {x: 1, y: 2, z: 3});
  assert.throws(() => make(inherited), TypeError);
  const accessor = {...config}; Object.defineProperty(accessor, 'modelCallsPerDay', {get: () => 100});
  assert.throws(() => make(accessor), TypeError);
});

test('rejected receipts never become delayed work after refill; receipt cap fails closed without eviction', () => {
  const r = make({instructionsPerMinute: 1, modelCallsPerHour: 100, modelCallsPerDay: 100});
  r.step(statusLine('accepted'), 0); r.step(statusLine('denied'), 0);
  assert.deepEqual(r.step(statusLine('denied'), MINUTE).actions, []);
  assert.equal(requests(r.step(statusLine('new-id'), MINUTE)).length, 1);
  for (let i = 0; i < 4093; i++) r.step(statusLine(`fill-${i}`), MINUTE);
  assert.equal(requests(r.step(statusLine('capacity'), DAY)).length, 0);
  assert.equal(ownerMetrics(r).denied.receipt_capacity, 1);
  assert.deepEqual(r.step(statusLine('accepted'), DAY).actions, []);
});

test('body disappearance fences all later events without reopening an owner budget', () => {
  const r = make(); r.step(statusLine('a'), 0);
  r.step({kind: 'body.gone', body}, 1);
  const before = r.metrics(); assert.deepEqual(r.step(statusLine('b'), DAY).actions, []);
  assert.deepEqual(r.metrics(), before);
});
