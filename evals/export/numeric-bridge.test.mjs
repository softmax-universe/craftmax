import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exportNumericTrajectories, FEATURE_SPEC, ACTION_VOCABULARY, SCHEMA_HASH, VOCABULARY_HASH } from './numeric-bridge.mjs';
import { exportTrajectories } from './trajectories.mjs';

const observation = () => ({ version: 'minecraft-observation-v1', features: {
  'position.x': 1.25, 'position.y': 64, 'position.z': -3, health: 20, onGround: true,
} });
function session(i = 0) {
  return { version: 1, seed: `seed-${i % 3}`, runId: `run-${i}`, sourceRevision: 'a'.repeat(40),
    model: { provider: 'fixture', name: 'recorded-planner', revision: 'v1' },
    provenance: { source: 'fixture', visibility: 'public', realPlayers: false },
    decisions: ['accepted', 'rejected', 'capped', 'repaired', 'accepted'].map(disposition => ({
      observation: observation(), action: 'mc.goto', disposition,
    })) };
}
const all = result => [...result.train, ...result.val];
const chat = sessions => sessions.map(s => ({ ...s, decisions: s.decisions.map(d => ({
  bodyObservation: 'explicit typed observation', mindSent: d.action, disposition: d.disposition,
})) }));
function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
  return value;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

test('fixed feature order, canonical operation IDs and hashes ignore envelope/key ordering', () => {
  const sessions = Array.from({ length: 50 }, (_, i) => session(i));
  const original = structuredClone(sessions);
  const result = exportNumericTrajectories(sessions);
  assert.deepEqual(exportNumericTrajectories(reverseKeys([...sessions].reverse())), result);
  assert.deepEqual(sessions, original);
  const row = all(result)[0].decisions[0];
  assert.deepEqual(row.observation, [1.25, 64, -3, 20, 1]);
  assert.equal(row.actionId, 13);
  assert.equal(ACTION_VOCABULARY.actions[row.actionId], 'mc.goto');
  assert.equal(SCHEMA_HASH, digest(reverseKeys(FEATURE_SPEC)));
  assert.equal(VOCABULARY_HASH, digest(reverseKeys(ACTION_VOCABULARY)));
  assert.equal(SCHEMA_HASH, '53e75653d38b4d24f987fe170cd756fd11efc288c2ae9d59792fb7e15cd0eaed');
  assert.equal(VOCABULARY_HASH, 'd80b5ea01a92671568b4c0baba49ed201811c0aec4272bbb3b791cd22d0a5ae0');
  assert.notEqual(digest({ ...FEATURE_SPEC, version: 'v2' }), SCHEMA_HASH);
  assert.notEqual(digest({ ...ACTION_VOCABULARY, actions: [...ACTION_VOCABULARY.actions].reverse() }), VOCABULARY_HASH);
  assert.throws(() => FEATURE_SPEC.features.push({}), TypeError);
  assert.throws(() => ACTION_VOCABULARY.actions.reverse(), TypeError);
  const ops = readdirSync(new URL('../../spec/v0.1/ops/', import.meta.url)).filter(n => n.startsWith('mc.')).map(n => n.slice(0, -5)).sort();
  assert.deepEqual(ACTION_VOCABULARY.actions, ops);
  for (const [actionId, action] of ACTION_VOCABULARY.actions.entries()) {
    const s = session(); s.decisions[0].action = action;
    assert.equal(all(exportNumericTrajectories([s]))[0].decisions[0].actionId, actionId);
  }
});

test('exact whole-game split parity with read-only chat exporter for seed/runId and fraction', () => {
  const sessions = Array.from({ length: 100 }, (_, i) => session(i));
  sessions[0].seed = 'a:b'; sessions[0].runId = 'c';
  sessions[1].seed = 'a'; sessions[1].runId = 'b:c';
  for (const validationFraction of [0, 0.2, 0.5, 1]) {
    const numeric = exportNumericTrajectories(sessions, { validationFraction });
    const text = exportTrajectories(chat(sessions), { validationFraction });
    assert.deepEqual(numeric.splitPolicy, text.splitPolicy);
    for (const partition of ['train', 'val']) {
      assert.deepEqual(numeric[partition].map(g => [g.gameId, g.split]), text[partition].map(g => [g.gameId, g.split]));
    }
  }
  const changed = structuredClone(sessions);
  changed.forEach(s => { s.sourceRevision = 'b'.repeat(40); s.model.revision = 'v2'; s.decisions.pop(); });
  assert.deepEqual(all(exportNumericTrajectories(changed)).map(g => [g.gameId, g.split]), all(exportNumericTrajectories(sessions)).map(g => [g.gameId, g.split]));
});

test('non-accepted candidates have context-only IDs and no label field, including all-context games', () => {
  const s = session();
  const rows = all(exportNumericTrajectories([s]))[0].decisions;
  assert.deepEqual(rows.filter(r => Object.hasOwn(r, 'actionId')).map(r => r.disposition), ['accepted', 'accepted']);
  for (const row of rows.slice(1, 4)) {
    assert.equal(row.contextOnly, true);
    assert.equal(row.candidateActionId, 13);
    assert.equal(Object.hasOwn(row, 'actionId'), false);
  }
  s.decisions = s.decisions.slice(1, 4);
  assert.equal(all(exportNumericTrajectories([s]))[0].decisions.some(r => Object.hasOwn(r, 'actionId')), false);
});

