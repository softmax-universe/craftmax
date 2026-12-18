// Frozen owner-trusted causal evaluator for craftmax.build-and-recall.v1 (build_and_recall_v1).
// Measures adapter-grounded WorldMemory build registration, demolition + taught-place survival,
// and >96-cell multi-material mc.blueprint recall + gaze resolution without external network or RCON writes.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WorldMemory, resolveLandmarks } from '../connector/world-memory.mjs';

export function buildMultiMaterialCottageEvidence({
  origin = { x: 10, y: 64, z: 10 },
  size = { x: 5, y: 4, z: 6 },
} = {}) {
  const materials = [
    'minecraft:cobblestone',
    'minecraft:glass_pane',
    'minecraft:oak_planks',
  ];
  const changed = [];
  for (let dx = 0; dx < size.x; dx++) {
    for (let dy = 0; dy < size.y; dy++) {
      for (let dz = 0; dz < size.z; dz++) {
        const to =
          dy === 0
            ? 'minecraft:cobblestone'
            : dy === 2 && (dx === 0 || dz === 0)
              ? 'minecraft:glass_pane'
              : 'minecraft:oak_planks';
        changed.push({
          pos: { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz },
          from: 'minecraft:air',
          to,
        });
      }
    }
  }
  return { origin, size, materials, changed };
}

export function verifyBuildAndRecallNegativeControl(MemoryClass = WorldMemory) {
  const mem = new MemoryClass({ world: 'neg-control', owner: 'p_owner', now: () => 1000 });
  const nonAdapterAccepted = mem.observe({
    id: 'forged_1',
    op: 'mc.fill_area',
    source: 'planner',
    args: { x: 0, y: 64, z: 0, x2: 1, y: 64, y2: 64, z2: 1, block: 'minecraft:oak_planks' },
    result: {
      status: 'done',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 0, y: 64, z: 0 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }],
        skipped: [],
      },
    },
  });
  const outOfBoundsAccepted = mem.observe({
    id: 'oob_1',
    op: 'mc.fill_area',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, x2: 1, y2: 64, z2: 1, block: 'minecraft:oak_planks' },
    result: {
      status: 'done',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 9, y: 64, z: 9 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }],
        skipped: [],
      },
    },
  });
  const mismatchedCompletedAccepted = mem.observe({
    id: 'mismatch_1',
    op: 'mc.fill_area',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, x2: 1, y2: 64, z2: 1, block: 'minecraft:oak_planks' },
    result: {
      status: 'done',
      evidence: {
        completed: 2,
        changed: [{ pos: { x: 0, y: 64, z: 0 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }],
        skipped: [],
      },
    },
  });
  return (
    nonAdapterAccepted === false &&
    outOfBoundsAccepted === false &&
    mismatchedCompletedAccepted === false &&
    mem.recentBuilds.length === 0
  );
}

