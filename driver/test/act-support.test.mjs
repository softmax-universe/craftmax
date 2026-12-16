import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ACT_KINDS } from './fixtures/coworld-act-kinds.mjs';
import { MAPPINGS, generate, loadCatalog, operationTier, validateMappings } from '../scripts/act-support.mjs';

const root = new URL('../../', import.meta.url);
const catalog = loadCatalog();
const clone = () => structuredClone(MAPPINGS);

test('every frozen act is accounted exactly once, with an explicit class and reason', () => {
  validateMappings();
  assert.equal(MAPPINGS.length, ACT_KINDS.length);
  assert.deepEqual([...MAPPINGS.map(r => r.act)].sort(), [...ACT_KINDS].sort());
  assert.deepEqual([...new Set(MAPPINGS.map(r => r.support))].sort(), ['allay', 'client', 'golem', 'unsupported']);
  assert.ok(!MAPPINGS.some(r => ['reply', 'say'].includes(r.act)));
});

test('unknown, duplicate and missing acts fail closed, including duplicate vocabulary input', () => {
  assert.throws(() => validateMappings([...clone(), { ...MAPPINGS[0], act: 'invented' }]), /Unknown act/);
  assert.throws(() => validateMappings([...clone(), MAPPINGS[0]]), /Duplicate act/);
  assert.throws(() => validateMappings(clone().slice(1)), /Missing acts/);
  assert.throws(() => validateMappings(clone(), [...ACT_KINDS, ACT_KINDS[0]]), /Duplicate frozen act/);
});

test('bad classes, empty reasons, missing/duplicate/nonexistent and non-mc operations fail', () => {
  for (const change of [{ support: 'installed' }, { reason: '' }, { ops: [] },
    { ops: ['mc.stop', 'mc.stop'] }, { ops: ['mc.nonexistent'] }, { ops: ['villager.say'] }]) {
    const rows = clone(); Object.assign(rows[0], change);
    assert.throws(() => validateMappings(rows), /Invalid|Missing op|Nonexistent/);
  }
});

test('every mapped operation resolves canonical args, done evidence and the result envelope', () => {
  for (const op of new Set([...MAPPINGS.flatMap(r => r.ops), 'mc.reply'])) {
    const entry = catalog.ops[op];
    assert.ok(entry.schema.properties.args);
    assert.equal(entry.schema.$defs.done.properties.code.const, entry.done_code);
    const broken = structuredClone(catalog);
    delete broken.ops[op].schema.$defs.done;
    // reply is checked separately as a non-act by generation.
    assert.throws(() => generate(MAPPINGS, ACT_KINDS, broken), /Missing canonical args\/results/);
  }
  assert.ok(JSON.parse(readFileSync(new URL(`spec/v0.1/${catalog.result}`, root))));
});

test('required, optional and unknown tiers stay distinct and are not installed availability', () => {
  assert.equal(operationTier('mc.goto', catalog), 'required');
  for (const op of ['mc.collect', 'mc.clear_area', 'mc.till_sow', 'mc.attack', 'mc.give']) {
    assert.equal(operationTier(op, catalog), 'optional', op);
  }
  assert.equal(operationTier('mc.nonexistent', catalog), 'unknown');
  const unknown = structuredClone(catalog); delete unknown.tiers['mc.collect'];
  assert.match(generate(MAPPINGS, ACT_KINDS, unknown), /mc.collect: unknown/);
  const doc = generate();
  assert.match(doc, /Optional never means universally available/);
  assert.match(doc, /Even required operations need a current authenticated body advertisement/);
  assert.match(doc, /Missing ops refuse unsupported/);
});

test('flight, inventory and private moderated reply adaptations preserve bounded scope', () => {
  const byAct = Object.fromEntries(MAPPINGS.map(r => [r.act, r]));
  assert.deepEqual(byAct.walk_to.ops, ['mc.goto']);
  assert.match(byAct.goto.reason, /3D flight/);
  assert.deepEqual(byAct.transfer.ops, ['mc.take', 'mc.store']);
  assert.equal(byAct.till_sow.support, 'golem');
  assert.match(byAct.till_sow.reason, /at least two stacks/);
  assert.equal(byAct.attack.support, 'unsupported');
  const doc = generate();
  assert.match(doc, /Owner-private adapter-moderated reply only/);
  assert.match(doc, /no public say mapping/);
  assert.match(doc, /Issue #2 skill API acceptance remains open/);
  assert.match(doc, /result.schema.json/);
});

test('generation is stable regardless of row order and checked-in output is exact', () => {
  const doc = generate();
  assert.equal(generate([...MAPPINGS].reverse()), doc);
  assert.equal(generate(), doc);
  assert.equal(readFileSync(new URL('docs/act-support.md', root), 'utf8'), doc);
  const rows = doc.split('\n').filter(line => /^\| `/.test(line));
  assert.equal(rows.length, ACT_KINDS.length);
  assert.equal(new Set(rows.map(line => line.split('`')[1])).size, ACT_KINDS.length);
});

test('CLI --check is read-only, detects drift/missing output and rejects unknown flags offline', () => {
  const temp = mkdtempSync(join(tmpdir(), 'act-support-'));
  try {
    for (const dir of ['driver/scripts', 'driver/src', 'driver/test/fixtures', 'docs']) mkdirSync(join(temp, dir), { recursive: true });
    for (const file of ['driver/scripts/act-support.mjs', 'driver/src/act-mappings.mjs', 'driver/test/fixtures/coworld-act-kinds.mjs', 'docs/interface.md']) {
      cpSync(fileURLToPath(new URL(file, root)), join(temp, file));
    }
    cpSync(fileURLToPath(new URL('spec', root)), join(temp, 'spec'), { recursive: true });
    const run = (...args) => spawnSync(process.execPath, [join(temp, 'driver/scripts/act-support.mjs'), ...args], { encoding: 'utf8', cwd: temp });
    assert.equal(run('--check').status, 1);
    assert.equal(run().status, 0);
    const path = join(temp, 'docs/act-support.md');
    const before = readFileSync(path, 'utf8');
    assert.equal(run('--check').status, 0);
    assert.equal(readFileSync(path, 'utf8'), before);
    writeFileSync(path, before + '\n');
    const drift = run('--check');
    assert.equal(drift.status, 1);
    assert.match(drift.stderr, /drift/);
    assert.equal(readFileSync(path, 'utf8'), before + '\n');
    assert.equal(run('--bogus').status, 1);
    assert.equal(run('--check', '--check').status, 1);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});
