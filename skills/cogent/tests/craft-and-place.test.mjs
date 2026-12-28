// Offline canonical runner/IO proof only; no Paper or production qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CraftAndPlaceRunner } from '../craft-and-place.js';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';
const block = 'minecraft:crafting_table', target = { x: 1, y: 64, z: 0 };
class Aide extends SurvivalAide {
  constructor() {
    super(); this.items = { 'minecraft:oak_planks': 4 }; this.blocks.clear();
    this.blocks.set('1,64,0', 'minecraft:air'); this.blocks.set('1,63,0', 'minecraft:stone');
    this.owner = { player: fullConfig.owner, online: true, stop_epoch: 's1', presence_epoch: 'p1' };
    this.claim = { min: { x: -5, y: 60, z: -5 }, max: { x: 5, y: 70, z: 5 } };
  }
  state() {
    const s = super.state(); s.at = this.at ?? Date.now(); s.data.owner = { ...this.owner };
    if (this.claim !== undefined) s.data.claim = this.claim;
    s.data.truncated = this.truncated ?? false;
    return s;
  }
  async act(name, payload, app) {
    const r = await super.act(name, payload, app);
    this.after?.(name, r); return this.receipt ? this.receipt(name, r) : r;
  }
  acts() { return this.calls.filter(c => c.method === 'act'); }
}
const runner = (io, options = {}) => new CraftAndPlaceRunner({ io, config: fullConfig,
  task: { id: 'single', skill: 'craft-and-place', params: { block, ...target } }, ...options });
