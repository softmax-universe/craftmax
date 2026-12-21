import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_DIR = join(HERE, '..');
const REPO_ROOT = resolve(LIB_DIR, '..');
const PACKS = readdirSync(join(LIB_DIR, 'packs')).filter(n => n.endsWith('.json')).sort()
  .map(n => JSON.parse(readFileSync(join(LIB_DIR, 'packs', n), 'utf8')));
const MANIFEST = { version: 1, runtime_target: 'js-sandbox-v1', skills: PACKS.flatMap(p => p.skills) };
const PATH_ID = /^[a-z][a-z0-9_-]{0,31}(\/[a-z][a-z0-9_-]{0,63}){1,2}$/;
// Fail closed before trial registration, including duplicates across different packs.
const seen = new Set();
for (const pack of PACKS) {
  assert.equal(pack.version, 1);
  assert.equal(pack.runtime_target, 'js-sandbox-v1');
  for (const {recipe} of pack.skills) {
    assert.match(recipe.id, PATH_ID);
    assert.ok(!seen.has(recipe.id), `duplicate id ${recipe.id}`);
    seen.add(recipe.id);
  }
}
const TARGET_PROFILE = JSON.parse(
  readFileSync(join(REPO_ROOT, 'examples/coglet-companion/minecraft-target.json'), 'utf8')
);

const RUNTIME_CANDIDATES = [
  process.env.COGLET_FACTORY_RUNTIME,
  join(REPO_ROOT, 'examples/coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs'),
  resolve(REPO_ROOT, '../coglet/sdk/factory-runtime/index.mjs'),
].filter(Boolean);

const RUNTIME_PATH = RUNTIME_CANDIDATES.find(p => existsSync(p)) || null;
const RUNTIME = RUNTIME_PATH ? await import(pathToFileURL(RUNTIME_PATH).href) : null;

test('manifest structure, sha256 digests, and minecraft-product Recipe invariants', () => {
  assert.equal(MANIFEST.version, 1);
  assert.equal(MANIFEST.runtime_target, 'js-sandbox-v1');
  assert.equal(MANIFEST.skills.length, 21);
  assert.ok(MANIFEST.skills.length <= 32, 'must fit within minecraft-product 32-skill cap');

  const ids = new Set();
  for (const entry of MANIFEST.skills) {
    const r = entry.recipe;
    assert.deepEqual(
      Object.keys(r).sort(),
      ['description', 'digest', 'id', 'kind', 'params_schema', 'target'],
      `Recipe for ${r.id} must match learned.rs #[serde(deny_unknown_fields)]`
    );
    assert.match(r.id, PATH_ID);
    assert.equal(entry.source_file, `${r.id}.js`);
    assert.ok(!ids.has(r.id), `duplicate id ${r.id}`);
    ids.add(r.id);
    assert.equal(r.kind, 'script');
    assert.equal(r.target, 'js-sandbox-v1');
    assert.ok(Buffer.byteLength(r.description, 'utf8') <= 512);
    assert.equal(r.params_schema?.type, 'object');
    assert.ok(Buffer.byteLength(JSON.stringify(r.params_schema), 'utf8') <= 2048);

    // Every non-optional required_op must exist in minecraft-target.json
    const opt = new Set(entry.optional_ops || []);
    for (const op of entry.required_ops) {
      if (!opt.has(op)) {
        assert.ok(
          Object.hasOwn(TARGET_PROFILE.primitives, op),
          `${r.id} declares ${op} without listing it in optional_ops or minecraft-target.json`
        );
      }
    }

    const code = readFileSync(join(LIB_DIR, entry.source_file), 'utf8');
    assert.ok(Buffer.byteLength(code, 'utf8') <= 16384, `${r.id} exceeds 16 KiB`);
    assert.match(code, /^\s*async\s+function\s+run\s*\(\s*ctx\s*,\s*params\s*\)/);
    const fn = new vm.Script(`(${code}\n)`).runInNewContext(Object.create(null));
    assert.equal(typeof fn, 'function');
    assert.equal(fn.constructor.name, 'AsyncFunction');
    assert.equal(fn.length, 2, `${r.id} must declare exactly (ctx, params) with no default initializer`);

    const actualDigest = `sha256:${createHash('sha256').update(code).digest('hex')}`;
    assert.equal(r.digest, actualDigest, `digest mismatch for ${r.id}`);
  }
});

