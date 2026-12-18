// Frozen owner-trusted causal evaluator for craftmax.build-and-recall.v1 (build_and_recall_v1).
// Measures adapter-grounded WorldMemory build registration, demolition + taught-place survival,
// and configured >96-cell (<=2000 wire contract) mc.blueprint hut recall + gaze resolution + mc.clear_area demolition
// without external network or RCON writes.

import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorldMemory, resolveLandmarks } from '../connector/world-memory.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

export function buildConfiguredHutEvidence({
  origin = { x: 10, y: 64, z: 10 },
  size = { x: 6, y: 4, z: 6 },
  block = 'minecraft:oak_planks',
} = {}) {
  // Exact AreaWork.plan hollow 'hut' boundary cells: 6x4x6 envelope (144 <= 2000 wire cap)
  // minus 4x2x4 interior (32) = 112 solid boundary cells (>96 default area-max-cells).
  const changed = [];
  const interiorAirSkipped = [];
  for (let dy = 0; dy < size.y; dy++) {
    for (let dx = 0; dx < size.x; dx++) {
      for (let dz = 0; dz < size.z; dz++) {
        const pos = { x: origin.x + dx, y: origin.y + dy, z: origin.z + dz };
        const boundary =
          dx === 0 ||
          dx === size.x - 1 ||
          dy === 0 ||
          dy === size.y - 1 ||
          dz === 0 ||
          dz === size.z - 1;
        if (!boundary) {
          interiorAirSkipped.push({ pos, code: 'already_air' });
          continue;
        }
        changed.push({
          pos,
          from: 'minecraft:air',
          to: block,
        });
      }
    }
  }
  return { origin, size, shape: 'hut', block, changed, interiorAirSkipped };
}

