import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderBuildBatch } from '../native-build-order.mjs';
import { approachTarget } from '../native-approach.mjs';

const step = (skill, args) => ({ skill, args_json: JSON.stringify(args) });
const fill = (x, z, block = 'minecraft:stone', y = 64) => step('fill_area', { x, y, z, x2: x + 24, y2: y, z2: z + 2, block });
const goto = (x, z) => step('goto', { x, y: 65, z });
const position = { x: 26, y: 64, z: 1 };
const optimize = (actions, options = {}) => orderBuildBatch({ action: null, disposition: 'done', actions }, { position, playProfile: 'creative-sandbox', ...options }).actions;
const travel = (steps, start = position) => {
  let total = 0;
  for (const s of steps) {
    const target = approachTarget('mc.' + s.skill, JSON.parse(s.args_json));
    total += Math.hypot(target.x - start.x, target.y - start.y, target.z - start.z);
    start = target;
  }
  return total;
};

test('alternating west/east strips become contiguous sweeps with >3x less positioning travel', t => {
  const strips = Array.from({ length: 8 }, (_, row) => [fill(14, row * 3), fill(39, row * 3)]).flat();
  const before = structuredClone(strips), ordered = optimize(strips);
  const originalDistance = travel(strips), orderedDistance = travel(ordered);
  t.diagnostic(`target-centre travel: ${originalDistance.toFixed(2)} -> ${orderedDistance.toFixed(2)} blocks (${(originalDistance / orderedDistance).toFixed(2)}x)`);
  assert.ok(originalDistance > orderedDistance * 3);
  assert.deepEqual(ordered.slice(0, 8), strips.filter((_, i) => i % 2 === 0));
  assert.deepEqual(ordered.slice(8), strips.filter((_, i) => i % 2 === 1).reverse());
  assert.deepEqual(strips, before, 'input is not mutated');
  assert.deepEqual(new Set(ordered), new Set(strips), 'no build is dropped or duplicated');
});

test('starts nearest observed Pip, not the first planner strip', () => {
  const west = fill(14, 0), east = fill(39, 0);
  assert.deepEqual(optimize([west, east], { position: { x: 51, y: 64, z: 1 } }), [east, west]);
  assert.deepEqual(optimize([west, east], { position: undefined }), [west, east]);
});

test('elides only redundant immediate coordinate pre-build hops in creative mode', () => {
  const a = fill(14, 0), b = fill(39, 0);
  const actions = [goto(14, 0), a, goto(39, 0), b];
  assert.deepEqual(optimize(actions), [a, b]);
  assert.deepEqual(optimize(actions, { playProfile: 'survival' }), actions);
  const owner = step('come', {}), entity = step('goto', { entity: 'e_cow' }), waypoint = goto(100, 100);
  assert.deepEqual(optimize([owner, entity, waypoint, a]), [owner, entity, waypoint, a]);
});

test('queries, material/layer changes, overlaps and face placement preserve dependency boundaries', () => {
  const a = fill(14, 0), b = fill(39, 0), query = step('query', { what: 'inventory' });
  for (const barrier of [query, fill(14, 0, 'minecraft:glass'), fill(14, 0, 'minecraft:stone', 65),
    fill(15, 0), step('place', { x: 14, y: 64, z: 0, block: 'minecraft:stone', face: 'north' })]) {
    assert.deepEqual(optimize([a, barrier, b]), [a, barrier, b]);
  }
});

test('same-layer place and reversed fill endpoints can participate; malformed/oversized decisions stay invalid', () => {
  const a = step('place', { x: 0, y: 64, z: 0, block: 'minecraft:stone' });
  const b = fill(14, 0), c = step('fill_area', { x: 63, x2: 39, y: 64, y2: 64, z: 2, z2: 0, block: 'minecraft:stone' });
  assert.deepEqual(optimize([c, b, a], { position: { x: 0, y: 64, z: 0 } }), [a, b, c]);
  const invalid = { skill: 'fill_area', args_json: '{' };
  assert.deepEqual(optimize([b, invalid, a]), [b, invalid, a]);
  const tooMany = Array(33).fill(a);
  assert.equal(optimize(tooMany), tooMany);
  const decision = { action: a, actions: [b, c] };
  assert.equal(orderBuildBatch(decision, { playProfile: 'creative-sandbox', position }), decision);
});
