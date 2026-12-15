import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureAide, config } from './fixture.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { policy } from '../navigate-waypoints.js';
const points = [{ x: 12, y: 64, z: 0 }, { x: 16, y: 64, z: 0 }];
const acts = io => io.calls.filter(c => c.method === 'act');
function setup(params = { world: 'world-a', waypoints: points }, options = {}) {
  const io = new FixtureAide(), state = io.state.bind(io);
  io.world = 'world-a';
  io.owner = { player: config.owner, online: true, stop_epoch: 'stop-a', presence_epoch: 'presence-a' };
  io.claim = { min: { x: -20, y: 60, z: -20 }, max: { x: 100, y: 80, z: 20 } };
  io.state = () => { const s = state(); s.at = io.at ?? Date.now(); s.seq = io.sequence ?? s.seq; s.data.owner = { ...io.owner }; s.data.claim = io.claim; return s; };
  io.observeWorld = async () => io.world;
  const r = new MinecraftRunner({ io, config: structuredClone(config), task: { id: 'nav', skill: 'navigate-waypoints', params: structuredClone(params) }, ...options });
  const finish = async () => { for (let n = 0; n < 40; n++) { const result = await r.tick(); if (result.status !== 'running') return result; } throw Error('did not terminate'); };
  return { io, r, finish };
}
test('ordered waypoints dispatch once each and finish only after final fresh arrival', async () => {
  const s = setup();
  assert.equal((await s.r.tick()).done, false);
  assert.deepEqual(acts(s.io).map(c => c.payload.args), [{ ...points[0], r: 1 }]);
  assert.equal((await s.r.tick()).done, false);
  assert.deepEqual(acts(s.io).map(c => c.payload.args), points.map(p => ({ ...p, r: 1 })));
  assert.equal((await s.r.tick()).done, true);
  assert.equal(s.r.result().evidence.outcome, 'unverified');
  await s.r.tick(); assert.equal(acts(s.io).length, 2);
});
test('32 destinations is supported, without discovery or worksite writes', async () => {
  const waypoints = Array.from({ length: 32 }, (_, i) => ({ x: 30 + i, y: 64, z: 0 }));
  const s = setup({ world: 'world-a', waypoints });
  assert.equal((await s.finish()).done, true); assert.equal(acts(s.io).length, 32);
  assert.deepEqual(s.r.worksites, {});
});
for (const params of [{}, { waypoints: points }, { world: 'world-a', waypoints: [] },
  { world: 'world-a', waypoints: Array(33).fill(points[0]) },
  { world: 'world-a', waypoints: [{ x: 1, z: 1 }] },
  { world: 'world-a', waypoints: [{ ...points[0], world: 'foreign' }] },
  { world: 'world-a', waypoints: [{ ...points[0], x: 1.5 }] },
  { world: 'world-a', waypoints: [{ ...points[0], y: NaN }] },
]) test(`malformed list rejected before any action: ${JSON.stringify(params)}`, () => {
  assert.throws(() => setup(params));
});
for (const [label, change] of [
  ['Stop', s => s.io.owner.stop_epoch = 'stop-b'],
  ['presence ABA', s => s.io.owner.presence_epoch = 'presence-b'],
  ['offline', s => s.io.owner.online = false],
  ['foreign owner', s => s.io.owner.player = 'p_other'],
  ['world', s => s.io.world = 'world-b'],
  ['missing world', s => delete s.io.observeWorld],
  ['claim changed', s => s.io.claim.max.x = 90],
  ['claim lost', s => s.io.claim = undefined],
  ['stale state', s => s.io.at = Date.now() - 10000],
  ['future state', s => s.io.at = Date.now() + 10000],
  ['list changed', s => s.r.task.params.waypoints.reverse()],
  ['occupied next target', s => s.io.blocks.set('16,64,0', 'minecraft:stone')],
]) test(`${label} between legs terminates without dispatch or replay`, async () => {
  const s = setup(); await s.r.tick(); change(s);
  const result = await s.finish(); assert.equal(result.done, false); assert.ok(result.failed || result.unknown, JSON.stringify(result));
  await s.r.tick(); assert.equal(acts(s.io).length, 1);
});
test('foreign world and out-of-claim lists refuse before dispatch', async () => {
  for (const params of [{ world: 'world-b', waypoints: points }, { world: 'world-a', waypoints: [{ x: 101, y: 64, z: 0 }] }]) {
    const s = setup(params); assert.ok((await s.finish()).failed); assert.equal(acts(s.io).length, 0);
  }
});
for (const [label, mutate] of [
  ['missing', s => s.r.state.last = null],
  ['foreign', s => s.r.state.last.tag = 'foreign'],
  ['duplicate', s => s.r.state.last.tag = 'already-used'],
  ['late', s => s.r.state.mem.pending.deadline = Date.now() - 1],
  ['stale sequence', s => s.io.sequence = s.r.state.mem.pending.sequence],
  ['regressed time', s => s.io.at = s.r.state.mem.pending.at - 1],
  ['wrong arrival', s => s.io.position = { x: 0, y: 64, z: 0 }],
]) test(`${label} receipt/arrival never advances`, async () => {
  const s = setup(); await s.r.tick(); mutate(s);
  assert.ok((await s.finish()).failed); await s.r.tick(); assert.equal(acts(s.io).length, 1);
});
test('failed and lost receipts terminate; restarting in-flight never replays', async () => {
  for (const failure of [Error('lost receipt'), { status: 'failed', code: 'no_path', note: 'blocked', evidence: {} }]) {
    const s = setup(); s.io.failures.push(failure);
    const result = await s.finish(); assert.ok(result.failed || result.unknown);
    await s.r.tick(); assert.equal(acts(s.io).length, 1);
  }
  const s = setup(); await s.r.tick(); const snapshot = structuredClone(s.r.state); snapshot.status = 'in_flight';
  const resumed = new MinecraftRunner({ io: s.io, config, task: s.r.task, snapshot });
  assert.equal((await resumed.tick()).unknown, true); assert.equal(acts(s.io).length, 1);
});
for (const label of ['Stop', 'world', 'claim', 'targets', 'capability']) test(`${label} during checkpoint fences final admission`, async () => {
  let s;
  s = setup(undefined, { save: async state => {
    if (state.status !== 'in_flight') return;
    if (label === 'Stop') s.io.owner.stop_epoch = 'stop-b';
    if (label === 'world') s.io.world = 'world-b';
    if (label === 'claim') s.io.claim.max.x = 90;
    if (label === 'targets') s.r.task.params.waypoints.reverse();
    if (label === 'capability') s.io.reg.apps[0].actuators = [];
  } });
  assert.equal((await s.finish()).unknown, true); assert.equal(acts(s.io).length, 0);
});
for (const [label, revoke] of [
  ['Stop', s => s.io.owner.stop_epoch = 'stop-b'],
  ['world', s => s.io.world = 'world-b'],
  ['claim', s => s.io.claim.max.x = 90],
  ['targets', s => s.r.task.params.waypoints.reverse()],
]) test(`${label} during the last registry lookup fences dispatch without replay`, async () => {
  const s = setup(), registry = s.io.registry.bind(s.io);
  let changed = false, reads = 0;
  s.io.registry = async (...args) => {
    // The post-checkpoint registration refresh must precede final admission.
    if (s.r.state.status === 'in_flight' && ++reads === (label === 'world' ? 1 : 3) && !changed) {
      changed = true; revoke(s);
    }
    return registry(...args);
  };
  const result = await s.finish();
  assert.equal(changed, true);
  assert.equal(result.unknown, true, JSON.stringify(result));
  await s.r.tick(); assert.equal(acts(s.io).length, 0);
});
test('Stop during authoritative world read is terminal', async () => {
  const s = setup(); s.io.observeWorld = async () => { s.io.owner.stop_epoch = 'stop-b'; return s.io.world; };
  assert.ok((await s.finish()).failed); assert.equal(acts(s.io).length, 0);
});
test('duplicate consumed tag cannot satisfy second leg', async () => {
  const s = setup(); await s.r.tick(); const first = structuredClone(s.r.state.last);
  await s.r.tick(); s.r.state.last = first;
  assert.match((await s.finish()).failed, /uncertain_receipt/); assert.equal(acts(s.io).length, 2);
});
test('policy failure latches even if a late valid receipt appears', async () => {
  const s = setup(); await s.r.tick(); const obs = await s.r.observeRoute();
  const mem = structuredClone(s.r.state.mem); obs.act = null;
  assert.match(policy(obs, mem).failed, /uncertain_receipt/);
  obs.act = s.r.state.last; assert.match(policy(obs, mem).failed, /uncertain_receipt/);
});
