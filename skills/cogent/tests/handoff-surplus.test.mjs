import test from 'node:test';
import assert from 'node:assert/strict';
import { policy, retire } from '../handoff-surplus.js';
import { contract } from '../schema.mjs';
import { expandSchema } from './fixture.mjs';
const stack = (item, count, components = {}) => ({ item: `minecraft:${item}`, count, components });
function fixture() {
  return { app: 'fixture', body: 'h_fixture', expectedOwner: 'p_owner', world: 'world-a', now: 1000, observedAt: 1000,
    owner: { player: 'p_owner', online: true, pos: { x: 2, y: 64, z: 0 }, stop_epoch: 's1', presence_epoch: 'p1' },
    own: { pos: { x: 0, y: 64, z: 0 } }, claim: { min: { x: -8, y: 60, z: -8 }, max: { x: 8, y: 80, z: 8 } },
    registry: { apps: [{ app: { id: 'fixture' }, connected: true, unchecked: [], actuators: [{ name: 'fixture_give', args: expandSchema(contract('ops/mc.give.json'), 'ops/mc.give.json') }] }] },
    bodyTask: null, truncated: false, task: { id: 'handoff', params: { item: 'minecraft:dirt', reserve: 10, count: 6 } },
    handoff: { session: 'session1', custodyRevision: 'custody1', claimRevision: 'claim1', bodyRevision: 'body1',
      ownerWorld: 'world-a', inventoryAt: 1000, inventory: [stack('dirt', 20), stack('stone', 3, { name: 'kept' })],
      reachable: true, reachAt: 1000, giveName: 'fixture_give' } };
}
function after(obs, mem, given = 6) {
  const next = structuredClone(obs);
  next.now++; next.observedAt++; next.handoff.inventoryAt++; next.handoff.reachAt++;
  next.handoff.inventory[0].count -= given;
  next.act = { tag: mem.pending.tag, status: 'done', code: 'given', note: '', evidence: { item: 'minecraft:dirt', given } };
  return next;
}
test('exact-count fixture: one canonical give, explicit reserve and all component totals conserved', () => {
  const obs = fixture(), mem = {}, before = structuredClone(obs);
  const out = policy(obs, mem);
  assert.deepEqual(out.act, { op: 'mc.give', tag: 'handoff:give', payload: { body: 'h_fixture', deadline_s: 10, args: { item: 'minecraft:dirt', count: 6 } } });
  assert.deepEqual(obs, before);
  assert.deepEqual(policy(obs, mem), {}); // waiting is never another dispatch
  const post = after(obs, mem), done = policy(post, mem);
  assert.equal(done.done, true); assert.equal(done.evidence.given, 6); assert.equal(done.evidence.reserve, 14);
  assert.equal(post.handoff.inventory[0].count + done.evidence.given, 20);
  assert.deepEqual(post.handoff.inventory[1], before.handoff.inventory[1]);
  assert.deepEqual(policy(post, mem), done); // duplicate result cannot dispatch
});
test('requested count is bounded by the actual surplus, never the reserve', () => {
  const obs = fixture(); obs.task.params.reserve = 18;
  const mem = {}; assert.equal(policy(obs, mem).act.payload.args.count, 2);
  assert.equal(policy(after(obs, mem, 2), mem).done, true);
});
for (const [name, mutate] of [
  ['no surplus', o => { o.task.params.reserve = 20; }],
  ['below reserve', o => { o.task.params.reserve = 21; }],
  ['missing reserve', o => { delete o.task.params.reserve; }],
  ['text reserve', o => { o.task.params.reserve = 'keep ten'; }],
  ['unbounded count', o => { o.task.params.count = 65; }],
  ['zero count', o => { o.task.params.count = 0; }],
  ['named identity request', o => { o.task.params.name = 'dirt'; }],
  ['unsupported give', o => { o.registry.apps[0].actuators = []; }],
  ['stale inventory', o => { o.handoff.inventoryAt = 0; }],
  ['stale observation', o => { o.now = 2001; }],
  ['future inventory', o => { o.handoff.inventoryAt = 1001; }],
  ['foreign owner', o => { o.owner.player = 'p_other'; }],
  ['owner offline', o => { o.owner.online = false; }],
  ['world mismatch', o => { o.handoff.ownerWorld = 'world-b'; }],
  ['unknown world', o => { delete o.world; }],
  ['unknown custody', o => { delete o.handoff.custodyRevision; }],
  ['unknown presence', o => { delete o.owner.presence_epoch; }],
  ['unknown claim', o => { delete o.claim; }],
  ['owner outside claim', o => { o.claim.max.x = 1; }],
  ['unknown reach', o => { delete o.handoff.reachable; }],
  ['stale reach', o => { o.handoff.reachAt--; }],
  ['out of reach', o => { o.owner.pos.x = 5; }],
  ['body busy', o => { o.bodyTask = 'other'; }],
  ['truncated inventory', o => { o.truncated = true; }],
  ['lossy canonical inventory', o => { delete o.handoff.inventory[0].components; }],
  ['named target stack', o => { o.handoff.inventory[0].components = { name: 'special' }; }],
  ['mixed target stacks', o => { o.handoff.inventory.push(stack('dirt', 2, { enchantments: ['x'] })); }],
  ['invalid count', o => { o.handoff.inventory[0].count = 0; }],
]) test(`refuses ${name} before a give`, () => {
  const o = fixture(); mutate(o); const mem = {}, out = policy(o, mem);
  assert.ok(out.failed, JSON.stringify(out)); assert.equal(out.act, undefined); assert.equal(mem.pending, undefined);
});
for (const [name, mutate] of [
  ['partial done', o => { o.act.evidence.given = 3; }],
  ['partial failure', o => { o.act.status = 'failed'; o.act.code = 'inventory_full'; o.act.evidence.given = 3; }],
  ['failed receipt', o => { o.act.status = 'failed'; o.act.code = 'inventory_full'; o.act.evidence = {}; }],
  ['wrong item', o => { o.act.evidence.item = 'minecraft:stone'; }],
  ['wrong action', o => { o.act.tag = 'old:give'; }],
  ['missing count', o => { delete o.act.evidence.given; }],
  ['receipt only', o => { o.handoff.inventory[0].count = 20; }],
  ['unrelated component loss', o => { o.handoff.inventory[1].components = {}; }],
  ['unrelated count loss', o => { o.handoff.inventory[1].count--; }],
  ['excess decrement', o => { o.handoff.inventory[0].count--; }],
  ['old post observation', o => { o.observedAt--; o.handoff.inventoryAt--; o.handoff.reachAt--; }],
  ['Stop epoch', o => { o.owner.stop_epoch = 's2'; }],
  ['presence ABA', o => { o.owner.presence_epoch = 'p2'; }],
  ['body ABA', o => { o.handoff.bodyRevision = 'body2'; }],
  ['custody ABA', o => { o.handoff.custodyRevision = 'custody2'; }],
  ['claim revision', o => { o.handoff.claimRevision = 'claim2'; }],
  ['session replacement', o => { o.handoff.session = 'session2'; }],
  ['task replacement', o => { o.task.id = 'different'; }],
  ['capability loss', o => { o.registry.apps[0].actuators = []; }],
  ['mapping replacement', o => { o.handoff.giveName = 'other_give'; }],
  ['offline after give', o => { o.owner.online = false; }],
  ['request replacement', o => { o.task.params.reserve = 0; }],
]) test(`${name} latches unknown and never retries`, () => {
  const obs = fixture(), mem = {}; policy(obs, mem); const post = after(obs, mem); mutate(post);
  const result = policy(post, mem); assert.ok(result.failed, JSON.stringify(result)); assert.equal(result.unknown, true);
  assert.deepEqual(policy(after(obs, mem), mem), result); assert.equal(result.act, undefined);
});
test('uncertain missing receipt expires and late exact evidence cannot complete', () => {
  const obs = fixture(), mem = {}; policy(obs, mem);
  const later = structuredClone(obs); later.now = 11001; later.observedAt = 11001;
  later.handoff.inventoryAt = 11001; later.handoff.reachAt = 11001;
  const out = policy(later, mem); assert.equal(out.unknown, true); assert.match(out.failed, /deadline/);
  assert.deepEqual(policy(after(obs, mem), mem), out);
});
test('pending Stop retires before its receipt; late and duplicate give cannot revive', () => {
  const obs = fixture(), mem = {}; policy(obs, mem);
  const stopped = retire(mem, 'pending_stop'); assert.equal(stopped.unknown, true);
  assert.deepEqual(policy(after(obs, mem), mem), stopped);
  assert.deepEqual(policy(after(obs, mem), mem), stopped);
});
