import test from 'node:test';
import assert from 'node:assert/strict';
import { initialSmallJobsMemory, smallJobsStep } from '../core/small-jobs.js';

const body = 'h_small', owner = 'p_owner', stone = 'minecraft:oak_log';
const claim = [{ min: { x: -8, y: 0, z: -8 }, max: { x: 7, y: 200, z: 7 } }];
const ops = ['mc.follow', 'mc.goto', 'mc.stop', 'mc.reply', 'mc.query', 'mc.dig', 'mc.pickup', 'mc.give'];
const fresh = (overrides = {}) => initialSmallJobsMemory(body, { owner, claim, ops, deadline_s_max: 10, ownerDelivery:true, ...overrides });
const state = online => ({ kind: 'mc.state', body, payload: { owner: { online }, pos: { x: 0, y: 78, z: 0 } } });
const start = (kind, params = {}, id = kind) => ({ kind: 'job.start', body, payload: { id, kind, params } });
const result = (m, code, evidence = {}, status = 'done') => ({ kind: 'mc.result', body,
  correlation_id: m.pending.action.correlation_id, payload: { status, code, evidence } });
const stopResult = (m, status = 'done') => ({ kind: 'mc.result', body, correlation_id: m.stop, payload: { status, code: status === 'done' ? 'stopped' : 'interrupted' } });
function freeze(v) { if (v && typeof v === 'object') { Object.freeze(v); for (const child of Object.values(v)) freeze(child); } return v; }
function step(e, m) {
  const before = JSON.stringify([e, m]); freeze(e); freeze(m);
  const out = smallJobsStep(e, m);
  assert.deepEqual(out, smallJobsStep(e, m));
  assert.equal(JSON.stringify([e, m]), before);
  return out;
}
function idle(overrides) {
  let out = step(start('wait'), fresh(overrides));
  return step(state(true), out.memory).memory;
}
function job(kind, params = {}, overrides) { return step(start(kind, params), idle(overrides)); }
const held = n => n ? [{ item: stone, count: n }] : [];
const inv = (out, n) => step(result(out.memory, 'queried', { what: 'inventory', inventory: held(n) }), out.memory);
const scan = (out, blocks) => step(result(out.memory, 'queried', { what: 'nearest_blocks', blocks }), out.memory);
const target = { x: 2, y: 78, z: 0 };
function dig(out) {
  out = step(result(out.memory, 'arrived', { pos: out.memory.pending.action.payload.x === undefined ? target :
    (({ x, y, z }) => ({ x, y, z }))(out.memory.pending.action.payload) }), out.memory);
  assert.equal(out.actions[0].kind, 'mc.dig');
  return step(result(out.memory, 'broken', { changed: [{ pos: target, from: stone, to: 'minecraft:air' }] }), out.memory);
}

test('small jobs: idle follows and renews across duration and wire deadlines, stale/misrouted receipts do nothing', () => {
  let out = step(state(true), fresh());
  assert.equal(out.actions[0].kind, 'mc.follow');
  for (let i = 0; i < 5; i++) {
    const e = result(out.memory, i % 2 ? 'deadline' : 'deadline_reached', { pos: target }, i % 2 ? 'timed_out' : 'done');
    assert.deepEqual(step({ ...e, body: 'h_other' }, out.memory).actions, []);
    assert.deepEqual(step({ ...e, correlation_id: 'stale' }, out.memory).actions, []);
    out = step(e, out.memory);
    assert.deepEqual(out.actions.map(a => a.kind), ['mc.follow']);
    assert.deepEqual(step(e, out.memory).actions, []);
    assert.equal(out.actions[0].deadline_s, 4);
  }
});

test('small jobs: explicit follow renews; wait preempts once and fences old results until successful stop', () => {
  let out = job('follow');
  const old = result(out.memory, 'deadline_reached', { pos: target });
  out = step(start('wait', {}, 'wait-again'), out.memory);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop']);
  assert.deepEqual(step(old, out.memory).actions, []);
  assert.deepEqual(step(start('wait', {}, 'wait-again'), out.memory).actions, []);
  out = step(stopResult(out.memory), out.memory);
  assert.equal(out.memory.job.kind, 'wait');
  assert.equal(out.memory.job.status, 'done');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
  assert.deepEqual(step(state(true), out.memory).actions, []);
  assert.deepEqual(step(old, out.memory).actions, []);
});

