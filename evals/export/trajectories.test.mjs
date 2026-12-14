import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { exportTrajectories } from './trajectories.mjs';

function session(i = 0) {
  return { version: 1, seed: `seed-${i % 3}`, runId: `run-${i}`, sourceRevision: 'a'.repeat(40),
    model: { provider: 'fixture', name: 'recorded-planner', revision: 'v1' },
    provenance: { source: 'fixture', visibility: 'public', realPlayers: false },
    decisions: ['accepted', 'rejected', 'capped', 'repaired', 'accepted'].map((disposition, turn) => ({
      bodyObservation: `visible-${turn}`, mindSent: `${disposition}-plan-${turn}`, disposition,
    })) };
}
const all = result => [...result.train, ...result.val];

test('whole seed/run games are isolated, deterministic and independent of input order or metadata', () => {
  const sessions = Array.from({ length: 100 }, (_, i) => session(i));
  const original = structuredClone(sessions);
  const result = exportTrajectories(sessions);
  assert.ok(result.train.length > 0 && result.val.length > 0);
  const trainIds = new Set(result.train.map(g => g.gameId));
  assert.equal(result.val.some(g => trainIds.has(g.gameId)), false);
  assert.equal(all(result).length, 100);
  for (const game of all(result)) {
    assert.equal(game.messages.length, 10);
    assert.equal(game.sourceRevision, 'a'.repeat(40));
    assert.deepEqual(game.model, sessions[0].model);
  }
  assert.deepEqual(exportTrajectories([...sessions].reverse()), result);
  const changed = sessions.map(s => ({ ...s, sourceRevision: 'b'.repeat(40), model: { ...s.model, revision: 'v2' } }));
  assert.deepEqual(all(exportTrajectories(changed)).map(g => [g.gameId, g.split]), all(result).map(g => [g.gameId, g.split]));
  assert.deepEqual(sessions, original);
});

test('only accepted mind output is an assistant label; bad plans survive only as context', () => {
  const game = all(exportTrajectories([session()]))[0];
  assert.deepEqual(game.messages.filter(m => m.role === 'assistant').map(m => m.content), ['accepted-plan-0', 'accepted-plan-4']);
  for (const status of ['rejected', 'capped', 'repaired']) {
    const message = game.messages.find(m => m.content.includes(`${status}-plan`));
    assert.equal(message.role, 'user');
    assert.equal(JSON.parse(message.content).contextOnly, true);
    assert.equal(JSON.parse(message.content).disposition, status);
  }
  assert.equal(game.messages[0].content, 'visible-0');
});

test('missing/unknown run, source revision and complete model record fail closed', () => {
  for (const field of ['runId', 'sourceRevision', 'model']) {
    const s = session(); delete s[field];
    assert.throws(() => exportTrajectories([s]), /session/);
  }
  for (const field of ['runId', 'sourceRevision']) {
    for (const value of ['', ' ', 'unknown', null]) {
      const s = session(); s[field] = value;
      assert.throws(() => exportTrajectories([s]));
    }
  }
  for (const field of ['provider', 'name', 'revision']) {
    const s = session(); delete s.model[field];
    assert.throws(() => exportTrajectories([s]), /model/);
    s.model[field] = 'unknown';
    assert.throws(() => exportTrajectories([s]), /model/);
  }
});

test('private, real-player, unknown and implicit provenance are refused', () => {
  for (const source of ['real-player', 'unknown', '', null]) {
    const s = session(); s.provenance.source = source;
    assert.throws(() => exportTrajectories([s]), /provenance/);
  }
  for (const [field, value] of [['visibility', 'private'], ['visibility', 'unknown'], ['realPlayers', true], ['realPlayers', 'false']]) {
    const s = session(); s.provenance[field] = value;
    assert.throws(() => exportTrajectories([s]), /provenance/);
  }
  const s = session(); delete s.provenance.realPlayers;
  assert.throws(() => exportTrajectories([s]), /provenance/);
  s.provenance = undefined;
  assert.throws(() => exportTrajectories([s]), /provenance/);
  const good = session(); good.provenance.source = 'eval';
  assert.equal(all(exportTrajectories([good])).length, 1);
});

test('duplicate/partial games, ambiguous dispositions and extra data are not silently admitted', () => {
  assert.throws(() => exportTrajectories([session(), session()]), /Duplicate game/);
  for (const disposition of [null, 'unknown', 'accepted-repaired', '']) {
    const s = session(); s.decisions[0].disposition = disposition;
    assert.throws(() => exportTrajectories([s]), /disposition/);
  }
  const s = session(); s.ownerChat = 'private';
  assert.throws(() => exportTrajectories([s]), /session/);
  delete s.ownerChat; s.decisions[0].privilegedWorld = 'hidden';
  assert.throws(() => exportTrajectories([s]), /decision/);
  delete s.decisions[0].privilegedWorld; s.decisions = [];
  assert.throws(() => exportTrajectories([s]), /decisions/);
});

test('tuple encoding avoids game-ID delimiter collisions and split endpoints work', () => {
  const a = session(); a.seed = 'a:b'; a.runId = 'c';
  const b = session(); b.seed = 'a'; b.runId = 'b:c';
  assert.equal(exportTrajectories([a, b], { validationFraction: 0 }).train.length, 2);
  assert.equal(exportTrajectories([a, b], { validationFraction: 1 }).val.length, 2);
  for (const value of [NaN, Infinity, -0.1, 1.1, '0.5']) assert.throws(() => exportTrajectories([a], { validationFraction: value }));
});

test('CLI writes deterministic offline exports and leaves no output on invalid input', t => {
  const dir = mkdtempSync(join(tmpdir(), 'trajectories-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json');
  const output = join(dir, 'output.json');
  const cli = (out = output) => spawnSync(process.execPath, [new URL('./trajectories.mjs', import.meta.url).pathname, input, out], { encoding: 'utf8' });
  const bad = session(); delete bad.runId;
  writeFileSync(input, JSON.stringify([session(1), bad]));
  const failed = cli();
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /session/);
  assert.equal(existsSync(output), false);
  writeFileSync(input, JSON.stringify([session()]));
  assert.equal(cli().status, 0);
  const bytes = readFileSync(output, 'utf8');
  assert.deepEqual(JSON.parse(bytes), exportTrajectories([session()]));
  assert.notEqual(cli().status, 0); // Never overwrite an export.
  assert.equal(readFileSync(output, 'utf8'), bytes);
  assert.equal(cli(join(dir, 'second.json')).status, 0);
  assert.equal(readFileSync(join(dir, 'second.json'), 'utf8'), bytes);
  assert.notEqual(cli(input).status, 0);
});
