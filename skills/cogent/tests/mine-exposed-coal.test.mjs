import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../mine-exposed-coal.js';
import { translate } from '../adapter.mjs';
const pos = { x: 1, y: 64, z: 0 };
function fixture() {
  return { app: 'minecraft', body: 'h_pip', world: 'world-a', expectedOwner: 'p_owner', custodyEpoch: 'c1', claimEpoch: 'claim1',
    connected: true, now: 1000, observedAt: 1000, inventoryAt: 1000, sequence: 1,
    owner: { player: 'p_owner', online: true, stop_epoch: 's1', presence_epoch: 'p1' },
    task: { id: 'coal-1', requester: 'p_owner', params: { count: 1 } },
    claim: { min: { x: -8, y: 60, z: -8 }, max: { x: 8, y: 80, z: 8 } },
    own: { pos: { x: 0, y: 64, z: 0 } }, truncated: false, bodyTask: null, safe: true,
    items: { 'minecraft:coal': 4, 'minecraft:stone_pickaxe': 1 }, coalCapacity: 10,
    carriedTool: { item: 'minecraft:stone_pickaxe', remaining: 4, fortune: 0, silkTouch: false }, supportedOps: ['mc.dig'],
    observedBlocks: [{ pos, name: 'minecraft:coal_ore', observedAt: 1000, visible: true, reachable: true, natural: true, playerBuilt: false, safe: true },
      { pos: { ...pos, y: 65 }, name: 'minecraft:air', observedAt: 1000, visible: true }] };
}
function tick(o) { o.now += 100; o.sequence++; o.observedAt = o.now; o.inventoryAt = o.now; }
function receipt(o, act, status = 'done') {
  tick(o);
  o.act = { tag: act.tag, status, note: 'fixture terminal receipt', code: status === 'done' ? 'broken' : 'not_in_claim', evidence: status === 'done'
    ? { changed: [{ pos: { x: act.x, y: act.y, z: act.z }, from: act.expectedBlock, to: 'minecraft:air' }], held: null } : {} };
  o.inventoryReceiptTag = act.tag;
  if (status === 'done') o.items['minecraft:coal']++;
}
test('exposed coal emits exact canonical dig and counts only new verified coal', () => {
  const o = fixture(), m = {}, a = policy(o, m).act;
  assert.equal(a.kind, 'dig'); assert.equal(a.expectedBlock, 'minecraft:coal_ore');
  assert.equal(translate(a, { body: o.body, operations: { 'mc.dig': 'dig' } }).op, 'mc.dig');
  receipt(o, a);
  assert.deepEqual(policy(o, m), { done: true, evidence: { gained: 1, unknown: false, pendingTag: null } });
});
for (const [name, change] of [
  ['unknown cells', o => o.observedBlocks = []],
  ['no exposed face', o => o.observedBlocks.pop()],
  ['unknown adjacent cell', o => o.observedBlocks[1].name = undefined],
  ['stale ore', o => o.observedBlocks[0].observedAt = -2000],
  ['future ore', o => o.observedBlocks[0].observedAt = 1100],
  ['player build', o => o.observedBlocks[0].playerBuilt = true],
  ['unknown natural provenance', o => delete o.observedBlocks[0].natural],
  ['hidden coal', o => o.observedBlocks[0].visible = false],
  ['unreachable coal', o => o.observedBlocks[0].reachable = false],
  ['too far', o => o.own.pos.x = -7],
  ['unsafe target', o => o.observedBlocks[0].safe = false],
  ['foreign claim', o => o.claim.max.x = 0],
  ['exhausted tool', o => o.carriedTool.remaining = 0],
  ['wrong tool', o => o.carriedTool.item = 'minecraft:stone_axe'],
  ['not carried', o => delete o.items['minecraft:stone_pickaxe']],
  ['unknown durability', o => delete o.carriedTool.remaining],
  ['silk touch', o => o.carriedTool.silkTouch = true],
  ['fortune unbounded drops', o => o.carriedTool.fortune = 1],
  ['full inventory', o => o.coalCapacity = 0],
  ['unsupported act', o => o.supportedOps = ['mc.collect']],
  ['stale state', o => o.observedAt = -2000],
  ['unknown world', o => delete o.world],
  ['unknown claim', o => delete o.claim],
  ['unknown custody', o => delete o.custodyEpoch],
  ['foreign requester', o => o.task.requester = 'p_other'],
  ['offline', o => o.owner.online = false],
  ['truncated view', o => o.truncated = true],
  ['missing observation bounds', o => delete o.truncated],
  ['unsafe surroundings', o => o.safe = false],
  ['oversize request', o => o.task.params.count = 17],
  ['no explicit request count', o => delete o.task.params.count],
]) test(`${name} refuses without actions`, () => {
  const o = fixture(), m = {}; change(o); const r = policy(o, m);
  assert.ok(r.failed); assert.equal(r.act, undefined); assert.equal(m.attempts || 0, 0);
});
test('nearby safe observed coal wins; never collect/explore/craft', () => {
  const o = fixture(), m = {};
  o.observedBlocks.unshift({ ...o.observedBlocks[0], pos: { x: 3, y: 64, z: 0 } });
  const a = policy(o, m).act; assert.equal(a.x, 1); assert.equal(a.kind, 'dig');
});
test('rejected target retires permanently, including exhausted observed stock', () => {
  const o = fixture(), m = {}, a = policy(o, m).act;
  receipt(o, a, 'rejected'); assert.deepEqual(policy(o, m), {});
  tick(o); assert.equal(policy(o, m).failed, 'none_found');
  assert.deepEqual(m.retired, ['1,64,0']); assert.equal(m.attempts, 1);
});
test('no inventory progress fails rather than repeating a successful dig', () => {
  const o = fixture(), m = {}, a = policy(o, m).act;
  receipt(o, a); o.items['minecraft:coal']--;
  assert.equal(policy(o, m).failed, 'no_progress');
  tick(o); assert.equal(policy(o, m).failed, 'no_progress'); assert.equal(m.attempts, 1);
});
for (const [name, change] of [
  ['unbound inventory', o => delete o.inventoryReceiptTag],
  ['wrong target receipt', o => o.act.evidence.changed[0].pos.x = 2],
  ['wrong resource receipt', o => o.act.evidence.changed[0].from = 'minecraft:iron_ore'],
  ['unbounded gain', o => o.items['minecraft:coal'] += 4],
  ['cancelled with partial effect', o => { o.act.status = 'failed'; o.act.code = 'interrupted'; }],
  ['unknown inventory time', o => delete o.inventoryAt],
]) test(`${name} retains unknown and never replays`, () => {
  const o = fixture(), m = {}, a = policy(o, m).act; receipt(o, a); change(o);
  assert.equal(policy(o, m).evidence.unknown, true);
  tick(o); assert.equal(policy(o, m).act, undefined); assert.equal(m.gained, 0); assert.equal(m.attempts, 1);
});
for (const [name, change] of [
  ['Stop', o => o.stop = true], ['Stop epoch', o => o.owner.stop_epoch = 's2'],
  ['offline', o => o.owner.online = false], ['presence ABA', o => o.owner.presence_epoch = 'p2'],
  ['body ABA', o => o.custodyEpoch = 'c2'], ['world', o => o.world = 'world-b'],
  ['claim revision', o => o.claimEpoch = 'claim2'], ['task replacement', o => o.task.id = 'coal-2'],
]) test(`${name} while pending fences even late matching success`, () => {
  const o = fixture(), original = structuredClone(o), m = {}, a = policy(o, m).act;
  tick(o); change(o); const r = policy(o, m); assert.equal(r.evidence.unknown, true);
  Object.assign(o, original); receipt(o, a);
  assert.deepEqual(policy(o, m), r); assert.equal(m.gained, 0); assert.equal(m.lateReceipt.tag, a.tag);
});
test('pending timeout and late receipts cannot revive work', () => {
  const o = fixture(), m = {}, a = policy(o, m).act;
  tick(o); assert.deepEqual(policy(o, m), {});
  o.now += 10000; o.observedAt = o.inventoryAt = o.now; o.sequence++;
  assert.equal(policy(o, m).failed, 'outcome_unknown'); receipt(o, a);
  assert.equal(policy(o, m).evidence.unknown, true); assert.equal(m.gained, 0);
});
test('duplicate sequence and backward clocks fence pending work', () => {
  for (const mutate of [o => o.sequence--, o => o.now = 999]) {
    const o = fixture(), m = {}; policy(o, m); tick(o); mutate(o);
    assert.equal(policy(o, m).evidence.unknown, true);
  }
});
test('partial verified gains survive later stock/tool exhaustion', () => {
  const o = fixture(), m = {}; o.task.params.count = 2;
  const a = policy(o, m).act; receipt(o, a); assert.deepEqual(policy(o, m), {});
  tick(o); o.carriedTool.remaining = 0;
  assert.equal(policy(o, m).failed, 'tool_unavailable'); assert.equal(m.terminal.evidence.gained, 1);
});
test('bounds elapsed time and target attempts', () => {
  for (const set of [m => m.started = -60000, m => m.attempts = 32, m => m.ticks = 256]) {
    const o = fixture(), m = {}, a = policy(o, m).act;
    receipt(o, a, 'rejected'); policy(o, m); tick(o); set(m);
    assert.equal(policy(o, m).failed, 'budget_exhausted');
  }
});
test('contradictory observations refuse; no unobserved scan fallback', () => {
  const o = fixture(); o.observedBlocks.push({ ...o.observedBlocks[0], name: 'minecraft:stone' });
  assert.equal(policy(o, {}).failed, 'conflicting_or_invalid_observation');
});
test('two fresh exposed targets complete a bounded additional request', () => {
  const o = fixture(), m = {}; o.task.params.count = 2;
  o.observedBlocks.push({ ...o.observedBlocks[0], pos: { x: 2, y: 64, z: 0 } },
    { ...o.observedBlocks[1], pos: { x: 2, y: 65, z: 0 } });
  const first = policy(o, m).act; receipt(o, first); assert.deepEqual(policy(o, m), {});
  tick(o); const second = policy(o, m).act; assert.equal(second.x, 2); assert.notEqual(second.tag, first.tag);
  receipt(o, second); assert.equal(policy(o, m).evidence.gained, 2);
});
test('matching success first delivered after deadline remains unknown', () => {
  const o = fixture(), m = {}, a = policy(o, m).act; receipt(o, a);
  o.now = 11000; o.observedAt = o.inventoryAt = o.now;
  assert.equal(policy(o, m).evidence.unknown, true); assert.equal(m.receipt.tag, a.tag);
});
test('Stop and success in the same tick preserve receipt but not completion', () => {
  const o = fixture(), m = {}, a = policy(o, m).act; receipt(o, a); o.stop = true;
  assert.equal(policy(o, m).evidence.unknown, true); assert.equal(m.receipt.tag, a.tag);
});
for (const value of [undefined, null, [], { 'minecraft:coal': '0' }]) test(`unavailable/invalid inventory ${JSON.stringify(value)} remains unknown`, () => {
  const o = fixture(), m = {}; o.items['minecraft:coal'] = 0;
  const a = policy(o, m).act; receipt(o, a); o.items = value;
  const r = policy(o, m); assert.equal(r.failed, 'unknown_inventory'); assert.equal(r.evidence.unknown, true);
  assert.equal(m.action._tag, a.tag); assert.equal(m.receipt.tag, a.tag);
  o.items = { 'minecraft:coal': 1 }; tick(o); assert.deepEqual(policy(o, m), r);
});
for (const [name, mutate] of [
  ['null coal baseline', o => o.items['minecraft:coal'] = null],
  ['null claim bound', o => o.claim.min.x = null],
  ['string claim bound', o => o.claim.max.z = '8'],
  ['array tool id', o => o.carriedTool.item = ['minecraft:stone_pickaxe']],
  ['boolean tool count', o => o.items['minecraft:stone_pickaxe'] = true],
  ['string tool count', o => o.items['minecraft:stone_pickaxe'] = '1'],
]) test(`${name} refuses without coercing authority`, () => {
  const o = fixture(), m = {}; mutate(o);
  assert.ok(policy(o, m).failed); assert.equal(m.attempts || 0, 0);
});
test('null post-dig coal stock retains unknown evidence', () => {
  const o = fixture(), m = {}, a = policy(o, m).act; receipt(o, a); o.items['minecraft:coal'] = null;
  assert.equal(policy(o, m).evidence.unknown, true); assert.equal(m.gained, 0);
});
