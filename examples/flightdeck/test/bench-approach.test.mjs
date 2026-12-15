import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actWithApproach } from '../native-approach.mjs';

const receipt = (status, code) => ({ source: 'adapter', result: { status, code } });

for (const y of [318, 319]) test(`placement recovery at Y=${y} stays below the world ceiling`, async () => {
  const args = { x: 251, y, z: 9, block: 'minecraft:oak_planks' };
  const calls = [];
  const act = async (op, target) => {
    calls.push({ op, target });
    if (op === 'mc.goto') return target.y < 320 ? receipt('done', 'arrived') : receipt('failed', 'no_path');
    return calls.length === 1 ? receipt('rejected', 'out_of_reach') : receipt('done', 'placed');
  };
  const outcome = await actWithApproach({ act, op: 'mc.place', args, playProfile: 'creative-sandbox' });
  assert.equal(outcome.result.code, 'placed');
  assert.deepEqual(calls.map(c => c.op), ['mc.place', 'mc.goto', 'mc.place']);
  const p = calls[1].target;
  assert.ok(p.y < 320);
  assert.ok(p.x + p.r + .3 <= args.x, 'entire arrival envelope clears placement cell');
  assert.ok(Math.hypot(p.x - (args.x + .5), p.y + .6 - (args.y + .5),
    p.z - (args.z + .5)) + p.r < 4, 'arrival envelope stays in reach');
});

test('bench reach recovery stays outside the placement cell before its one retry', async () => {
  // Retained L1 park-bench trace: goto(251,78,9,r=1) arrived inside the
  // requested seat cell, so FabricBody.check correctly returned occupied.
  // Geometry port only: no claim of native LOS or live curriculum acceptance.
  const args = { x: 251, y: 78, z: 9, block: 'minecraft:oak_planks' };
  let pose = { x: 247, y: 79, z: 10 }, radius = 0;
  const calls = [];
  const overlaps = p => p.x + .3 > args.x && p.x - .3 < args.x + 1 &&
    p.z + .3 > args.z && p.z - .3 < args.z + 1 && p.y < args.y + 1 && p.y + .6 > args.y;
  const act = async (op, target) => {
    calls.push(op);
    if (op === 'mc.goto') {
      pose = target; radius = target.r;
      return receipt('done', 'arrived');
    }
    if (calls.length === 1) return receipt('rejected', 'out_of_reach');
    return overlaps(pose) ? receipt('rejected', 'occupied') : receipt('done', 'placed');
  };
  const outcome = await actWithApproach({ act, op: 'mc.place', args, playProfile: 'creative-sandbox' });
  assert.equal(outcome.result.code, 'placed');
  assert.deepEqual(calls, ['mc.place', 'mc.goto', 'mc.place']);
  // Include worst-case arrival radius, not just the exact goto endpoint.
  assert.ok(pose.y - radius >= args.y + 1, 'arrival envelope must clear the placement cell');
  assert.ok(Math.hypot(pose.x - (args.x + .5), pose.y + .6 - (args.y + .5),
    pose.z - (args.z + .5)) + radius < 4, 'arrival envelope stays in build reach');
});