export function verifyBuildAndRecallNegativeControl(MemoryClass = WorldMemory) {
  const mem = new MemoryClass({ world: 'neg-control', owner: 'p_owner', now: () => 1000 });
  const nonAdapterAccepted = mem.observe({
    id: 'forged_1',
    op: 'mc.fill_area',
    source: 'planner',
    args: { x: 0, y: 64, z: 0, x2: 1, y2: 64, z2: 1, block: 'minecraft:oak_planks' },
    result: {
      status: 'done',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 0, y: 64, z: 0 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }],
        skipped: [],
      },
    },
  });
  const outOfBoundsFillAccepted = mem.observe({
    id: 'oob_fill_1',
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
  const outOfBoundsBlueprintAccepted = mem.observe({
    id: 'oob_bp_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: { x: 10, y: 64, z: 10, shape: 'hut', block: 'minecraft:oak_planks', size: { x: 6, y: 4, z: 6 } },
    result: {
      status: 'done',
      code: 'blueprint_built',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 16, y: 64, z: 10 }, from: 'minecraft:air', to: 'minecraft:oak_planks' }],
        skipped: [],
      },
    },
  });
  const duplicateBlueprintCellAccepted = mem.observe({
    id: 'dup_bp_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: { x: 10, y: 64, z: 10, shape: 'hut', block: 'minecraft:oak_planks', size: { x: 6, y: 4, z: 6 } },
    result: {
      status: 'done',
      code: 'blueprint_built',
      evidence: {
        completed: 2,
        changed: [
          { pos: { x: 10, y: 64, z: 10 }, from: 'minecraft:air', to: 'minecraft:oak_planks' },
          { pos: { x: 10, y: 64, z: 10 }, from: 'minecraft:air', to: 'minecraft:oak_planks' },
        ],
        skipped: [],
      },
    },
  });
  const wrongBlockBlueprintAccepted = mem.observe({
    id: 'wrong_block_bp_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: { x: 10, y: 64, z: 10, shape: 'hut', block: 'minecraft:oak_planks', size: { x: 6, y: 4, z: 6 } },
    result: {
      status: 'done',
      code: 'blueprint_built',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 10, y: 64, z: 10 }, from: 'minecraft:air', to: 'minecraft:tnt' }],
        skipped: [],
      },
    },
  });
  const overWireCapCells = Array.from({ length: 2001 }, (_, dx) => ({
    pos: { x: dx, y: 64, z: 0 },
    from: 'minecraft:air',
    to: 'minecraft:oak_planks',
  }));
  const overWireCapAccepted = mem.observe({
    id: 'over_cap_bp_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, shape: 'floor', block: 'minecraft:oak_planks', size: { x: 2001, y: 1, z: 1 } },
    result: {
      status: 'done',
      code: 'blueprint_built',
      evidence: {
        completed: overWireCapCells.length,
        changed: overWireCapCells,
        skipped: [],
      },
    },
  });
  mem.register({
    id: 'seeded_1',
    name: 'Seeded Pillar',
    kind: 'pillar',
    cells: [{ x: 0, y: 64, z: 0, block: 'minecraft:oak_planks' }],
    complete: true,
  });
  const outOfBoundsClearAccepted = mem.observe({
    id: 'oob_clear_1',
    op: 'mc.clear_area',
    source: 'adapter',
    args: { x: 5, y: 64, z: 5, x2: 6, y2: 64, z2: 6, blocks: ['minecraft:oak_planks'] },
    result: {
      status: 'done',
      code: 'area_cleared',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 0, y: 64, z: 0 }, from: 'minecraft:oak_planks', to: 'minecraft:air' }],
        skipped: [],
      },
    },
  });
  const combinedOverCapSkipped = Array.from({ length: 2000 }, (_, i) => ({
    pos: { x: i + 1, y: 64, z: 0 },
    code: 'already_air',
  }));
  const overWireCapClearAccepted = mem.observe({
    id: 'over_cap_clear_1',
    op: 'mc.clear_area',
    source: 'adapter',
    args: { x: 0, y: 64, z: 0, x2: 2000, y2: 64, z2: 0, blocks: ['minecraft:oak_planks'] },
    result: {
      status: 'done',
      code: 'area_cleared',
      evidence: {
        completed: 1,
        changed: [{ pos: { x: 0, y: 64, z: 0 }, from: 'minecraft:oak_planks', to: 'minecraft:air' }],
        skipped: combinedOverCapSkipped,
      },
    },
  });
  return (
    nonAdapterAccepted === false &&
    outOfBoundsFillAccepted === false &&
    mismatchedCompletedAccepted === false &&
    outOfBoundsBlueprintAccepted === false &&
    duplicateBlueprintCellAccepted === false &&
    wrongBlockBlueprintAccepted === false &&
    overWireCapAccepted === false &&
    outOfBoundsClearAccepted === false &&
    overWireCapClearAccepted === false &&
    mem.recentBuilds.length === 1 &&
    mem.recentBuilds[0].id === 'seeded_1'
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
    args: { x: 0, y: 64, z: 0, x2: 2, y2: 64, z2: 3, block: 'minecraft:oak_planks' },
    landmark: { name: 'Oak Deck', kind: 'deck' },
    result: {
      status: 'done',
      code: 'area_filled',
      evidence: { completed: smallChanged.length, changed: smallChanged, skipped: [] },
    },
  });
  const t0Resolved = resolveLandmarks(
    { pos: { x: -2, y: 64, z: 1 }, look: { x: 1, y: 0, z: 0 }, looking_at: { x: 1, y: 64, z: 1 } },
    mem.recentBuilds,
  );
  const t0Passed =
    negativeControlVerified &&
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
    args: { x: 0, y: 64, z: 0, x2: 2, y2: 64, z2: 3, blocks: ['minecraft:oak_planks'] },
    result: {
      status: 'done',
      code: 'area_cleared',
      evidence: { completed: clearChanged.length, changed: clearChanged, skipped: [] },
    },
  });
  const postClearBoard = mem.blackboard({
    pos: { x: 0, y: 64, z: 1 },
    look: { x: 1, y: 0, z: 0 },
    looking_at: { x: 1, y: 64, z: 1 },
  });
  const t1Passed =
    negativeControlVerified &&
    t1Cleared === true &&
    mem.recentBuilds.length === 0 &&
    mem.pinned.length === 1 &&
    mem.pinned[0].name === 'Town Plaza' &&
    postClearBoard.pinned.length === 1;

  // Transition 2: wire-valid >96-cell (112 boundary cells <= 2000 wire cap) mc.blueprint 'hut'
  // registers all boundary cells, resolves via blackboard gaze, and evicts cleanly on matching >96-cell mc.clear_area.
  const hut = buildConfiguredHutEvidence();
  const t2Observed = mem.observe({
    id: 'bp_hut_1',
    op: 'mc.blueprint',
    source: 'adapter',
    args: {
      x: hut.origin.x,
      y: hut.origin.y,
      z: hut.origin.z,
      shape: hut.shape,
      block: hut.block,
      size: hut.size,
    },
    landmark: { name: 'Oak Watchhut', kind: 'hut' },
    result: {
      status: 'done',
      code: 'blueprint_built',
      evidence: {
        completed: hut.changed.length,
        changed: hut.changed,
        skipped: [],
      },
    },
  });
  const hutEntry = mem.recentBuilds.find(b => b.id === 'bp_hut_1') ?? null;
  const hutCellCount = hutEntry?.cells?.length ?? 0;
  const hutMaterialsOk = JSON.stringify(hutEntry?.materials ?? []) === JSON.stringify([hut.block]);
  const hutCompleteOk = hutEntry?.complete === true;
  const hutBoard = mem.blackboard({
    pos: { x: 7, y: 64, z: 12 },
    look: { x: 1, y: 0, z: 0 },
    looking_at: { x: 10, y: 65, z: 12 },
  });
  const hutSelectedOk = hutBoard.landmarks.selected === 'bp_hut_1';

  const hutClearChanged = hut.changed.map(row => ({
    pos: row.pos,
    from: hut.block,
    to: 'minecraft:air',
  }));
  const t2Cleared = mem.observe({
    id: 'clear_hut_1',
    op: 'mc.clear_area',
    source: 'adapter',
    args: {
      x: hut.origin.x,
      y: hut.origin.y,
      z: hut.origin.z,
      x2: hut.origin.x + hut.size.x - 1,
      y2: hut.origin.y + hut.size.y - 1,
      z2: hut.origin.z + hut.size.z - 1,
      blocks: [hut.block],
    },
    result: {
      status: 'done',
      code: 'area_cleared',
      evidence: {
        completed: hutClearChanged.length,
        changed: hutClearChanged,
        skipped: hut.interiorAirSkipped,
      },
    },
  });
  const t2EvictedOk = !mem.recentBuilds.some(b => b.id === 'bp_hut_1');
  const t2Passed =
    negativeControlVerified &&
    t2Observed === true &&
    hutCellCount === 112 &&
    hutCompleteOk &&
    hutMaterialsOk &&
    hutSelectedOk &&
    t2Cleared === true &&
    t2EvictedOk;

  const receipt = {
    single_material_recall: t0Passed,
    demolition_and_pin_survival: t1Passed,
    configured_area_cap_recall_and_clear: t2Passed,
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
      instrumentation_verified: negativeControlVerified,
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
      instrumentation_verified: negativeControlVerified,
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
      instrumentation_verified: negativeControlVerified,
      evidence: t2Passed
        ? 'Transition 2 passed: 112-cell wire-valid mc.blueprint hut registered, resolved via gaze, and evicted on matching mc.clear_area'
        : `Transition 2 failed: 112-cell configured-cap mc.blueprint hut / mc.clear_area dropped by WorldMemory.observe 96-cell ceiling (observed=${t2Observed}, remembered=${hutCellCount}/112, cleared=${t2Cleared})`,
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
  const testedSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  const verdict = evaluateBuildAndRecall();
  process.stdout.write(
    `${JSON.stringify({
      evaluator: 'build_and_recall_v1',
      tested_sha: testedSha,
      observations: verdict.observations,
    })}\n`,
  );
}

if (
  process.argv[1] &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
