import test from 'node:test';
import assert from 'node:assert/strict';
import { policy, params, requiredOps } from '../cover-patch.js';
import { translate } from '../adapter.mjs';
import { config } from './fixture.mjs';
import { skills, checkTask } from '../library.mjs';

const pos = { x: 1, y: 64, z: 0 };
const cell = (pos, name) => ({ pos: { ...pos }, name });
function setup(targets = [pos]) {
  return { app: 'fixture', body: config.body, expectedOwner: config.owner, world: 'world-a',
    connected: true, bodyTask: null, now: 1000, observedAt: 1000, sequence: 1,
    owner: { player: config.owner, online: true, stop_epoch: 's1', presence_epoch: 'p1' },
    claim: { min: { x: -10, y: 60, z: -10 }, max: { x: 10, y: 80, z: 10 } },
    own: { pos: { x: 0, y: 64, z: 0 } }, items: { 'minecraft:dirt': targets.length },
    task: { id: 'cover', params: { block: 'minecraft:dirt', targets: structuredClone(targets) } },
    observedBlocks: targets.flatMap(t => [cell(t, 'minecraft:air'), cell({ ...t, y: t.y - 1 }, 'minecraft:stone')]),
  };
}
function receipt(o, action, { change = true, advance = true, status = 'done', code = 'placed' } = {}) {
  o.act = { tag: action.act.tag, status, code, note: '', evidence: status === 'done' ? {
    changed: [{ pos: { x: action.act.x, y: action.act.y, z: action.act.z }, from: 'minecraft:air', to: action.act.block }], held: null,
  } : {} };
  if (change) {
    o.observedBlocks = o.observedBlocks.map(b => b.pos.x === action.act.x && b.pos.y === action.act.y && b.pos.z === action.act.z ? { ...b, name: action.act.block } : b);
    o.items[action.act.block]--;
  }
  if (advance) { o.now++; o.observedAt++; o.sequence++; }
}