async function finish(r) {
  for (let i = 0; i < 10 && r.state.status === 'running'; i++) await r.tick();
  assert.notEqual(r.state.status, 'running'); return r.result();
}
test('craft, fresh output inventory, one canonical place, fresh target confirmation', async () => {
  const io = new Aide(), r = runner(io); const result = await finish(r);
  assert.equal(result.done, true, JSON.stringify(result));
  assert.deepEqual(io.acts().map(c => [c.name, c.payload.args]), [
    ['fixture_craft', { item: block, count: 1 }], ['fixture_place', { block, ...target }],
  ]);
  const calls = io.calls, craft = calls.findIndex(c => c.name === 'fixture_craft'), place = calls.findIndex(c => c.name === 'fixture_place');
  assert.ok(calls.slice(craft + 1, place).some(c => c.name === 'fixture_query' && c.payload.args.what === 'inventory'));
  assert.ok(calls.slice(place + 1).some(c => c.name === 'fixture_query' && c.payload.args.what === 'nearest_blocks'));
  assert.equal(io.blocks.get('1,64,0'), block); assert.equal(io.items[block], 0);
  assert.equal(result.evidence.outcome, 'unverified'); // no host/Paper qualification claimed
  await r.tick(); assert.equal(io.acts().length, 2);
});
test('carried stock bypasses absent crafting capability', async () => {
  const io = new Aide(); io.items = { [block]: 1 };
  io.reg.apps[0].actuators = io.reg.apps[0].actuators.filter(a => a.name !== 'fixture_craft');
  assert.equal((await finish(runner(io))).done, true);
  assert.deepEqual(io.acts().map(c => c.name), ['fixture_place']);
});
for (const [label, change, error] of [
  ['unknown', io => io.blocks.delete('1,64,0'), /unsafe_target/],
  ['occupied', io => io.blocks.set('1,64,0', block), /unsafe_target/],
  ['support unknown', io => io.blocks.delete('1,63,0'), /unsupported_target/],
  ['support air', io => io.blocks.set('1,63,0', 'minecraft:air'), /unsupported_target/],
  ['foreign', io => { io.claim.min.x = 2; }, /not_in_claim/],
  ['claim unknown', io => { io.claim = undefined; }, /not_in_claim/],
  ['owner foreign', io => { io.owner.player = 'p_other'; }, /custody_changed/],
  ['offline', io => { io.owner.online = false; }, /custody_changed/],
  ['truncated', io => { io.truncated = true; }, /stale_observation/],
  ['stale', io => { io.at = Date.now() - 10000; }, /stale_observation/],
  ['unreachable', io => { io.position.x = -5; }, /out_of_reach/],
]) test(`refuses ${label} before any mutation`, async () => {
  const io = new Aide(); change(io);
  assert.match((await finish(runner(io))).failed, error); assert.equal(io.acts().length, 0);
});
test('canonical craft receipt without inventory stock never permits place', async () => {
  const io = new Aide(); io.after = name => { if (name === 'fixture_craft') io.items[block] = 0; };
  assert.match((await finish(runner(io))).failed, /receipt without carried output/);
  assert.deepEqual(io.acts().map(c => c.name), ['fixture_craft']);
});
test('place receipt without fresh target is not completion', async () => {
  const io = new Aide(); io.after = name => { if (name === 'fixture_place') io.blocks.delete('1,64,0'); };
  assert.match((await finish(runner(io))).failed, /unconfirmed_target/); assert.equal(io.acts().length, 2);
});
for (const [label, change] of [
  ['Stop', io => { io.owner.stop_epoch = 's2'; }],
  ['presence', io => { io.owner.presence_epoch = 'p2'; }],
  ['occupied', io => { io.blocks.set('1,64,0', 'minecraft:dirt'); }],
  ['capability', io => { io.reg.apps[0].actuators = []; }],
]) test(`${label} after craft fences placement`, async () => {
  const io = new Aide(); io.after = name => { if (name === 'fixture_craft') change(io); };
  const r = runner(io); assert.equal((await finish(r)).done, false);
  await r.tick(); assert.deepEqual(io.acts().map(c => c.name), ['fixture_craft']);
});
for (const kind of ['craft', 'place']) {
  for (const [label, change] of [
    ['Stop', io => { io.owner.stop_epoch = 's2'; }],
    ['stock', io => { io.items[block] = 0; }],
    ['capability', io => { io.reg.apps[0].actuators = []; }],
    ['target', io => { io.blocks.set('1,64,0', block); }],
  ].filter(([label]) => kind !== 'craft' || label !== 'stock')) test(`${label} during ${kind} checkpoint fences dispatch`, async () => {
    const io = new Aide(); if (kind === 'place') io.items[block] = 1;
    const r = runner(io, { save: async s => { if (s.status === 'in_flight') change(io); } });
    assert.equal((await finish(r)).unknown, true); assert.equal(io.acts().length, 0);
  });
  test(`${kind} lost receipt or interrupted checkpoint cannot replay`, async () => {
    const io = new Aide(); if (kind === 'place') io.items[block] = 1;
    let saved;
    const r = runner(io, { save: async s => { if (s.status === 'in_flight') saved = structuredClone(s); } });
    io.failures.push(Error('lost receipt'));
    assert.equal((await finish(r)).unknown, true);
    assert.equal((await runner(io, { snapshot: saved }).tick()).unknown, true);
    assert.equal(io.acts().length, 1);
  });
}
test('unsupported/extra/incomplete parameters refuse without registry edits', () => {
  const io = new Aide();
  for (const params of [{ block: 'minecraft:torch', ...target }, { block, ...target, face: 'top' }, { block }]) {
    assert.throws(() => runner(io, { task: { id: 'bad', skill: 'craft-and-place', params } }));
  }
});
for (const window of ['query', 'registry']) test(`Stop during final ${window} fences dispatch`, async () => {
  const io = new Aide(); io.items[block] = 1;
  let r, triggered = false;
  const pull = io.pull.bind(io), registry = io.registry.bind(io);
  io.pull = async (name, payload, app) => {
    const result = await pull(name, payload, app);
    if (window === 'query' && r?.state.status === 'in_flight' && payload.args?.what === 'entities') {
      triggered = true; io.owner.stop_epoch = 'stopped';
    }
    return result;
  };
  io.registry = async () => {
    const result = await registry();
    if (window === 'registry' && r?.state.status === 'in_flight') { triggered = true; io.owner.stop_epoch = 'stopped'; }
    return result;
  };
  r = runner(io);
  assert.equal((await finish(r)).unknown, true); assert.equal(triggered, true);
  assert.equal(io.acts().length, 0);
});
test('failed craft is terminal; no gathering or recursive fallback', async () => {
  const io = new Aide(); io.items = {};
  const r = runner(io); assert.match((await finish(r)).failed, /missing_materials/);
  await r.tick(); assert.deepEqual(io.acts().map(c => c.name), ['fixture_craft']);
});