const invalid = [
  s => { s.decisions[0].action = 'mc.unknown'; },
  s => { s.decisions[1].action = 'unknown'; }, // excluded candidates still validated
  s => { s.decisions[0].action = 13; },
  s => { s.decisions[0].disposition = 'accepted-repaired'; },
  s => { s.decisions[0].observation = 'health: 20'; },
  s => { s.decisions[0].observation.version = 'unknown'; },
  s => { s.decisions[0].observation.features.extra = 1; },
  s => { delete s.decisions[0].observation.features.health; },
  s => { s.decisions[0].observation.features = [1, 2, 3, 20, 1]; },
  s => { s.decisions[0].observation.features.health = null; },
  s => { s.decisions[0].observation.features.health = '20'; },
  s => { s.decisions[0].observation.features.health = -1; },
  s => { s.decisions[0].observation.features.onGround = 1; },
  s => { s.decisions[0].ownerChat = 'private'; },
  s => { s.provenance.visibility = 'private'; },
  s => { s.provenance.realPlayers = true; },
  s => { s.provenance.source = 'real-player'; },
  s => { delete s.provenance; },
  s => { delete s.provenance.realPlayers; },
  s => { delete s.runId; },
  s => { s.sourceRevision = 'unknown'; },
  s => { delete s.model.revision; },
  s => { s.model.name = 'unknown'; },
  s => { s.version = 2; },
  s => { s.decisions = []; },
];

test('typed dimensions, numeric values, unknown fields/actions and unsafe provenance fail closed', () => {
  for (const mutate of invalid) {
    const s = session(); mutate(s);
    assert.throws(() => exportNumericTrajectories([session(1), s]), undefined, String(mutate));
  }
  for (const bad of [NaN, Infinity, -Infinity]) {
    const s = session(); s.decisions[0].observation.features['position.x'] = bad;
    assert.throws(() => exportNumericTrajectories([s]), /finite numeric/);
  }
  for (const validationFraction of [NaN, Infinity, -0.1, 1.1, '0.5']) {
    assert.throws(() => exportNumericTrajectories([session()], { validationFraction }));
  }
  assert.throws(() => exportNumericTrajectories([session(), session()]), /Duplicate game/);
  assert.throws(() => exportNumericTrajectories([]));
  for (const sparse of [Array(1), [session(1), , session(2)]]) {
    assert.throws(() => exportNumericTrajectories(sparse), /session fields/);
  }
  for (const decisions of [Array(1), [session().decisions[0], , session().decisions[1]]]) {
    assert.throws(() => exportNumericTrajectories([{ ...session(), decisions }]), /decision fields/);
  }
  const s = session(); s.decisions[0].observation.features.onGround = false;
  s.decisions[0].observation.features['position.x'] = -0;
  assert.deepEqual(all(exportNumericTrajectories([s]))[0].decisions[0].observation, [0, 64, -3, 20, 0]);
});

test('CLI validates every game before exclusive output creation and never overwrites', t => {
  const dir = mkdtempSync(join(tmpdir(), 'numeric-bridge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json'), output = join(dir, 'output.json');
  const cli = (out = output, ...args) => spawnSync(process.execPath, [new URL('./numeric-bridge.mjs', import.meta.url).pathname, input, out, ...args], { encoding: 'utf8' });
  for (const mutate of invalid) {
    const s = session(); mutate(s);
    writeFileSync(input, JSON.stringify([session(1), s]));
    assert.notEqual(cli().status, 0, String(mutate));
    assert.equal(existsSync(output), false);
  }
  for (const bytes of ['[NaN]', '[Infinity]', '[1e999]', '{']) {
    writeFileSync(input, bytes); assert.notEqual(cli().status, 0); assert.equal(existsSync(output), false);
  }
  const s = session();
  // JSON's valid exponent overflow reaches the finite-number check.
  writeFileSync(input, JSON.stringify([s]).replace('1.25', '1e999'));
  assert.notEqual(cli().status, 0); assert.equal(existsSync(output), false);
  writeFileSync(input, JSON.stringify([s]));
  assert.notEqual(cli(output, 'NaN').status, 0); assert.equal(existsSync(output), false);
  assert.equal(cli().status, 0);
  const bytes = readFileSync(output, 'utf8');
  assert.deepEqual(JSON.parse(bytes), exportNumericTrajectories([s]));
  assert.equal(statSync(output).mode & 0o777, 0o600);
  assert.notEqual(cli().status, 0);
  assert.equal(readFileSync(output, 'utf8'), bytes);
  assert.equal(cli(join(dir, 'second.json')).status, 0);
  assert.equal(readFileSync(join(dir, 'second.json'), 'utf8'), bytes);
  const inputBytes = readFileSync(input, 'utf8');
  assert.notEqual(cli(input).status, 0); assert.equal(readFileSync(input, 'utf8'), inputBytes);
});
