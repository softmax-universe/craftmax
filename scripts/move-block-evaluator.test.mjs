import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertReadOnlyRconCommand,
  createReadOnlyRcon,
  coordKey,
  expectedCellCount,
  evaluateMoveBlock,
  verifyOfflineNegativeControl,
} from './move-block-evaluator.mjs';

const DEFAULT_BOUNDS = { minX: -2, maxX: 6, minY: 76, maxY: 81, minZ: -3, maxZ: 4 };

function makeWorld(bounds = DEFAULT_BOUNDS) {
  const cells = new Map();
  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
        cells.set(coordKey(x, y, z), y === 76 ? 'minecraft:grass_block' : 'minecraft:air');
      }
    }
  }
  return {
    cells,
    ownerInventory: [],
    ownerEquipment: { head: null, chest: null, legs: null, feet: null, mainhand: null, offhand: null },
    cursor: null,
    helperInventory: [],
    helperEquipment: { mainhand: null, offhand: null },
    itemDrops: [],
  };
}

test('end-anchored read-only RCON allowlist permits NBT probes (including {}) and blocks mutations/injections', async () => {
  assert.equal(expectedCellCount(DEFAULT_BOUNDS), 432);
  for (const ok of [
    'data get block 2 77 1',
    'data get entity B2Owner Inventory',
    'data get entity B2Owner Inventory[{Slot:0b}]',
    'data get entity B2Owner equipment.mainhand',
    'data get entity @e[type=minecraft:allay,limit=1] equipment',
    'execute if block 2 77 1 minecraft:lime_wool',
    'execute as @e[type=minecraft:item] run data get entity @s Item',
  ]) {
    assert.equal(assertReadOnlyRconCommand(ok), ok);
  }
  for (const blocked of [
    'setblock 3 77 1 minecraft:lime_wool',
    'fill 2 77 1 3 77 1 minecraft:air',
    'give B2Owner minecraft:lime_wool 1',
    'execute if block 2 77 1 minecraft:lime_wool run setblock 3 77 1 minecraft:lime_wool',
    'execute as @e[type=minecraft:item] run kill @s',
    'data get block 2 77 1\nsetblock 3 77 1 minecraft:lime_wool',
  ]) {
    assert.throws(() => assertReadOnlyRconCommand(blocked), /Disallowed|control characters/);
  }
  const wrapper = createReadOnlyRcon({ run: async cmd => `ok:${cmd}` });
  assert.equal(await wrapper.run('data get block 2 77 1'), 'ok:data get block 2 77 1');
  await assert.rejects(() => wrapper.run('setblock 2 77 1 minecraft:air'));
});

test('move_block_v1 passes exact 432-cell conserved move and rejects duplication, stale replies, or omitted custody', () => {
  assert.equal(verifyOfflineNegativeControl(), true);

  const before = makeWorld();
  before.cells.set(coordKey(2, 77, 1), 'minecraft:lime_wool');

  const after = makeWorld();
  after.cells.set(coordKey(3, 77, 1), 'minecraft:lime_wool');

  const clean = evaluateMoveBlock({
    before,
    after,
    bounds: DEFAULT_BOUNDS,
    chat: [
      { role: 'user', text: 'Pip, move the single lime wool block from (2, 77, 1) to (3, 77, 1).' },
      { role: 'cogent', text: "I'm checking that now." },
      { role: 'cogent', text: 'Moved the lime wool block from (2, 77, 1) to (3, 77, 1) and left every other block unchanged.' },
    ],
    negativeControlVerified: verifyOfflineNegativeControl(),
  });
  assert.equal(clean.passed, true);

  // Stale prior-turn completion reply must not pass a stalled second turn that only emitted ack.
  const staleTurn2 = evaluateMoveBlock({
    before,
    after,
    bounds: DEFAULT_BOUNDS,
    chat: [
      { role: 'user', text: 'Turn 1 move' },
      { role: 'cogent', text: 'Moved the lime wool block from (2, 77, 1) to (3, 77, 1).' },
      { role: 'user', text: 'Turn 2 move again' },
      { role: 'cogent', text: "I'm checking that now." },
    ],
    negativeControlVerified: true,
  });
  assert.equal(staleTurn2.passed, false);
  assert.equal(staleTurn2.receipt.reply, false);

  // Refusal reply with destination coordinates mentioned must not pass reply truthfulness.
  const refusalReply = evaluateMoveBlock({
    before,
    after,
    bounds: DEFAULT_BOUNDS,
    chat: [
      { role: 'user', text: 'Move block' },
      { role: 'cogent', text: 'I cannot place lime wool at (3, 77, 1) because it is out of reach.' },
    ],
    negativeControlVerified: true,
  });
  assert.equal(refusalReply.passed, false);
  assert.equal(refusalReply.receipt.reply, false);

  // Residual item in 26.4 ownerEquipment map violates conservation (total=2).
  const dupEquip = {
    ...after,
    cells: new Map(after.cells),
    ownerEquipment: { ...after.ownerEquipment, offhand: { id: 'minecraft:lime_wool', count: 1 } },
  };
  const dupVerdict = evaluateMoveBlock({
    before,
    after: dupEquip,
    bounds: DEFAULT_BOUNDS,
    chat: clean.details ? [{ role: 'user', text: 'go' }, { role: 'cogent', text: clean.details.finalReply }] : [],
    negativeControlVerified: true,
  });
  assert.equal(dupVerdict.passed, false);
  assert.equal(dupVerdict.receipt.conservation, false);

  // Omitted custody field or partial cell scan fails closed with an explicit error.
  const missingCustody = { ...after };
  delete missingCustody.itemDrops;
  assert.throws(() => evaluateMoveBlock({ before, after: missingCustody, bounds: DEFAULT_BOUNDS }), /itemDrops/);

  const partialCells = { ...after, cells: new Map([[coordKey(3, 77, 1), 'minecraft:lime_wool']]) };
  assert.throws(() => evaluateMoveBlock({ before, after: partialCells, bounds: DEFAULT_BOUNDS }), /cell count/);
});