// Real ground receipts report local support under evidence.ground.pos, not ground_y.
for (const id of ['survival/clear_foliage', 'survival/clear_trees', 'excavation/dig_pit']) {
  test(`${id} uses observed support below a hovering helper`, async () => {
    const code = readFileSync(join(LIB_DIR, `${id}.js`), 'utf8');
    const run = new vm.Script(`(${code}\n)`).runInNewContext(Object.create(null));
    for (const [params, expected] of [[{}, 64], [{floor_y: 60, surface_y: 60}, id.endsWith('clear_foliage') ? 64 : 60]]) {
      const clears = [];
      await run({
        state: () => ({pos: {x: 10, y: 70, z: 10}}), signal: {aborted: false},
        act: async (op, args) => {
          if (op === 'mc.clear_area') clears.push(args);
          return {status: 'done', evidence: {ground: {pos: {x: 10, y: 64, z: 10}, block: 'minecraft:stone'}, completed: 0}};
        },
      }, params);
      assert.ok(clears.length > 0);
      if (id.endsWith('dig_pit')) assert.equal(clears[0].y2, expected);
      else assert.equal(clears[0].floor_y, expected);
    }
  });
}

for (const entry of MANIFEST.skills) {
  test(
    `trialSkill passes for ${entry.recipe.id}`,
    { skip: !RUNTIME ? 'coglet factory-runtime not present in checkout' : false },
    async () => {
      const code = readFileSync(join(LIB_DIR, entry.source_file), 'utf8');
      const primitives = { ...TARGET_PROFILE.primitives };
      for (const op of entry.optional_ops || []) {
        primitives[op] = {};
      }
      const report = await RUNTIME.trialSkill(
        { ...entry.recipe, code },
        {
          primitives,
          initialState: { pos: { x: 10, y: 64, z: 10 }, hp: 20, playProfile: 'creative_sandbox' },
          params: {},

          maxActs: 64,
          timeoutMs: 1500,
        }
      );
      assert.equal(report.ok, true, `${entry.recipe.id} trialSkill failed: ${report.error}`);
      assert.ok(report.actsObserved > 0, `${entry.recipe.id} emitted 0 acts`);
      assert.equal(report.cancelledCleanly, true);
      // trialSkill deliberately owns its generic mock act. Use runSkill's actual
      // act hook as a second bounded trial so nested calls are validated, not ignored.
      let calls = 0;
      await RUNTIME.runSkill({ ...entry.recipe, code }, {
        primitives, params: {}, maxActs: 64, timeoutMs: 1500,
        state: () => ({ pos: { x: 10, y: 64, z: 10 }, hp: 20, playProfile: 'creative_sandbox' }),
        act: async (op, args) => {
          assert.ok(++calls <= 64);
          if (op === 'skill.call') {
            assert.match(args.id, PATH_ID);
            assert.ok(seen.has(args.id), 'nested skill must be installed');
            assert.ok(args.params === undefined || (args.params !== null && typeof args.params === 'object' && !Array.isArray(args.params)));
            assert.ok(Buffer.byteLength(JSON.stringify(args.params || {})) <= 4096);
          }
          return { ok: true, status: 'done', evidence: { completed: 1 } };
        },
      });
      assert.ok(calls > 0);
    }
  );
}
// Exercise the nested handler even though the starter scripts are currently leaves.
test('nested skill.call hook rejects unknown IDs and oversized parameters', {skip: !RUNTIME}, async () => {
  const code = 'async function run(ctx, params) { await ctx.act("skill.call", params); }';
  const artifact = {kind: 'script', target: 'js-sandbox-v1', code,
    digest: `sha256:${createHash('sha256').update(code).digest('hex')}`};
  let observed = 0;
  const run = params => RUNTIME.runSkill(artifact, {
    primitives: TARGET_PROFILE.primitives, params, maxActs: 1, timeoutMs: 1500,
    act: async (op, args) => {
      observed++;
      assert.equal(op, 'skill.call');
      assert.match(args.id, PATH_ID);
      assert.ok(seen.has(args.id), 'nested skill must be installed');
      assert.ok(Buffer.byteLength(JSON.stringify(args.params || {})) <= 4096, 'nested params too large');
      return {status: 'done'};
    },
  });
  await run({id: 'movement/dance_bob', params: {}});
  await assert.rejects(run({id: 'movement/missing', params: {}}));
  await assert.rejects(run({id: 'movement/dance_bob', params: {x: 'x'.repeat(4096)}}));
  assert.equal(observed, 3);
});
