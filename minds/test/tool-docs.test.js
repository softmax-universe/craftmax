import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkToolDocs, generateToolDocs, specRoot, outputPath } from '../../scripts/generate-tool-docs.mjs';

test('checked-in tool reference is deterministic and exactly matches the schemas', async () => {
  await checkToolDocs();
  assert.equal(await generateToolDocs(), await generateToolDocs());
  const docs = await readFile(outputPath, 'utf8');
  const index = JSON.parse(await readFile(join(specRoot, 'index.json'), 'utf8'));
  assert.equal((docs.match(/^### mc\.|^### menu\.|^### villager\./gm) ?? []).length, Object.keys(index.ops).length);
  for (const name of Object.keys(index.ops)) assert.ok(docs.includes(`### ${name}\n`));
  assert.ok(docs.includes('"additionalProperties": false'));
  assert.ok(docs.includes('"capabilities"'));
});

test('drift detection rejects edited docs, action constraints, shared definitions and action catalog', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'craftmax-tool-docs-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, 'spec'), output = join(dir, 'reference.md');
  await cp(specRoot, root, { recursive: true });
  const baseline = await generateToolDocs(root);
  await writeFile(output, baseline);
  await checkToolDocs(root, output);
  await writeFile(output, baseline + 'manual drift\n');
  await assert.rejects(checkToolDocs(root, output), /Tool reference drift/);
  await writeFile(output, baseline);
  for (const [file, mutate] of [
    ['ops/mc.dig.json', s => { s.properties.args.properties.x.maximum = 42; }],
    ['defs.json', s => { s.$defs.deadline_s.maximum = 59; }],
    ['index.json', s => { s.ops['mc.extra'] = s.ops['mc.dig']; }],
  ]) {
    const pathname = join(root, file), original = await readFile(pathname, 'utf8');
    const schema = JSON.parse(original); mutate(schema);
    await writeFile(pathname, JSON.stringify(schema));
    await assert.rejects(checkToolDocs(root, output), /Tool reference drift/);
    await writeFile(pathname, original);
  }
  // Formatting/key order alone is not semantic drift.
  const file = join(root, 'ops/mc.dig.json'), schema = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify(Object.fromEntries(Object.entries(schema).reverse())));
  await checkToolDocs(root, output);
});
