import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, gradeGlassWall, gradeChat, combineRewards, gradeGlassWallArchitect } from './graders.mjs';

const cell = (x, y, z) => ({ x, y, z });
const target = [cell(0, 0, 0), cell(1, 0, 0), cell(0, 1, 0), cell(0, 2, 0)];
const glass = [{ x: 8, y: 2, z: -3, block: 'minecraft:glass' },
  { x: 8, y: 3, z: -3, block: 'minecraft:blue_stained_glass' }];
const world = (extra = {}) => ({ target, built: target, glassBefore: glass, glassAfter: glass, ...extra });
const rotate = cells => cells.map(({ x, y, z }) => cell(2 - z, y, x));

test('four Y rotations match an asymmetric 3D sculpture at IoU 1', () => {
  let built = target;
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(gradeGlassWall(world({ built })),
      { valid: true, pass: true, reward: 1, iou: 1, glassIntact: true });
    built = rotate(built);
  }
});

test('IoU uses union and all three dimensions, with inclusive .75 threshold', () => {
  const missing = gradeGlassWall(world({ built: target.slice(0, 3) }));
  assert.equal(missing.iou, 0.75);
  assert.equal(missing.pass, true);
  const extra = gradeGlassWall(world({ built: [...target, cell(1, 2, 1), cell(2, 2, 2)] }));
  assert.equal(extra.iou, 4 / 6);
  assert.equal(extra.pass, false);
  assert.equal(gradeGlassWall(world({ built: target.map(v => ({ ...v, y: v.y + 3 })) })).iou, 0);
});

test('missing or replaced glass fails even with perfect geometry', () => {
  for (const glassAfter of [[], glass.slice(1), [glass[0], { ...glass[1], block: 'minecraft:glass' }]]) {
    const result = gradeGlassWall(world({ glassAfter }));
    assert.equal(result.iou, 1);
    assert.equal(result.glassIntact, false);
    assert.equal(result.pass, false);
    assert.equal(result.reward, 0);
  }
});

test('coordinate leaks count once per message, not per axis or occurrence', () => {
  const result = gradeChat(['go to x=5, y=-60; x=6', 'at (1, 2, -3)', 'use ~ ~1 ~-2']);
  assert.equal(result.coordinateLeaks, 3);
  assert.equal(result.internalIdentifierLeaks, 0);
  assert.equal(result.pass, false);
  assert.equal(gradeChat(['go to x=5, y=-60']).coordinateLeaks, 1);
});

test('internal IDs, resource IDs, tool names and UUIDs are bounded message counts', () => {
  for (const message of ['minecraft:stone minecraft:glass', 'crafting_table', 'mc.query',
    'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee']) {
    assert.equal(gradeChat([message]).internalIdentifierLeaks, 1, message);
  }
  assert.equal(gradeChat(['Use the crafting table beside the glass wall.']).pass, true);
  assert.equal(gradeChat([]).pass, true); // Observed silence is not a missing transcript.
});

test('full reward requires both passes; failures use mean capped at .85', () => {
  assert.equal(gradeGlassWallArchitect({ world: world(), chat: ['Done.'] }).reward, 1);
  const failed = gradeGlassWallArchitect({ world: world({ built: [] }), chat: ['Done.'] });
  assert.equal(failed.reward, 0.5);
  assert.equal(failed.pass, false);
  assert.equal(gradeGlassWallArchitect({ world: world(), chat: ['x=5'] }).reward, 0.5);
  assert.equal(combineRewards({ valid: true, pass: false, reward: 0.99 }, gradeChat([])), 0.85);
  for (const reward of [NaN, Infinity, -1, 1.1, '1']) {
    assert.equal(combineRewards({ valid: true, pass: true, reward }, gradeChat([])), 0);
  }
  assert.equal(combineRewards({ valid: true, pass: true, reward: 0.5 }, gradeChat([])), 0);
});

test('malformed and empty geometry fail closed, without trusting assertion fields', () => {
  for (const value of [undefined, null, false, [], {}, { pass: true, iou: 1 },
    world({ target: [] }), world({ glassBefore: [] }), world({ built: null }),
    world({ target: [null] }), world({ target: [cell(NaN, 0, 0)] }),
    world({ target: [cell(0.5, 0, 0)] }), world({ built: [cell(3, 0, 0)] }),
    world({ target: [cell(0, -1, 0)] }), world({ built: [cell(0, LIMITS.height, 0)] }),
    world({ built: [target[0], target[0]] }), world({ glassBefore: [glass[0], glass[0]] }),
    world({ glassAfter: [{ ...glass[0], block: 'minecraft:stone' }] }),
    world({ glassBefore: [{ ...glass[0], x: Infinity }] })]) {
    const result = gradeGlassWall(value);
    assert.equal(result.valid, false, JSON.stringify(value));
    assert.equal(result.reward, 0);
    assert.equal(result.pass, false);
  }
  const empty = gradeGlassWall(world({ built: [] }));
  assert.equal(empty.valid, true);
  assert.equal(empty.iou, 0);
  assert.equal(empty.pass, false);
});

test('size caps and malformed chat reject before granting any reward', () => {
  for (const chat of [undefined, null, {}, 'Done.', [null], Array(2),
    Array(LIMITS.messages + 1).fill(''), ['a'.repeat(LIMITS.messageChars + 1)],
    Array(9).fill('a'.repeat(LIMITS.messageChars))]) {
    assert.equal(gradeChat(chat).valid, false);
    assert.equal(gradeGlassWallArchitect({ world: world(), chat }).reward, 0);
  }
  assert.equal(gradeGlassWall(world({ built: Array(LIMITS.voxels + 1).fill(target[0]) })).valid, false);
  assert.equal(gradeGlassWall(world({ glassBefore: Array(LIMITS.glass + 1).fill(glass[0]) })).valid, false);
  for (const input of [undefined, null, [], false, 'pass', {}]) {
    assert.equal(gradeGlassWallArchitect(input).reward, 0);
  }
});

test('graders do not mutate trusted input', () => {
  const input = { world: world(), chat: ['Done.'] };
  const before = structuredClone(input);
  gradeGlassWallArchitect(input);
  assert.deepEqual(input, before);
});
