import test from 'node:test';
import assert from 'node:assert/strict';
import { FixtureAide, finish, shelterSite } from './fixture.mjs';
const site = { x: 4, y: 64, z: 4 };
const auto = { x: 1, y: 64, z: 0 };
const acts = io => io.calls.filter(c => c.method === 'act');
const key = p => `${p.x},${p.y},${p.z}`;
function gathering(io) {
  io.items['minecraft:dirt'] = 0;
  for (let x = 20; x < 76; x++) io.blocks.set(`${x},64,0`, 'minecraft:dirt');
  return io;
}
for (const explicit of [true, false]) {
  const origin = explicit ? site : auto;
  test(`${explicit ? 'explicit' : 'auto'} supported empty shelter collects then builds`, async () => {
    const io = gathering(shelterSite(new FixtureAide(), origin));
    const { result } = await finish('build-shelter', explicit ? site : {}, io);
    assert.equal(result.done, true, result.failed);
    assert.deepEqual(acts(io).map(c => c.name), ['fixture_collect', 'fixture_blueprint']);
    assert.equal(acts(io)[0].payload.args.count, 56);
    assert.deepEqual(acts(io)[1].payload.args.size, { x: 4, y: 4, z: 4 });
  });
  for (const fault of ['air-support', 'unknown-support', 'water', 'plant', 'occupied', 'unknown-clearance', 'interior', 'conflict-clearance', 'conflict-support']) {
    test(`${explicit ? 'explicit' : 'auto'} ${fault} sends no collect or blueprint`, async () => {
      const io = gathering(shelterSite(new FixtureAide(), origin));
      const base = { ...origin, y: origin.y - 1 };
      if (fault === 'air-support') io.blocks.set(key(base), 'minecraft:air');
      if (fault === 'unknown-support') io.blocks.delete(key(base));
      if (fault === 'water') io.blocks.set(key(base), 'minecraft:water');
      if (fault === 'plant') io.blocks.set(key(base), 'minecraft:short_grass');
      if (fault === 'occupied') io.blocks.set(key(origin), 'minecraft:chest');
      if (fault === 'unknown-clearance') io.blocks.delete(key(origin));
      if (fault === 'interior') io.blocks.set(key({ x: origin.x + 1, y: origin.y + 1, z: origin.z + 1 }), 'minecraft:stone');
      if (fault.startsWith('conflict')) {
        const state = io.state.bind(io);
        io.state = () => {
          const s = state();
          s.data.scan.push({ pos: fault === 'conflict-support' ? base : origin, block: fault === 'conflict-support' ? 'minecraft:air' : 'minecraft:stone' });
          return s;
        };
      }
      const { result } = await finish('build-shelter', explicit ? site : {}, io);
      assert.equal(result.done, false);
      assert.match(result.failed, /no_visible_site|conflicting_observations/);
      assert.deepEqual(acts(io), []);
    });
  }
}
for (const explicit of [true, false]) for (const collect of [true, false]) for (const fault of ['support', 'clearance']) {
  test(`${explicit ? 'explicit' : 'auto'} state/query ${fault} conflict with collect=${collect} sends no mutations`, async () => {
    const origin = explicit ? site : auto;
    const io = shelterSite(new FixtureAide(), origin);
    if (collect) gathering(io);
    const state = io.state.bind(io);
    io.state = () => {
      const s = state();
      const target = { ...origin, y: origin.y - (fault === 'support' ? 1 : 0) };
      // State and query are independently valid but disagree on one cell.
      s.data.near = s.data.near.map(b => key(b.pos) === key(target)
        ? { ...b, block: fault === 'support' ? 'minecraft:air' : 'minecraft:stone' } : b);
      return s;
    };
    const { result } = await finish('build-shelter', explicit ? site : {}, io);
    assert.equal(result.done, false);
    assert.match(result.failed, /conflicting_observations/);
    assert.deepEqual(acts(io), []);
  });
}
test('automatic search skips unsupported candidate for a supported alternative', async () => {
  const other = { x: -4, y: 64, z: 0 };
  const io = shelterSite(shelterSite(new FixtureAide(), auto), other);
  io.blocks.delete('1,63,0');
  const { result } = await finish('build-shelter', {}, io);
  assert.equal(result.done, true, result.failed);
  assert.equal(acts(io)[0].payload.args.x, -4);
});
for (const fault of ['support', 'clearance']) test(`fresh ${fault} loss after collection prevents blueprint dispatch`, async () => {
  const io = gathering(shelterSite(new FixtureAide())), act = io.act.bind(io);
  io.act = async (...args) => {
    const r = await act(...args);
    if (args[0] === 'fixture_collect') io.blocks.set(fault === 'support' ? '4,63,4' : '4,64,4', fault === 'support' ? 'minecraft:air' : 'minecraft:stone');
    return r;
  };
  const { result } = await finish('build-shelter', site, io);
  assert.equal(result.done, false);
  assert.deepEqual(acts(io).map(c => c.name), ['fixture_collect']);
});
for (const status of ['rejected', 'failed']) test(`supported site cannot turn ${status} blueprint into success`, async () => {
  const io = shelterSite(new FixtureAide());
  const code = status === 'failed' ? 'interrupted' : 'not_in_claim';
  io.failures.push({ status, code, note: 'host refused', evidence: {} });
  const { result } = await finish('build-shelter', site, io);
  assert.equal(result.done, false);
  assert.match(result.failed, new RegExp(code));
  assert.deepEqual(acts(io).map(c => c.name), ['fixture_blueprint']);
});