test('small jobs: latest intent, especially wait, supersedes queued work without releasing the stop barrier', () => {
  let out = job('follow');
  const old = result(out.memory, 'deadline_reached', { pos: target });
  out = step(start('collect', { block: stone, count: 16 }), out.memory);
  const stop = out.memory.stop;
  assert.equal(out.memory.replacement.kind, 'collect');
  out = step(start('come', {}, 'come-during-stop'), out.memory);
  assert.equal(out.memory.replacement.kind, 'come');
  assert.deepEqual(out.actions, []);
  out = step(start('wait', {}, 'wait-during-stop'), out.memory);
  assert.deepEqual(out.actions, []);
  assert.equal(out.memory.stop, stop);
  assert.equal(out.memory.replacement.kind, 'wait');
  assert.deepEqual(step(old, out.memory).actions, []);
  out = step(stopResult(out.memory), out.memory);
  assert.equal(out.memory.job.kind, 'wait');
  assert.equal(out.memory.job.status, 'done');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
  assert.equal(out.memory.pending, null);
  assert.deepEqual(step(state(true), out.memory).actions, []);
});

test('small jobs: failed stop stays fenced; duplicates do not repeat help', () => {
  let out = job('follow'); out = step(start('come'), out.memory);
  const failure = stopResult(out.memory, 'failed');
  out = step(failure, out.memory);
  assert.ok(out.memory.stop); assert.equal(out.memory.replacement, null);
  assert.equal(out.actions.length, 1);
  assert.deepEqual(step(failure, out.memory).actions, []);
  assert.deepEqual(step(start('collect', { block: stone, count: 16 }), out.memory).actions, []);
});

test('small jobs: come targets only configured owner then restores idle follow', () => {
  let out = job('come');
  assert.deepEqual(out.actions[0].payload, { player: owner, r: 2 });
  out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
  assert.equal(out.memory.job.status, 'done');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply', 'mc.follow']);
});

test('small jobs: missing optional idle follow does not turn a successful come into a failure', () => {
  let out = step(state(true), fresh({ ops: ops.filter(op => op !== 'mc.follow') }));
  assert.deepEqual(out.actions, []);
  out = step(start('come'), out.memory);
  out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
  assert.equal(out.memory.job.status, 'done');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
});

test('small jobs: owner offline stops follow and does not resurrect it; gone fences everything', () => {
  let out = job('follow');
  const old = result(out.memory, 'deadline_reached', { pos: target });
  out = step(state(false), out.memory);
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop']);
  out = step(stopResult(out.memory), out.memory);
  assert.deepEqual(step(state(true), out.memory).actions, []);
  out = step({ kind: 'body.gone', body }, out.memory);
  for (const e of [old, state(true), start('come')]) assert.deepEqual(step(e, out.memory).actions, []);
});

test('small jobs: collect uses fresh observed in-claim matching blocks, never trusts scan order or foreign blocks', () => {
  let out = inv(job('collect', { block: stone, count: 16 }), 0);
  out = scan(out, [{ pos: { x: 8, y: 78, z: 0 }, block: stone },
    { pos: target, block: 'minecraft:dirt' }, { pos: target, block: stone }]);
  assert.deepEqual(out.actions[0].payload, { ...target, y: 79, r: 1 });
  out = dig(out); out = inv(out, 1);
  out = scan(out, [{ pos: target, block: stone }, { pos: { x: 8, y: 78, z: 0 }, block: stone }]);
  assert.equal(out.actions[0].kind, 'mc.goto'); assert.equal(out.memory.pending.phase, 'return');
  out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
  assert.equal(out.actions[0].kind, 'mc.give');
    out = step(result(out.memory, 'given', {item:stone,given:out.actions[0].payload.count}), out.memory);
    assert.match(out.actions[0].payload.text, /1 of 16 oak_log/);
  assert.equal(out.memory.job.collected, 1);
  assert.equal(out.memory.job.status, 'done');
  assert.equal(out.memory.history.filter(a => a.kind === 'mc.dig').length, 1);
});

test('small jobs: ten actual inventory gains with sixteen requested, deterministic frozen replay', () => {
  const run = () => {
    let out = inv(job('collect', { block: stone, count: 16 }), 0);
    const outputs = [];
    for (let i = 0; i < 10; i++) {
      const p = { x: i % 5, y: 78, z: Math.floor(i / 5) };
      out = scan(out, [{ pos: p, block: stone }]);
      out = step(result(out.memory, 'arrived', { pos: { ...p, y: 79 } }), out.memory);
      out = step(result(out.memory, 'broken', { changed: [{ pos: p, from: stone, to: 'minecraft:air' }] }), out.memory);
      out = inv(out, i + 1); outputs.push(out);
    }
    out = scan(out, []);
    out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
    assert.equal(out.actions[0].kind, 'mc.give');
    out = step(result(out.memory, 'given', {item:stone,given:out.actions[0].payload.count}), out.memory);
    assert.match(out.actions[0].payload.text, /10 of 16 oak_log/);
    assert.equal(out.memory.job.collected, 10);
    outputs.push(out); return JSON.stringify(outputs);
  };
  assert.equal(run(), run());
});