test('standalone definition uses existing validation/translation, never auto-registers', () => {
  assert.deepEqual(requiredOps, ['mc.place']);
  assert.equal(skills['cover-patch'], undefined);
  const o = setup();
  checkTask({ ...o.task, skill: 'cover-patch' }, { 'cover-patch': { policy, params } });
  const result = policy(o, {});
  const translated = translate(result.act, config);
  assert.equal(translated.op, 'mc.place');
  assert.deepEqual(translated.payload.args, { block: 'minecraft:dirt', ...pos });
});
test('two-cell patch uses carried stock and completes only from fresh observed changes', () => {
  const o = setup([pos, { ...pos, x: 2 }]), m = {}, original = structuredClone(o);
  const first = policy(o, m);
  assert.ok(first.act); assert.deepEqual(o, original); // input not mutated
  receipt(o, first);
  const second = policy(o, m);
  assert.ok(second.act); assert.notEqual(first.act.tag, second.act.tag);
  assert.equal(second.act.x, 2);
  receipt(o, second);
  assert.deepEqual(policy(o, m), { done: true });
  assert.deepEqual(policy(o, m), { done: true });
});
for (const support of ['grass_block', 'deepslate', 'granite', 'diorite', 'andesite', 'tuff', 'sandstone', 'red_sandstone', 'bedrock', 'glass', 'netherrack', 'end_stone', 'oak_log', 'pale_oak_log']) test(`observed full-cube terrain ${support} supports a patch`, () => {
  const o = setup(), m = {};
  o.observedBlocks[1].name = `minecraft:${support}`;
  const a = policy(o, m); assert.ok(a.act);
  receipt(o, a); assert.deepEqual(policy(o, m), { done: true });
});
for (const support of ['water', 'lava', 'sand', 'gravel', 'oak_slab', 'oak_stairs', 'oak_leaves', 'chest', 'oak_fence', 'not_a_real_planks']) test(`non-full or unknown support ${support} is refused`, () => {
  const o = setup(); o.observedBlocks[1].name = `minecraft:${support}`;
  assert.match(policy(o, {}).failed, /unsupported_target/);
});
test('packet/admission receipt without changed observation cannot finish or retry', () => {
  const o = setup(), m = {}, act = policy(o, m);
  receipt(o, act, { change: false });
  assert.match(policy(o, m).failed, /fresh observation/);
  assert.equal(policy(o, m).act, undefined);
});
test('same-timestamp observations wait without replay even when receipt says done', () => {
  const o = setup(), m = {}, act = policy(o, m);
  receipt(o, act, { advance: false });
  assert.deepEqual(policy(o, m), {});
  o.sequence++; assert.deepEqual(policy(o, m), {});
  o.now++; o.observedAt++;
  assert.deepEqual(policy(o, m), { done: true });
});
for (const [label, modify, error] of [
  ['unseen', o => { o.observedBlocks = []; }, /unseen_target/],
  ['remembered only', o => { o.near = o.observedBlocks; delete o.observedBlocks; }, /unseen_target/],
  ['foreign target', o => { o.claim.max.x = 0; }, /not_in_claim/],
  ['unknown claim', o => { delete o.claim; }, /not_in_claim/],
  ['unsupported air', o => { o.observedBlocks[1].name = 'minecraft:air'; }, /unsupported_target/],
  ['unknown support', o => { o.observedBlocks.pop(); }, /unsupported_target/],
  ['non-solid support', o => { o.observedBlocks[1].name = 'minecraft:torch'; }, /unsupported_target/],
  ['foreign support', o => { o.claim.min.y = 64; }, /unsupported_target/],
  ['occupied target', o => { o.observedBlocks[0].name = 'minecraft:chest'; }, /target_changed/],
  ['contradictory raw cell', o => { o.observedBlocks.push(cell(pos, 'minecraft:stone')); }, /contradictory/],
  ['out of reach', o => { o.own.pos.x = -10; }, /out_of_reach/],
  ['helper occupied', o => { o.own.pos = { ...pos }; }, /occupied by helper/],
  ['stock shortfall', o => { o.items['minecraft:dirt'] = 0; }, /insufficient_stock/],
  ['fractional stock', o => { o.items['minecraft:dirt'] = 1.5; }, /insufficient_stock/],
  ['no owner', o => { o.owner.player = 'foreign'; }, /custody_changed/],
  ['presence loss', o => { o.owner.online = false; }, /custody_changed/],
  ['missing Stop', o => { delete o.owner.stop_epoch; }, /custody_changed/],
  ['stale', o => { o.now += 5001; }, /stale_observation/],
  ['future state', o => { o.observedAt += 5001; }, /stale_observation/],
  ['world unknown', o => { delete o.world; }, /unsupported_route/],
  ['busy body', o => { o.bodyTask = 'other'; }, /custody_changed/],
  ['disconnected', o => { o.connected = false; }, /custody_changed/],
  ['clock unknown', o => { delete o.now; }, /stale_observation/],
  ['empty patch', o => { o.task.params.targets = []; }, /invalid_observation/],
  ['too many cells', o => { o.task.params.targets = Array.from({ length: 17 }, (_, x) => ({ ...pos, x })); }, /invalid_observation/],
  ['wide patch', o => { o.task.params.targets.push({ ...pos, x: 9 }); }, /invalid_targets/],
  ['duplicate target', o => { o.task.params.targets.push({ z: 0, y: 64, x: 1 }); }, /invalid_observation/],
  ['unsafe block', o => { o.task.params.block = 'minecraft:tnt'; }, /invalid_observation/],
  ['fractional target', o => { o.task.params.targets[0].x = 1.5; }, /invalid_observation/],
  ['extra params', o => { o.task.params.gather = true; }, /invalid_observation/],
]) test(`refuses ${label} before any action`, () => {
  const o = setup(); modify(o); const m = {}, r = policy(o, m);
  assert.match(r.failed, error); assert.equal(r.act, undefined);
  assert.equal(policy(o, m).act, undefined);
});
for (const [label, modify] of [
  ['Stop ABA', o => { o.owner.stop_epoch = 's2'; }],
  ['presence ABA', o => { o.owner.presence_epoch = 'p2'; }],
  ['owner', o => { o.expectedOwner = o.owner.player = 'foreign'; }],
  ['body', o => { o.body = 'other'; }],
  ['app', o => { o.app = 'other'; }],
  ['world', o => { o.world = 'other'; }],
  ['task', o => { o.task.id = 'new'; }],
  ['target', o => { o.task.params.targets[0].x++; }],
]) test(`${label} between act and completion cancels without replay`, () => {
  const o = setup(), m = {}, a = policy(o, m); receipt(o, a); modify(o);
  assert.match(policy(o, m).failed, /custody_changed/);
  assert.equal(policy(o, m).act, undefined);
});
test('missing, foreign or malformed receipts are terminal unknown even if the cell changed', () => {
  for (const alter of [o => { delete o.act; }, o => { o.act.tag = 'foreign'; }, o => { o.act.evidence = {}; }, o => { o.act.status = 'running'; }]) {
    const o = setup(), m = {}, a = policy(o, m); receipt(o, a); alter(o);
    assert.match(policy(o, m).failed, /outcome_unknown/);
    assert.equal(policy(o, structuredClone(m)).act, undefined);
  }
});
for (const status of ['failed', 'rejected']) test(`${status} place is terminal, no retry`, () => {
  const o = setup(), m = {}, a = policy(o, m);
  receipt(o, a, { change: false, status, code: status === 'failed' ? 'interrupted' : 'out_of_reach' });
  assert.match(policy(o, m).failed, /no retry/); assert.equal(policy(o, m).act, undefined);
});
test('remaining targets are rechecked and completed cells must still be observed', () => {
  for (const change of [o => { o.observedBlocks[2].name = 'minecraft:stone'; }, o => { o.observedBlocks.shift(); }, o => { o.claim.max.x = 1; }, o => { o.items['minecraft:dirt'] = 0; }]) {
    const o = setup([pos, { ...pos, x: 2 }]), m = {}, a = policy(o, m);
    receipt(o, a); change(o);
    assert.ok(policy(o, m).failed); assert.equal(policy(o, m).act, undefined);
  }
});