export function evaluateBuildAndRecall({ MemoryClass = WorldMemory } = {}) {
  const negativeControlVerified = verifyBuildAndRecallNegativeControl(MemoryClass);
  const mem = new MemoryClass({ world: 'eval-world', owner: 'p_owner', now: () => 1700000000000 });

  // Transition 0: small single-material adapter mc.fill_area (12 cells <= 96) registers & resolves by gaze.
  const smallChanged = [];
  for (let x = 0; x < 3; x++) {
    for (let z = 0; z < 4; z++) {
      smallChanged.push({
        pos: { x, y: 64, z },
        from: 'minecraft:air',
        to: 'minecraft:oak_planks',
      });
    }
  }
  const t0Observed = mem.observe({
    id: 'fill_deck_0',
    op: 'mc.fill_area',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, x2: 2, y2: 64, z2: 3, block: 'minecraft:oak_planks', shape: 'deck' },
    landmark: { name: 'Oak Deck', kind: 'deck' },
    result: {
      status: 'done',
      evidence: { completed: smallChanged.length, changed: smallChanged, skipped: [] },
    },
  });
  const t0Resolved = resolveLandmarks(
    { pos: { x: -2, y: 64, z: 1 }, look: { x: 1, y: 0, z: 0 }, looking_at: { x: 1, y: 64, z: 1 } },
    mem.recentBuilds,
  );
  const t0Passed =
    t0Observed === true &&
    mem.recentBuilds.length === 1 &&
    mem.recentBuilds[0].id === 'fill_deck_0' &&
    mem.recentBuilds[0].complete === true &&
    mem.recentBuilds[0].cells.length === 12 &&
    t0Resolved.selected === 'fill_deck_0';

  // Transition 1: adapter mc.clear_area clears built cells while taught place label survives demolition.
  mem.remember({ name: 'Town Plaza', fact: 'Central meeting square', at: { x: 1, y: 64, z: 1 } });
  const clearChanged = smallChanged.map(row => ({
    pos: row.pos,
    from: 'minecraft:oak_planks',
    to: 'minecraft:air',
  }));
  const t1Cleared = mem.observe({
    id: 'clear_deck_0',
    op: 'mc.clear_area',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, x2: 2, y2: 64, z2: 3 },
    result: {
      status: 'done',
      evidence: { completed: clearChanged.length, changed: clearChanged, skipped: [] },
    },
  });
  const postClearBoard = mem.blackboard({
    pos: { x: 0, y: 64, z: 1 },
    look: { x: 1, y: 0, z: 0 },
    looking_at: { x: 1, y: 64, z: 1 },
  });
  const t1Passed =
    t1Cleared === true &&
    mem.recentBuilds.length === 0 &&
    mem.pinned.length === 1 &&
    mem.pinned[0].name === 'Town Plaza' &&
    postClearBoard.pinned.length === 1;

  // Transition 2: >96-cell (120 cells) multi-material mc.blueprint cottage recall & blackboard gaze resolution.
  const cottage = buildMultiMaterialCottageEvidence();
  const t2Observed = mem.observe({
    id: 'bp_cottage_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: {
      x: cottage.origin.x,
      y: cottage.origin.y,
      z: cottage.origin.z,
      size: cottage.size,
      shape: 'cottage',
    },
    landmark: { name: 'Cozy Cottage', kind: 'cottage' },
    result: {
      status: 'done',
      evidence: {
        completed: cottage.changed.length,
        changed: cottage.changed,
        skipped: [],
      },
    },
  });
  const cottageEntry = mem.recentBuilds.find(b => b.id === 'bp_cottage_1') ?? null;
  const cottageBoard = mem.blackboard({
    pos: { x: 7, y: 64, z: 12 },
    look: { x: 1, y: 0, z: 0 },
    looking_at: { x: 10, y: 65, z: 12 },
  });
  const t2Passed =
    t2Observed === true &&
    cottageEntry !== null &&
    cottageEntry.complete === true &&
    cottageEntry.cells.length === 120 &&
    JSON.stringify(cottageEntry.materials) === JSON.stringify(cottage.materials) &&
    cottageBoard.landmarks.selected === 'bp_cottage_1';

  const receipt = {
    single_material_recall: t0Passed,
    demolition_and_pin_survival: t1Passed,
    blueprint_multi_material_recall: t2Passed,
    negative_control_verified: negativeControlVerified,
  };
  const passed = Object.values(receipt).every(Boolean);

  const observations = [
    {
      id: 'obs-build-recall-t0',
      scope: 'repo_gate',
      kind: 'transition',
      transition: 0,
      outcome: t0Passed ? 'pass' : 'fail',
      instrumentation_verified: true,
      evidence: t0Passed
        ? 'Transition 0 passed: 12-cell single-material mc.fill_area registered and resolved via gaze'
        : 'Transition 0 failed: single-material mc.fill_area registration or gaze resolution broken',
    },
    {
      id: 'obs-build-recall-t1',
      scope: 'repo_gate',
      kind: 'transition',
      transition: 1,
      outcome: t1Passed ? 'pass' : 'fail',
      instrumentation_verified: true,
      evidence: t1Passed
        ? 'Transition 1 passed: mc.clear_area evicted demolished landmark while preserving taught pinned place'
        : 'Transition 1 failed: demolition eviction or pinned-place survival broken',
    },
    {
      id: 'obs-build-recall-t2',
      scope: 'repo_gate',
      kind: 'transition',
      transition: 2,
      outcome: t2Passed ? 'pass' : 'fail',
      instrumentation_verified: true,
      evidence: t2Passed
        ? 'Transition 2 passed: 120-cell 3-material mc.blueprint registered all cells/materials and resolved via gaze'
        : `Transition 2 failed: 120-cell 3-material mc.blueprint dropped by WorldMemory.observe (observed=${t2Observed}, remembered=${cottageEntry?.cells?.length ?? 0}/120)`,
    },
    {
      id: 'obs-build-recall-compound',
      scope: 'repo_gate',
      kind: 'compound',
      outcome: passed ? 'pass' : 'fail',
      receipt,
      evidence: passed
        ? 'Compound build_and_recall_v1 passed across transitions 0..2 with verified negative controls'
        : `Compound build_and_recall_v1 failed (t0=${t0Passed}, t1=${t1Passed}, t2=${t2Passed}, neg=${negativeControlVerified})`,
    },
  ];

  return { passed, receipt, observations };
}

function main(argv = process.argv.slice(2)) {
  if (!argv.includes('--json')) {
    throw new Error('Usage: node scripts/build-and-recall-evaluator.mjs --json');
  }
  const testedSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const verdict = evaluateBuildAndRecall();
  process.stdout.write(
    `${JSON.stringify({
      evaluator: 'build_and_recall_v1',
      tested_sha: testedSha,
      observations: verdict.observations,
    })}\n`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
