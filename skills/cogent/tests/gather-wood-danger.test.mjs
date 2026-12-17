// Synthetic runner IO only: these tests do not qualify live Paper behavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftRunner } from '../runner.mjs';
import { FixtureAide, config } from './fixture.mjs';

class WoodAide extends FixtureAide {
  state() {
    const s = super.state();
    s.data.hp = this.hp ?? 20;
    if (this.mob) s.data.entities.push({ kind: this.mob, pos: { x: 1, y: 64, z: 0 } });
    return s;
  }
}
const hazards = [
  ['hp4', io => { io.hp = 4; }, /hurt/],
  ['hostile', io => { io.mob = 'minecraft:zombie'; }, /hostile close/],
  ...['water', 'lava', 'fire', 'magma_block'].map(b => [b, io => { io.blocks.set('1,64,0', `minecraft:${b}`); }, /liquid or fire/]),
];
const acts = io => io.calls.filter(c => c.method === 'act');
const make = (io, params = { count: 4 }, snapshot) => new MinecraftRunner({ io, config, task: { id: 'wood-danger', skill: 'gather-wood', params }, ...(snapshot ? { snapshot } : {}) });
const refusal = { status: 'failed', code: 'no_path', note: '', evidence: {} };
async function finish(r) {
  for (let n = 0; n < 12 && r.state.status === 'running'; n++) await r.tick();
  assert.notEqual(r.state.status, 'running');
  return r.state.status;
}

for (const [name, hazard, reason] of hazards) {
  test(`${name}: refuses initial collect`, async () => {
    const io = new WoodAide(); hazard(io);
    const r = make(io);
    assert.equal(await finish(r), 'failed');
    assert.match(r.state.error, reason);
    assert.equal(acts(io).length, 0);
  });
  test(`${name}: consumes failed collect then fences fallback goto`, async () => {
    const io = new WoodAide(); io.failures.push(refusal);
    const r = make(io);
    await r.tick();
    assert.ok(r.state.mem.work._tag);
    hazard(io);
    await r.tick();
    assert.equal(r.state.mem.work._tag, undefined);
    assert.ok(r.state.mem.mv);
    assert.equal(await finish(r), 'failed');
    assert.match(r.state.error, reason);
    assert.deepEqual(acts(io).map(c => c.name), [config.operations['mc.collect']]);
    await r.tick();
    assert.equal(acts(io).length, 1);
  });
}

for (const mob of [null, 'minecraft:cow']) test(`safe/${mob ?? 'no mob'}: collects normally`, async () => {
  const io = new WoodAide(); io.mob = mob;
  const r = make(io);
  assert.equal(await finish(r), 'done');
  assert.deepEqual(acts(io).map(c => c.name), [config.operations['mc.collect']]);
  assert.equal(r.state.mem.work._tag, undefined);
});
test('safe fallback retains one goto and a fresh collect', async () => {
  const io = new WoodAide(); io.failures.push(refusal);
  const r = make(io);
  assert.equal(await finish(r), 'done');
  assert.deepEqual(acts(io).map(c => c.name), ['mc.collect', 'mc.goto', 'mc.collect'].map(op => config.operations[op]));
});
for (const [name, hazard] of hazards) test(`${name}: completed stock stays done without effects`, async () => {
  const io = new WoodAide(); hazard(io);
  const r = make(io, { total: 2 });
  assert.equal(await finish(r), 'done');
  assert.equal(acts(io).length, 0);
});
for (const [name, hazard] of hazards) test(`${name}: successful collect receipt is consumed exactly once`, async () => {
  const io = new WoodAide(), r = make(io);
  await r.tick(); hazard(io);
  assert.ok(r.state.mem.work._tag);
  assert.equal(await finish(r), 'done');
  assert.equal(r.state.mem.work._tag, undefined);
  await r.tick();
  const restored = make(io, { count: 4 }, r.state); await restored.tick();
  assert.equal(acts(io).length, 1);
});
test('partial successful collect under danger consumes receipt before refusing more work', async () => {
  const io = new WoodAide();
  io.blocks = new Map([['3,64,0', 'minecraft:oak_log']]);
  const r = make(io); await r.tick(); io.hp = 4;
  await r.tick();
  assert.equal(r.state.mem.work._tag, undefined);
  assert.equal(r.state.status, 'running');
  assert.equal(await finish(r), 'failed');
  assert.match(r.state.error, /hurt/);
  assert.equal(acts(io).length, 1);
});
for (const stock of [false, true]) test(`pending goto consumed under danger (stock complete=${stock})`, async () => {
  const io = new WoodAide(); io.failures.push(refusal);
  const r = make(io);
  await r.tick(); await r.tick(); await r.tick();
  assert.ok(r.state.mem.mv._tag);
  io.hp = 4;
  if (stock) io.items['minecraft:oak_log'] = 6;
  await r.tick();
  assert.equal(r.state.mem.mv, null);
  assert.equal(r.state.mem.moved, true);
  assert.equal(await finish(r), stock ? 'done' : 'failed');
  assert.equal(acts(io).length, 2);
});
for (const op of ['collect', 'goto']) test(`unknown ${op} outcome never replays, including restart under danger`, async () => {
  const io = new WoodAide(), r = make(io);
  if (op === 'goto') {
    io.failures.push(refusal);
    await r.tick(); await r.tick();
  }
  io.failures.push(new Error('lost terminal receipt'));
  assert.equal((await r.tick()).status, 'outcome_unknown');
  const sent = acts(io).length;
  io.hp = 4;
  await r.tick();
  const restored = make(io, { count: 4 }, r.state);
  assert.equal((await restored.tick()).status, 'outcome_unknown');
  assert.equal(acts(io).length, sent);
});
