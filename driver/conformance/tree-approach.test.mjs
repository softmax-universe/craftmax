// Explicit owned Fabric creative-sandbox geometry regression, not a live-model eval.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, serverPos } from './fixture.mjs';
import { blockViews, autoApproach, assertOnlyChange } from './blocks-fixture.mjs';

test('layered foliage needs a side stance below the completed upper tier', async t => {
  const f = await fixture(t);
  const args = { x: 3, y: 80, z: 0, block: 'minecraft:spruce_leaves' };
  // Upper foliage occludes every elevated recovery ray. The missing lower
  // tier remains exposed from the side; never remove completed foliage to reach it.
  await f.r.run('fill -1 81 -4 7 81 4 spruce_leaves[persistent=true]');
  await f.r.run(`tp ${f.e.uuid} 0.5 80 0.5`);
  const act = async (op, args) => (await f.c.act(op, f.body, args, { deadline_s: 15 })).result;
  for (const p of [{ x: 3, y: 82, z: 0 }, { x: 5, y: 82, z: 0 },
    { x: 1, y: 82, z: 0 }, { x: 3, y: 82, z: 2 }, { x: 3, y: 82, z: -2 }]) {
    // Operator scaffolding isolates LOS from the route around the tier.
    await f.r.run(`tp ${f.e.uuid} ${p.x} ${p.y} ${p.z}`);
    if (autoApproach(f)) {
      // The adapter approaches by itself and must still not break the completed upper tier.
      await f.r.run('setblock 3 80 0 air');
      const result = await act('mc.place', args);
      assertOnlyChange(result, args, args.block);
      assert.match(await f.r.run('execute if block 3 81 0 spruce_leaves'), /Test passed/);
      continue;
    }
    const result = await act('mc.place', args);
    assert.equal(result.code, 'out_of_reach', JSON.stringify({ p, result }));
  }
  // Come from outside the canopy as an ordinary recovery move, not a teleport.
  if (autoApproach(f)) { await blockViews(f, args, args.block); return; }
  await f.r.run(`tp ${f.e.uuid} 8 80 0`);
  const moved = await act('mc.goto', { x: 5, y: 79, z: 0, r: 1 });
  assert.equal(moved.code, 'arrived', JSON.stringify(moved));
  const result = await act('mc.place', args);
  assert.equal(result.code, 'placed', JSON.stringify({ result, pos: await serverPos(f) }));
  await blockViews(f, args, args.block);
  assert.match(await f.r.run('execute if block 3 81 0 spruce_leaves'), /Test passed/);
});