test('small jobs: exact count and hand capacity stop collection; baseline items never count as collected', () => {
  for (const [baseline, count] of [[5, 1], [63, 16]]) {
    let out = inv(job('collect', { block: stone, count }), baseline);
    out = scan(out, [{ pos: target, block: stone }]); out = dig(out); out = inv(out, baseline + 1);
    assert.equal(out.memory.pending.phase, 'return');
    out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
    assert.equal(out.actions[0].kind, 'mc.give');
    out = step(result(out.memory, 'given', {item:stone,given:out.actions[0].payload.count}), out.memory);
    assert.match(out.actions[0].payload.text, new RegExp(`1 of ${count}`));
  }
});

test('small jobs: incorrect inventory, changed blocks, unreachable targets and missing evidence stop without false success', () => {
  let out = inv(job('collect', { block: stone, count: 16 }), 0);
  out = scan(out, [{ pos: target, block: stone }]);
  const paths = [
    () => step(result(out.memory, 'arrived', { pos: { x: 50, y: 78, z: 0 } }), out.memory),
    () => step(result(out.memory, 'arrived', {}), out.memory),
    () => {
      let o = step(result(out.memory, 'arrived', { pos: { ...target, y: 79 } }), out.memory);
      return step(result(o.memory, 'broken', { changed: [] }), o.memory);
    },
    () => inv(dig(out), 0),
    () => inv(dig(out), 2),
  ];
  for (const run of paths) {
    const o = run(); assert.equal(o.memory.job.status, 'needs-help');
    assert.deepEqual(o.actions.map(a => a.kind), ['mc.stop', 'mc.reply']);
    assert.equal(o.memory.job.collected, 0);
    assert.equal(o.memory.banned.length, 1);
  }
});

test('small jobs: missing claim, incompatible held item and absent capabilities never start unsafe work', () => {
  assert.equal(job('collect', { block: stone, count: 16 }, { claim: [] }).memory.job.status, 'needs-help');
  let out = job('collect', { block: stone, count: 16 });
  out = step(result(out.memory, 'queried', { what: 'inventory', inventory: [{ item: 'minecraft:dirt', count: 1 }] }), out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
  out = job('follow', {}, { ops: ['mc.reply', 'mc.stop'] });
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
  assert.equal(out.memory.job.status, 'needs-help');
});

test('small jobs: required give returns only to configured owner and requires exact confirmed transfer', () => {
  const absent=job('give',{item:stone,count:10},{ops:ops.filter(op=>op!=='mc.give')});
  assert.equal(absent.memory.job.status,'unsupported');assert.deepEqual(absent.actions,[]);
  let out=job('give',{item:stone,count:10});
  assert.deepEqual(out.actions[0].payload,{player:owner,r:2});
  out=step(result(out.memory,'arrived',{pos:target}),out.memory);
  assert.deepEqual(out.actions[0].payload,{item:stone,count:10});
  const pending=out;
  for(const evidence of [{item:stone,given:9},{item:stone,given:11},{item:'minecraft:dirt',given:10}]) {
    const bad=step(result(pending.memory,'given',evidence),pending.memory);
    assert.equal(bad.memory.job.status,'needs-help');
  }
  out=step(result(out.memory,'given',{item:stone,given:10}),out.memory);
  assert.equal(out.memory.job.status,'done');assert.equal(out.memory.job.given,10);
  assert.deepEqual(step(start('give',{item:stone,count:10}),out.memory).actions,[]);
  let stopped=step(start('wait',{},'new-wait'),pending.memory);
  assert(stopped.memory.stop);
  assert.deepEqual(step(result(pending.memory,'given',{item:stone,given:10}),stopped.memory).actions,[]);
});

test('small jobs: invalid jobs/configuration and duplicate IDs cannot dispatch', () => {
  for (const e of [start('collect', { block: stone, count: 0 }), start('collect', { block: stone, count: 65 }),
    start('collect', { block: stone, count: 1, claim }), start('come', { player: 'p_other' }), start('drop'),
    start('give', { item: 'bad', count: 1 }), start('follow', { seconds: 999 })]) {
    assert.deepEqual(step(e, idle()).actions, []);
  }
  let out = job('come'); out = step(result(out.memory, 'arrived', { pos: target }), out.memory);
  assert.deepEqual(step(start('come'), out.memory).actions, []);
  for (const c of [{ claim: [{ min: target, max: { ...target, x: -100 } }] }, { deadline_s_max: 61 }, { owner: 'bad' }]) assert.throws(() => fresh(c));
});

test('small jobs: correlated stuck bans once and does not loop; malformed scan is not a shortfall', () => {
  let out = job('follow');
  const stuck = { kind: 'mc.stuck', body, correlation_id: out.memory.pending.action.correlation_id };
  out = step(stuck, out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
  assert.deepEqual(step(stuck, out.memory).actions, []);
  out = step(stopResult(out.memory), out.memory);
  out = step(start('follow', {}, 'new-follow'), out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.reply']);
  out = inv(job('collect', { block: stone, count: 16 }), 0);
  out = step(result(out.memory, 'queried', { what: 'nearest_blocks' }), out.memory);
  assert.equal(out.memory.job.status, 'needs-help');
});
