import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorldMemory, bounds, point } from '../connector/world-memory.mjs';
import {
  buildConfiguredHutEvidence,
  evaluateBuildAndRecall,
  verifyBuildAndRecallNegativeControl,
} from './build-and-recall-evaluator.mjs';

const keys = ['x', 'y', 'z'];
const cellKey = p => keys.map(k => p[k]).join(',');
const inside = (p, b) => point(p) && keys.every(k => p[k] >= b.min[k] && p[k] <= b.max[k]);
const air = b => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(b);

class ConfiguredAreaCapMemory extends WorldMemory {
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
      e.changed.length > 2000 ||
      e.skipped.length > 2000 ||
      e.changed.length + e.skipped.length > 2000
    ) {
      return false;
    }
    const b =
      op === 'mc.blueprint' && point(args?.size) && keys.every(k => args.size[k] >= 1)
        ? { min: args, max: Object.fromEntries(keys.map(k => [k, args[k] + args.size[k] - 1])) }
        : bounds([args, { x: args?.x2, y: args?.y2, z: args?.z2 }]);
    if (!point(b.min) || !point(b.max)) return false;
    const seen = new Set();
    for (const row of [...e.changed, ...e.skipped]) {
      if (!inside(row?.pos, b) || !keys.every(k => Number.isSafeInteger(row.pos[k])) || seen.has(cellKey(row.pos))) {
        return false;
      }
      seen.add(cellKey(row.pos));
    }
    if (op === 'mc.clear_area') {
      const removed = e.changed
        .filter(r => !air(r.from) && air(r.to) && (!args.blocks || args.blocks.includes(r.from)) && r.pos.y > (args.floor_y ?? -Infinity))
        .map(r => r.pos);
      removed.push(...e.skipped.filter(r => r.code === 'already_air' && r.pos.y > (args.floor_y ?? -Infinity)).map(r => r.pos));
      return this.clear(removed);
    }
    if (!['mc.fill_area', 'mc.blueprint'].includes(op)) return false;
    const cells = e.changed.filter(r => r.to === args.block && !air(r.to)).map(r => ({ ...r.pos, block: r.to }));
    return this.register({
      id,
      name: landmark?.name ?? `${args.block?.replace('minecraft:', '').replaceAll('_', ' ')} ${args.shape ?? 'structure'}`,
      kind: landmark?.kind ?? args.shape ?? 'structure',
      cells,
      complete: result.status === 'done' && e.skipped.length === 0,
    });
  }
}

test('build_and_recall_v1 transition 2 fixture satisfies strict v0.1 mc.blueprint & mc.clear_area wire schemas', () => {
  const hut = buildConfiguredHutEvidence();
  assert.equal(hut.changed.length, 112);
  assert.equal(hut.interiorAirSkipped.length, 32);
  assert.equal(hut.changed.length + hut.interiorAirSkipped.length, 144);
  const blueprintSpec = JSON.parse(
    readFileSync(new URL('../spec/v0.1/ops/mc.blueprint.json', import.meta.url), 'utf8'),
  );
  const clearSpec = JSON.parse(
    readFileSync(new URL('../spec/v0.1/ops/mc.clear_area.json', import.meta.url), 'utf8'),
  );
  const defsSpec = JSON.parse(
    readFileSync(new URL('../spec/v0.1/defs.json', import.meta.url), 'utf8'),
  );
  const allowedShapes = blueprintSpec.properties.args.properties.shape.enum;
  const requiredArgs = blueprintSpec.properties.args.required;
  const maxChanged = defsSpec.$defs.changed.maxItems;
  const maxSkipped = defsSpec.$defs.skipped.maxItems;
  const allowedSkipCodes = defsSpec.$defs.skipped.items.properties.code.enum;
  const resourceRe = new RegExp(defsSpec.$defs.resource_id.pattern);

  const wireArgs = {
    x: hut.origin.x,
    y: hut.origin.y,
    z: hut.origin.z,
    shape: hut.shape,
    block: hut.block,
    size: hut.size,
  };
  for (const key of requiredArgs) {
    assert.equal(Object.hasOwn(wireArgs, key), true, `missing required mc.blueprint arg ${key}`);
  }
  assert.equal(allowedShapes.includes(hut.shape), true);
  assert.equal(resourceRe.test(hut.block), true);
  assert.equal(hut.changed.length <= maxChanged, true);
  assert.equal(hut.interiorAirSkipped.length <= maxSkipped, true);
  assert.equal(hut.interiorAirSkipped.every(s => allowedSkipCodes.includes(s.code)), true);
  assert.equal(blueprintSpec.$defs.done.properties.code.const, 'blueprint_built');
  assert.equal(clearSpec.$defs.done.properties.code.const, 'area_cleared');
  assert.equal(Object.hasOwn(clearSpec.properties.args.properties, 'blocks'), true);
});

test('build_and_recall_v1 enforces adapter negative controls, passes transitions 0..1, and discriminates transition 2', () => {
  assert.equal(verifyBuildAndRecallNegativeControl(), true);

  const live = evaluateBuildAndRecall();
  assert.equal(live.receipt.single_material_recall, true);
  assert.equal(live.receipt.demolition_and_pin_survival, true);
  assert.equal(live.receipt.negative_control_verified, true);
  assert.equal(live.observations.length, 4);
  assert.equal(live.observations[0].outcome, 'pass');
  assert.equal(live.observations[1].outcome, 'pass');

  const repaired = evaluateBuildAndRecall({ MemoryClass: ConfiguredAreaCapMemory });
  assert.equal(repaired.passed, true);
  assert.equal(repaired.observations[2].outcome, 'pass');
  assert.equal(repaired.observations[3].outcome, 'pass');
});

test('build-and-recall-evaluator CLI --json works across symlinked paths and external cwd', t => {
  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const scriptPath = fileURLToPath(new URL('./build-and-recall-evaluator.mjs', import.meta.url));
  const expectedSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();

  const tmp = mkdtempSync(join(tmpdir(), 'build-recall-cli-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const linkedScript = join(tmp, 'eval-link.mjs');
  symlinkSync(scriptPath, linkedScript);

  const raw = execFileSync(process.execPath, [linkedScript, '--json'], {
    cwd: tmp,
    encoding: 'utf8',
  });
  const parsed = JSON.parse(raw);
  assert.equal(parsed.evaluator, 'build_and_recall_v1');
  assert.equal(parsed.tested_sha, expectedSha);
  assert.equal(Array.isArray(parsed.observations), true);
  assert.equal(parsed.observations.length, 4);
});
