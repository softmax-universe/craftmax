// Owned Fabric navigation/visibility regression, not live-model curriculum proof.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, serverPos } from './fixture.mjs';
import { blockViews, autoApproach, assertOnlyChange } from './blocks-fixture.mjs';

test('roofed cottage furniture is reachable through the doorway from an interior stance', async t => {
  const f = await fixture(t);
  // Enclosed 5x5 cottage, floor at 77, two-block doorway facing east.
  await f.r.run('fill 4 78 4 8 80 8 spruce_planks hollow');
  await f.r.run('fill 4 81 4 8 81 8 spruce_planks');
  await f.r.run('fill 5 80 5 7 80 7 air');
  await f.r.run('fill 8 78 6 8 79 6 air');
  const args = { x: 6, y: 78, z: 6, block: 'minecraft:oak_planks' };
  await f.r.run(`tp ${f.e.uuid} 10.5 79 6.5`);
  const act = async (op, args) => (await f.c.act(op, f.body, args, { deadline_s: 3 })).result;
  const first = await act('mc.place', args);
  if (autoApproach(f)) {
    assertOnlyChange(first, args, args.block);
    await blockViews(f, args, args.block);
    assert.match(await f.r.run('execute if block 6 81 6 spruce_planks'), /Test passed/);
    return;
  }
  assert.equal(first.code, 'out_of_reach', JSON.stringify(first));
  const move = (await f.c.act('mc.goto', f.body, { x: 6, y: 79, z: 6, r: 1 }, { deadline_s: 1 })).result;
  assert.equal(move.code, 'arrived', JSON.stringify({ move, pos: await serverPos(f) }));
  const placed = await act('mc.place', args);
  assert.equal(placed.code, 'placed', JSON.stringify({ placed, pos: await serverPos(f) }));
  await blockViews(f, args, args.block);
  assert.match(await f.r.run('execute if block 6 81 6 spruce_planks'), /Test passed/);
});
