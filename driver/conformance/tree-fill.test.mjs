// Explicit owned Fabric creative-sandbox geometry regression (#1176), not a live-model eval.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './fixture.mjs';

// Upper foliage tiers already enclose the trunk; the model then fills the lower full-width
// layers (trunk cell included). The ordinary bounded approach must complete them from outside.
test('lower foliage layers complete below an existing canopy without damaging the trunk', async t => {
  const f = await fixture(t);
  const [x, z, base] = [10, 8, 78];
  await f.r.run(`fill ${x} ${base} ${z} ${x} ${base + 4} ${z} spruce_log`);
  for (const [y, r] of [[base + 2, 2], [base + 3, 2], [base + 4, 1]]) {
    await f.r.run(`fill ${x - r} ${y} ${z - r} ${x + r} ${y} ${z + r} spruce_leaves[persistent=true]`);
    await f.r.run(`setblock ${x} ${y} ${z} spruce_log`);
  }
  await f.r.run(`tp ${f.e.uuid} ${x - 1.5} 78 ${z + 5}`);
  const act = async (op, args) => (await f.c.act(op, f.body, args, { deadline_s: 60 })).result;
  const trace = [];
  for (const y of [base + 1, base]) {
    const result = await act('mc.fill_area', { block: 'minecraft:spruce_leaves', x: x - 2, y, z: z - 2, x2: x + 2, y2: y, z2: z + 2 });
    trace.push({ y, result });
    assert.equal(result.code, 'area_filled', JSON.stringify(trace));
  }
  for (let y = base; y <= base + 4; y++) {
    assert.match(await f.r.run(`execute if block ${x} ${y} ${z} spruce_log`), /Test passed/, `trunk y=${y}`);
  }
  for (const y of [base, base + 1]) for (const [dx, dz] of [[-2, -2], [2, 2], [-2, 2], [2, -2], [1, 0], [0, 1]]) {
    assert.match(await f.r.run(`execute if block ${x + dx} ${y} ${z + dz} spruce_leaves`), /Test passed/, `leaf ${dx},${y},${dz}`);
  }
});
