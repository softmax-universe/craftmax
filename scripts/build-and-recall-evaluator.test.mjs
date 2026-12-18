import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { WorldMemory } from '../connector/world-memory.mjs';
import {
  buildMultiMaterialCottageEvidence,
  evaluateBuildAndRecall,
  verifyBuildAndRecallNegativeControl,
} from './build-and-recall-evaluator.mjs';

class BlueprintCapableMemory extends WorldMemory {
  observe({ id, op, args, source, result, landmark }) {
    if (source !== 'adapter' || !['done', 'failed', 'cancelled', 'timed_out'].includes(result?.status)) {
      return false;
    }
    const e = result.evidence;
    if (
      !e ||
      !Array.isArray(e.changed) ||
      !Array.isArray(e.skipped) ||
      e.completed !== e.changed.length ||
      e.changed.length + e.skipped.length > 4096
    ) {
      return false;
    }
    if (op === 'mc.blueprint' && args?.size) {
      const cells = e.changed
        .filter(r => typeof r?.to === 'string' && !['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(r.to))
        .map(r => ({ ...r.pos, block: r.to }));
      return this.register({
        id,
        name: landmark?.name ?? `${args.shape ?? 'structure'}`,
        kind: landmark?.kind ?? args.shape ?? 'structure',
        cells,
        complete: result.status === 'done' && e.skipped.length === 0,
      });
    }
    return super.observe({ id, op, args, source, result, landmark });
  }
}

test('build_and_recall_v1 enforces adapter negative controls, passes transitions 0..1, and discriminates transition 2', () => {
  assert.equal(verifyBuildAndRecallNegativeControl(), true);
  assert.equal(buildMultiMaterialCottageEvidence().changed.length, 120);

  const live = evaluateBuildAndRecall();
  assert.equal(live.receipt.single_material_recall, true);
  assert.equal(live.receipt.demolition_and_pin_survival, true);
  assert.equal(live.receipt.negative_control_verified, true);
  assert.equal(live.observations.length, 4);
  assert.equal(live.observations[0].outcome, 'pass');
  assert.equal(live.observations[1].outcome, 'pass');

  const repaired = evaluateBuildAndRecall({ MemoryClass: BlueprintCapableMemory });
  assert.equal(repaired.passed, true);
  assert.equal(repaired.observations[2].outcome, 'pass');
  assert.equal(repaired.observations[3].outcome, 'pass');
});

test('build-and-recall-evaluator CLI --json binds exact git HEAD SHA', () => {
  const expectedSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const raw = execFileSync(process.execPath, ['scripts/build-and-recall-evaluator.mjs', '--json'], {
    encoding: 'utf8',
  });
  const parsed = JSON.parse(raw);
  assert.equal(parsed.evaluator, 'build_and_recall_v1');
  assert.equal(parsed.tested_sha, expectedSha);
  assert.equal(Array.isArray(parsed.observations), true);
  assert.equal(parsed.observations.length, 4);
});
