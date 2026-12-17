import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureAide, config, source, destination, finish, shelterSite } from './fixture.mjs';
import { MinecraftRunner } from '../runner.mjs';
const build = { x: 4, y: 64, z: 4 };
const haul = { source, destination, item: 'minecraft:oak_log', count: 8 };
const acts = io => io.calls.filter(c => c.method === 'act');

for (const offset of [0, 1]) test(`haul refuses aliased inventory endpoints at distance ${offset} before effects`, async () => {
  const io = new FixtureAide(), destination = { ...source, x: source.x + offset };
  io.chests.set(`${destination.x},${destination.y},${destination.z}`, io.chests.get('2,64,0'));
  io.blocks.set(`${destination.x},${destination.y},${destination.z}`, 'minecraft:chest');
  const { result } = await finish('haul', { ...haul, destination }, io);
  assert.match(result.failed, /share one inventory/);
  assert.equal(result.evidence.outcome, 'failed');
  assert.equal(acts(io).length, 0);
  assert.equal(io.chests.get('2,64,0')[haul.item], 80);
});

for (const skill of ['build-shelter', 'haul']) test(`${skill}: fresh world proof is saved with the terminal checkpoint`, async () => {
  const saved = [];
  const { result, runner } = await finish(skill, skill === 'haul' ? haul : build, skill === 'haul' ? new FixtureAide() : shelterSite(new FixtureAide()), { save: async state => saved.push(state) });
  assert.equal(result.done, true);
  assert.equal(saved.at(-1).evidence.outcome, 'verified');
  assert.equal(saved.at(-1).evidence.skill, skill);
  const restored = new MinecraftRunner({ io: new FixtureAide(), config, task: runner.task, snapshot: saved.at(-1) });
  assert.equal((await restored.tick()).done, true);
  assert.deepEqual(restored.state.evidence, saved.at(-1).evidence);
});

for (const fault of ['wrong', 'missing', 'conflicting']) test(`build refuses ${fault} final cells despite a successful receipt`, async () => {
  const io = shelterSite(new FixtureAide()), act = io.act.bind(io);
  io.act = async (...args) => {
    const result = await act(...args);
    if (args[0] === 'fixture_blueprint') {
      if (fault === 'missing') io.blocks.delete('4,64,4');
      else if (fault === 'wrong') io.blocks.set('4,64,4', 'minecraft:stone');
      else { const state = io.state.bind(io); io.state = () => { const s = state(); s.data.scan.push({ pos: build, block: 'minecraft:stone' }); return s; }; }
    }
    return result;
  };
  const { result, runner } = await finish('build-shelter', build, io);
  assert.equal(result.done, false);
  assert.match(result.failed, /verification failed/);
  assert.equal(runner.state.evidence.outcome, 'failed');
  assert.equal(acts(io).filter(c => c.name === 'fixture_blueprint').length, 1);
});

test('a query cannot hide conflicting final state-near evidence', async () => {
  const io = shelterSite(new FixtureAide()), state = io.state.bind(io);
  io.state = () => {
    const result = state();
    if (io.blocks.get('4,64,4') === 'minecraft:dirt') result.data.near.find(b => b.pos.x === 4 && b.pos.y === 64 && b.pos.z === 4).block = 'minecraft:stone';
    return result;
  };
  const { result } = await finish('build-shelter', build, io);
  assert.match(result.failed, /conflicting block observations/);
  assert.equal(result.evidence.outcome, 'failed');
});

test('preexisting chest stock cannot substitute for the requested delivery', async () => {
  const io = new FixtureAide(), act = io.act.bind(io);
  io.chests.get('10,64,0')['minecraft:oak_log'] = 32;
  io.act = async (...args) => {
    const result = await act(...args);
    if (args[0] === 'fixture_store') io.chests.get('10,64,0')['minecraft:oak_log'] -= result.evidence.count;
    return result;
  };
  const { result, runner } = await finish('haul', haul, io);
  assert.match(result.failed, /destination item delta/);
  assert.equal(runner.state.evidence.outcome, 'failed');
  assert.equal(acts(io).filter(c => c.name === 'fixture_store').length, 1);
});

test('partial multi-stack hauling verifies the full delta over existing stock', async () => {
  const io = new FixtureAide(); io.transferLimit = 3;
  io.chests.get('10,64,0')['minecraft:oak_log'] = 70;
  const { result, runner } = await finish('haul', haul, io);
  assert.equal(result.done, true);
  assert.equal(runner.state.evidence.baseline, 70);
  assert.equal(runner.state.evidence.observed, 78);
});

test('missing or revoked container reads never fall back to receipts', async () => {
  for (const missing of [true, false]) {
    const io = new FixtureAide();
    if (!missing) io.reg.apps[0].sensors = io.reg.apps[0].sensors.filter(s => s.name !== config.container);
    const { result } = await finish('haul', haul, io, { config: { ...config, ...(missing ? { container: undefined } : {}) } });
    assert.ok(result.failed);
    assert.equal(acts(io).length, 0);
  }
});

test('duplicate container slots and final read faults cannot verify delivery', async () => {
  for (const fault of ['duplicate', 'disconnect']) {
    const io = new FixtureAide(), pull = io.pull.bind(io); let reads = 0;
    io.pull = async (...args) => {
      if (args[0] === config.container && ++reads === 2) {
        if (fault === 'disconnect') throw new Error('read disconnected');
        return { status: 'done', code: 'container_viewed', note: '', evidence: { items: [{ slot: 0, item: haul.item, count: 4 }, { slot: 0, item: haul.item, count: 4 }] } };
      }
      return pull(...args);
    };
    const { result, runner } = await finish('haul', haul, io);
    assert.ok(result.failed);
    assert.equal(runner.state.evidence.outcome, 'failed');
    assert.equal(acts(io).filter(c => c.name === 'fixture_store').length, 1);
  }
});

test('receipt loss remains unknown, never verified or replayed', async () => {
  const io = new FixtureAide(), act = io.act.bind(io);
  io.act = async (...args) => { const receipt = await act(...args); if (args[0] === 'fixture_store') throw new Error('lost receipt'); return receipt; };
  const { result, runner } = await finish('haul', haul, io);
  assert.equal(result.unknown, true);
  assert.equal(runner.state.evidence.outcome, 'unknown');
  const before = acts(io).length;
  await runner.tick();
  assert.equal(acts(io).length, before);
});

test('other completed skills are explicitly unverified, not promoted by their done flag', async () => {
  const { runner } = await finish('go-to', { player: 'p_owner' });
  assert.equal(runner.state.evidence.outcome, 'unverified');
});
