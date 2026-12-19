// Owned Fabric creative-sandbox regression; run explicitly, not in survival conformance.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, serverPos } from './fixture.mjs';
import { blockViews, setBlock, autoApproach } from './blocks-fixture.mjs';
import { actWithApproach } from './test-support/bench-approach.mjs';

test('creative bench placement recovers reach without occupying the seat cell', async t => {
  const f = await fixture(t);
  const args = { x: 7, y: 78, z: 0, block: 'minecraft:oak_planks' };
  await setBlock(f, args, 'minecraft:air');
  // Approach from the far side: the old cell-corner endpoint stops inside the
  // placement volume, rather than just outside its west face.
  await f.r.run(`tp ${f.e.uuid} 12 79 0.5`);
  const calls = [];
  const act = async (op, target, deadline_s) => {
    const response = await f.c.act(op, f.body, target, { deadline_s });
    calls.push({ op, result: response.result, pos: await serverPos(f) });
    return { source: 'adapter', result: response.result };
  };
  const outcome = await actWithApproach({ act, op: 'mc.place', args,
    deadline_s: 10, playProfile: 'creative-sandbox' });
  if (autoApproach(f)) {
    // The adapter owns the approach: one call, no seat-cell occupancy, no client retry.
    assert.deepEqual(calls.map(c => c.op), ['mc.place']);
    assert.equal(outcome.result.code, 'placed', JSON.stringify(calls));
    assert.ok(calls[0].pos.y >= args.y + 1, JSON.stringify(calls));
    await blockViews(f, args, args.block);
    return;
  }
  assert.equal(calls[0].result.code, 'out_of_reach');
  assert.deepEqual(calls.map(c => c.op), ['mc.place', 'mc.goto', 'mc.place']);
  assert.equal(calls[1].result.code, 'arrived');
  assert.equal(outcome.result.status, 'done', JSON.stringify(calls));
  assert.equal(outcome.result.code, 'placed');
  assert.ok(calls[1].pos.y >= args.y + 1, JSON.stringify(calls));
  await blockViews(f, args, args.block);
});
