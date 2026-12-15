import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CogletRouter, validateMission } from '../test-support/legacy-router.mjs';

const corr = '1'.repeat(32);
const input = { source: 'hub:' + 'e'.repeat(64), kind: 'user.request', seq: 1, logical_time: 1, correlation_id: corr, payload: { intent: 'novel mission' } };
const mission = () => ({ request: 'r1', reconciliation: 'replace', mission: 'm1', intent: 'advance',
  total: 1, unit: 'steps', phase: 'moving', evidence: 'changed', tasks: [{ id: 't1', skill: 'advance' }] });
const catalog = new Map([['advance', 1]]);
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function fixture(options = {}) {
  const calls = [], outputs = [];
  let sink, active = false, closed = false;
  const emit = (guest, type, args) => sink({ guest, type, record_hash: 'a'.repeat(64),
    action: { id: '2'.repeat(32), capability: type, args, correlation_id: corr } });
  const host = {
    boot: async () => ({ state: 'ready' }),
    async deliver(event) { return this.event('fast', event); },
    async event(guest, event) {
      assert.equal(active, false, 'pump must not reenter an active native call');
      assert.equal(closed, false);
      active = true;
      calls.push({ guest, event: structuredClone(event) });
      try {
        if (event.kind === 'user.request') emit('fast', 'slow.route', { event });
        else if (event.kind === 'slow.intent') {
          emit('slow', 'intent.report', { mission: 'm1', status: 'working' });
          emit('slow', 'slow.start', { mission: 'm1' });
        } else if (event.kind === 'slow.start') emit('fast', 'slow.control', { kind: 'acquired', lease: 1 });
        else if (event.kind === 'slow.control') emit('slow', 'slow.step', { skill: 'advance' });
        else if (event.kind === 'slow.step') emit('fast', 'body.advance', {});
        await Promise.resolve();
      } finally { active = false; }
    },
    trace: () => structuredClone(calls),
    close: () => { closed = true; },
  };
  const router = new CogletRouter({ planner: async () => mission(), catalog,
    onOutput: o => outputs.push(o), createHost: opts => { sink = opts.onOutput; return host; }, ...options });
  return { router, calls, outputs, emit, isClosed: () => closed };
}

test('bounded non-reentrant pump consumes one ingress through native control exchange', async () => {
  let plans = 0;
  const f = fixture({ planner: async (route, context) => {
    plans++;
    assert.deepEqual(route.event, input);
    assert.deepEqual(context.catalog, catalog);
    context.catalog.clear(); // planner must not mutate the installed catalog
    return mission();
  } });
  await f.router.boot();
  const trace = await f.router.deliver(input);
  assert.equal(plans, 1);
  assert.deepEqual(trace.map(c => c.event.kind), ['user.request', 'slow.intent', 'slow.start', 'slow.control', 'slow.step']);
  assert.deepEqual(trace.map(c => c.event.seq), [1, 2, 3, 4, 5]);
  assert.deepEqual(f.outputs.map(o => o.type), ['intent.report', 'body.advance']);
  assert.equal(f.isClosed(), false);
  assert.deepEqual(input.payload, { intent: 'novel mission' });
  f.router.close();
});

test('independent ingress cursor survives internal native control steps without replay', async () => {
  const f = fixture();
  await f.router.deliver(input);
  const second = { ...structuredClone(input), seq: 2, logical_time: 2, correlation_id: '3'.repeat(32) };
  await f.router.deliver(second);
  assert.deepEqual(f.calls.map(c => c.event.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(f.calls[5].event.logical_time, 6);
  assert.equal(f.calls[5].event.correlation_id, second.correlation_id);
  assert.equal(second.seq, 2, 'normalizer identity must not be mutated');
  const count = f.calls.length;
  await assert.rejects(f.router.deliver(second), /ingress/);
  await assert.rejects(f.router.deliver({ ...second, seq: 3, logical_time: 1 }), /ingress/);
  assert.equal(f.calls.length, count, 'stale ingress never reaches native host');
  assert.equal(f.isClosed(), false, 'rejected pre-admission replay cannot retire admitted work');
  await f.router.deliver({ ...second, seq: 3, logical_time: 3 });
  assert.equal(f.calls[10].event.seq, 11);
  f.router.close();
});

test('planner boundary rejects unknown fields, non-pending tasks and uninstalled versions', () => {
  for (const mutate of [
    p => { p.extra = true; }, p => { p.total = -1; }, p => { p.intent = '\n'; },
    p => { p.tasks[0].skill = 'mc.break_everything'; }, p => { p.tasks[0].version = 2; },
    p => { p.tasks[0].state = 'done'; }, p => { p.tasks.push({ ...p.tasks[0] }); },
    p => { p.tasks[0].args = {}; }, p => { p.tasks = new Array(33).fill(p.tasks[0]); },
  ]) {
    const plan = mission(); mutate(plan);
    assert.throws(() => validateMission(plan, catalog), /invalid|uninstalled/);
  }
  const plan = mission();
  const validated = validateMission(plan, catalog);
  plan.tasks[0].skill = 'mutated';
  assert.equal(validated.tasks[0].skill, 'advance');
});

test('overlapping ingress refuses without cancelling the admitted planner', async () => {
  const wait = deferred();
  const f = fixture({ planner: () => wait.promise });
  const pending = f.router.deliver(input);
  await assert.rejects(f.router.deliver({ ...input, seq: 2 }), /busy/);
  wait.resolve(mission());
  await pending;
  assert.equal(f.isClosed(), false);
  f.router.close();
});

test('planner failure and invalid output close without further native delivery', async () => {
  for (const planner of [async () => { throw Error('model unavailable'); }, async () => ({ ...mission(), extra: true })]) {
    const f = fixture({ planner });
    await assert.rejects(f.router.deliver(input), /unavailable|invalid/);
    assert.equal(f.calls.length, 1);
    assert.equal(f.isClosed(), true);
  }
});

test('planner timeout and close fence late results without replay', async () => {
  for (const close of [false, true]) {
    const wait = deferred(), entered = deferred();
    const f = fixture({ planner: (_, { signal }) => { entered.resolve(signal); return wait.promise; }, plannerTimeoutMs: 10 });
    const pending = f.router.deliver(input);
    const signal = await entered.promise;
    if (close) f.router.close();
    await assert.rejects(pending, /cancelled/);
    assert.equal(signal.aborted, true);
    wait.resolve(mission());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.length, 1);
    assert.equal(f.isClosed(), true);
  }
});

test('step bound fences cyclic native routing', async () => {
  const f = fixture({ maxSteps: 2 });
  await assert.rejects(f.router.deliver(input), /step bound/);
  assert.equal(f.calls.length, 2);
  assert.equal(f.isClosed(), true);
});

test('foreign control emitter fails closed before delivery', async () => {
  const f = fixture({ planner: async () => {
    f.emit('face', 'slow.start', { mission: 'm1' });
    return mission();
  } });
  await assert.rejects(f.router.deliver(input), /emitter/);
  assert.equal(f.calls.length, 2);
  assert.equal(f.isClosed(), true);
});

test('asynchronous output failure fences following effects and closes', async () => {
  const f = fixture({ onOutput: async () => { throw Error('output refused'); } });
  await assert.rejects(f.router.deliver(input), /output refused/);
  assert.equal(f.calls.length, 2);
  assert.equal(f.isClosed(), true);
});
