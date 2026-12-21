import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB_DIR = join(HERE, '..');
const REPO_ROOT = resolve(LIB_DIR, '..', '..');
const MANIFEST = JSON.parse(readFileSync(join(LIB_DIR, 'manifest.json'), 'utf8'));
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
  assert.ok(Array.isArray(MANIFEST.skills) && MANIFEST.skills.length >= 16);
  assert.ok(MANIFEST.skills.length <= 32, 'must fit within minecraft-product 32-skill cap');

  const ids = new Set();
  for (const entry of MANIFEST.skills) {
    const r = entry.recipe;
    assert.deepEqual(
      Object.keys(r).sort(),
      ['description', 'digest', 'id', 'kind', 'params_schema', 'target'],
      `Recipe for ${r.id} must match learned.rs #[serde(deny_unknown_fields)]`
    );
    assert.match(r.id, /^learned_[a-z_]+$/);
    assert.ok(r.id.length <= 64);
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
    }
  );
}
