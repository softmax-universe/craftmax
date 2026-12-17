import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftRunner } from '../runner.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';

const tools = ['pickaxe', 'axe', 'sword'];
const acts = io => io.calls.filter(c => c.method === 'act');
const mob = kind => ({ kind: `minecraft:${kind}`, pos: { x: 2, y: 64, z: 0 } });
const hazards = {
  hurt: io => { io.hp = 4; },
  hostile: io => { io.mobs = [mob('zombie')]; },
  ...Object.fromEntries(['water', 'lava', 'fire', 'magma_block'].map(block => [block, io => { io.blocks.set('2,64,0', `minecraft:${block}`); }])),
};
function runner(io, params = { tier: 'stone' }, options = {}) {
  return new MinecraftRunner({ io, config: fullConfig, task: { id: 'danger-tools', skill: 'craft-tools', params }, ...options });
}
async function finish(r) {
  for (let i = 0; i < 100; i++) {
    const result = await r.tick();
    if (result.status !== 'running') return result;
  }
  assert.fail('craft-tools did not terminate');
}

for (const [name, apply] of Object.entries(hazards)) {
  for (const stage of ['craft', 'collect']) test(`${name} blocks new ${stage} before effects`, async () => {
    const io = new SurvivalAide();
    if (stage === 'collect') {
      io.items = { 'minecraft:wooden_pickaxe': 1, 'minecraft:stick': 16 };
    }
    apply(io);
    const r = runner(io);
    assert.equal((await r.tick()).status, 'failed');
    assert.equal(acts(io).length, 0);
    assert.equal(r.state.mem.a, undefined);
  });
  test(`${name} does not turn completed stock into failure`, async () => {
    const io = new SurvivalAide();
    for (const tool of tools) io.items[`minecraft:stone_${tool}`] = 1;
    apply(io);
    assert.equal((await finish(runner(io))).status, 'done');
    assert.equal(acts(io).length, 0);
  });
}

test('safe stone tools and nearby passive animals complete via MinecraftRunner', async () => {
  for (const kind of [null, 'cow', 'pig', 'sheep']) {
    const io = new SurvivalAide();
    if (kind) io.mobs = [mob(kind)];
    assert.equal((await finish(runner(io))).status, 'done');
    for (const tool of tools) assert.equal(io.items[`minecraft:stone_${tool}`], 1);
    assert.equal(acts(io).length, 3);
  }
});

test('safe stone tools collect prerequisites before crafting', async () => {
  const io = new SurvivalAide();
  io.items = { 'minecraft:wooden_pickaxe': 1, 'minecraft:stick': 16, 'minecraft:crafting_table': 1 };
  assert.equal((await finish(runner(io))).status, 'done');
  assert.equal(acts(io)[0].name, 'fixture_collect');
  for (const tool of tools) assert.equal(io.items[`minecraft:stone_${tool}`], 1);
});

test('danger after an issued craft consumes its receipt before blocking the next action', async () => {
  const io = new SurvivalAide(), r = runner(io);
  assert.equal((await r.tick()).status, 'running');
  const tag = r.state.mem.a._tag;
  assert.equal(r.state.last.tag, tag);
  assert.equal(acts(io).length, 1);
  hazards.hurt(io); hazards.hostile(io);
  assert.equal((await r.tick()).status, 'running');
  assert.equal(r.state.mem.a._tag, undefined);
  assert.equal(r.state.mem.a.spec, undefined);
  assert.equal(r.state.last.tag, tag);
  assert.equal((await r.tick()).status, 'failed');
  assert.equal(acts(io).length, 1);
  assert.equal(io.items['minecraft:stone_pickaxe'], 1);
});

test('final receipt is consumed even when danger appears alongside completed stock', async () => {
  const io = new SurvivalAide(), r = runner(io, { tier: 'stone', kinds: ['pickaxe'] });
  await r.tick(); hazards.hurt(io);
  assert.equal((await r.tick()).status, 'running');
  assert.equal(r.state.mem.a._tag, undefined);
  assert.equal((await r.tick()).status, 'done');
  assert.equal(acts(io).length, 1);
});

test('known rejection wins over danger during receipt consumption', async () => {
  const io = new SurvivalAide(), r = runner(io);
  io.failures.push({ status: 'rejected', code: 'missing_materials', note: 'fixture rejection', evidence: {} });
  await r.tick(); hazards.hostile(io);
  const result = await r.tick();
  assert.equal(result.status, 'failed');
  assert.match(result.failed, /missing_materials: fixture rejection/);
  assert.equal(r.state.mem.a._tag, undefined);
  assert.equal(acts(io).length, 1);
});

test('uncertain craft retains runner custody and never replays after danger or restart', async () => {
  const io = new SurvivalAide(), r = runner(io);
  io.failures.push(new Error('lost terminal receipt'));
  assert.equal((await r.tick()).status, 'outcome_unknown');
  const intent = structuredClone(r.state.intent), tag = r.state.mem.a._tag;
  hazards.hurt(io); hazards.hostile(io);
  assert.equal((await r.tick()).status, 'outcome_unknown');
  const restored = runner(io, r.task.params, { snapshot: r.state });
  assert.equal((await restored.tick()).status, 'outcome_unknown');
  assert.deepEqual(restored.state.intent, intent);
  assert.equal(restored.state.mem.a._tag, tag);
  assert.equal(acts(io).length, 1);
});
