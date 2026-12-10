import test from 'node:test';
import assert from 'node:assert/strict';
import { ExpectedDelta } from '../expected-delta.mjs';

const args = { x: 1, y: 70, z: 2 };
const receipt = (status = 'done', changed = []) => ({ source: 'adapter', result: { status, evidence: { changed } } });
function attempt(guard, route, op, args, outcome) {
  assert.equal(guard.check(route, op, args), undefined);
  guard.finish(guard.begin(route, op, args), outcome);
}

test('three identical zero deltas cap all later attempts; canonical nested args, ordered arrays', () => {
  const g = new ExpectedDelta(), route = {};
  const a = { z: 2, cells: [{ y: 70, x: 1 }, { x: 2 }] };
  const b = { cells: [{ x: 1, y: 70 }, { x: 2 }], z: 2 };
  for (const value of [a, b, a]) attempt(g, route, 'mc.blueprint', value, receipt());
  for (let i = 0; i < 20; i++) assert.deepEqual(g.check(route, 'mc.blueprint', b), {
    code: 'stall_detected', evidence: { op: 'mc.blueprint', surprises: 3, limit: 3 },
  });
  assert.equal(g.check(route, 'mc.blueprint', { ...a, cells: [...a.cells].reverse() }), undefined);
});

test('terminal non-done OR zero delta; partial failed mutation still surprises', () => {
  for (const status of ['rejected', 'failed', 'stuck', 'cancelled', 'timed_out']) {
    const g = new ExpectedDelta(), route = {};
    for (let i = 0; i < 3; i++) attempt(g, route, 'mc.dig', args, receipt(status, [{}]));
    assert.equal(g.check(route, 'mc.dig', args).code, 'stall_detected');
  }
});

test('steady progress never stalls and resets a previous surprise streak', () => {
  const g = new ExpectedDelta(), route = {};
  for (let i = 0; i < 1000; i++) {
    attempt(g, route, 'mc.dig', args, receipt());
    attempt(g, route, 'mc.dig', args, receipt());
    attempt(g, route, 'mc.dig', args, receipt('done', [{}]));
  }
  assert.equal(g.check(route, 'mc.dig', args), undefined);
});

test('operation, arguments and route isolate streaks; reads and Stop do not clear them', () => {
  const g = new ExpectedDelta(), route = {};
  for (let i = 0; i < 3; i++) {
    attempt(g, route, 'mc.dig', args, receipt());
    for (const op of ['mc.query', 'mc.stop', 'mc.reply', 'mc.follow', 'mc.preview']) {
      attempt(g, route, op, {}, receipt());
    }
  }
  assert.equal(g.check(route, 'mc.dig', args).code, 'stall_detected');
  assert.equal(g.check({}, 'mc.dig', args), undefined);
  attempt(g, route, 'mc.place', args, receipt());
  assert.equal(g.check(route, 'mc.dig', args), undefined);
  attempt(g, route, 'mc.dig', { ...args, x: 2 }, receipt());
  assert.equal(g.check(route, 'mc.dig', args), undefined);
});

test('numeric changed and inventory delta fields; missing delta is not invented zero', () => {
  for (const [op, field] of [['mc.harvest', 'changed'], ['mc.interact', 'changed'],
    ['mc.take', 'count'], ['mc.store', 'count'], ['mc.pickup', 'count'],
    ['mc.craft', 'count'], ['mc.smelt', 'count'], ['mc.give', 'given']]) {
    const g = new ExpectedDelta(), route = {};
    for (let i = 0; i < 3; i++) attempt(g, route, op, args, { source: 'adapter', result: { status: 'done', evidence: { [field]: 1 } } });
    for (let i = 0; i < 3; i++) attempt(g, route, op, args, { source: 'adapter', result: { status: 'done', evidence: {} } });
    for (let i = 0; i < 3; i++) attempt(g, route, op, args, { source: 'adapter', result: { status: 'done', evidence: { [field]: 0 } } });
    assert.equal(g.check(route, op, args).code, 'stall_detected');
  }
});

test('pending mutations pace concurrent callers; only once-only terminal custody counts', () => {
  const g = new ExpectedDelta(), route = {};
  for (let i = 0; i < 3; i++) {
    assert.equal(g.check(route, 'mc.dig', args), undefined);
    const ticket = g.begin(route, 'mc.dig', args);
    for (let j = 0; j < 10; j++) assert.equal(g.check(route, 'mc.dig', args).code, 'paced');
    assert.equal(g.check(route, 'mc.place', args).code, 'paced');
    assert.equal(g.check(route, 'mc.stop', {}), undefined);
    g.finish(ticket, receipt());
    g.finish(ticket, receipt()); // duplicate must not advance twice
  }
  assert.equal(g.check(route, 'mc.dig', args).code, 'stall_detected');
});

test('optional mutations cap failures without inventing deltas for legitimate no-ops', () => {
  for (const [op, value] of [['mc.till_sow', args], ['mc.ignite', args], ['mc.attack', {}],
    ['mc.sleep', {}], ['mc.eat', {}], ['mc.torch', {}], ['mc.torch', { force: true }], ['mc.trade', { mode: 'buy' }]]) {
    const g = new ExpectedDelta(), route = {};
    for (let i = 0; i < 3; i++) attempt(g, route, op, value, receipt('rejected'));
    assert.equal(g.check(route, op, value).code, 'stall_detected', op);
  }
  for (const [op, value, evidence] of [['mc.torch', {}, { placed: false }],
    ['mc.attack', {}, { killed: false }], ['mc.till_sow', args, { pos: args }],
    ['mc.trade', { mode: 'list' }, { delta: [] }]]) {
    const g = new ExpectedDelta(), route = {};
    for (let i = 0; i < 20; i++) attempt(g, route, op, value, { source: 'adapter', result: { status: 'done', evidence } });
  }
  for (const [op, value, evidence] of [['mc.torch', { force: true }, { placed: false }],
    ['mc.trade', { mode: 'buy' }, { delta: [] }]]) {
    const g = new ExpectedDelta(), route = {};
    for (let i = 0; i < 3; i++) attempt(g, route, op, value, { source: 'adapter', result: { status: 'done', evidence } });
    assert.equal(g.check(route, op, value).code, 'stall_detected', op);
  }
});

test('local uncertainty is not a terminal receipt; protocol rejection is', () => {
  const g = new ExpectedDelta(), route = {};
  for (let i = 0; i < 10; i++) attempt(g, route, 'mc.dig', args, { source: 'local', result: { status: 'cancelled' } });
  for (let i = 0; i < 3; i++) attempt(g, route, 'mc.dig', args, { source: 'protocol', error: { code: -32602 } });
  assert.equal(g.check(route, 'mc.dig', args).code, 'stall_detected');
});
