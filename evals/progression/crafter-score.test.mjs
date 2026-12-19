import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { scoreCrafter, ACHIEVEMENT_IDS, EPISODE_SCHEMA, MAX_FILE_BYTES, MAX_EPISODES } from './crafter-score.mjs';

const trust = { trustedObservers: ['world-observer'] };
function episode(i, success = false) {
  return {
    schema: EPISODE_SCHEMA, runId: `run-${i}`, seed: String(i), sourceRevision: 'a'.repeat(40),
    body: 'Pip', maxTicks: 1000,
    provenance: { kind: 'observed', source: 'rcon', observerId: 'world-observer', complete: true },
    achievements: Object.fromEntries(ACHIEVEMENT_IDS.map(id => [id, success ?
      { tick: 10, source: 'rcon', evidence: `observer recorded ${id} at tick 10` } : null])),
  };
}
const campaign = success => Array.from({ length: 10 }, (_, i) => episode(i, success));
const score = episodes => scoreCrafter(episodes, trust);

test('frozen manifest has all eleven ladder IDs and seven survival IDs', () => {
  assert.deepEqual(ACHIEVEMENT_IDS, ['log', 'planks', 'crafting_table', 'wooden_pickaxe', 'cobblestone',
    'stone_pickaxe', 'iron_ore', 'furnace', 'iron_ingot', 'iron_pickaxe', 'diamond', 'eat', 'sleep',
    'kill_zombie', 'kill_skeleton', 'plant', 'trade', 'place_torch']);
  assert.ok(Object.isFrozen(ACHIEVEMENT_IDS));
});

test('zero and all-success endpoints are exactly 0 and 100', () => {
  for (const [success, expected] of [[false, 0], [true, 100]]) {
    const result = score(campaign(success));
    assert.equal(result.score, expected);
    assert.equal(result.episodes, 10);
    assert.deepEqual(Object.values(result.rates), Array(18).fill(Number(success)));
  }
});

test('geometric mean uses achievement rates, not per-episode scores; does not mutate', () => {
  const episodes = campaign(false);
  for (let i = 0; i < 5; i++) episodes[i].achievements.log = episode(i, true).achievements.log;
  const before = JSON.stringify(episodes);
  const result = score(episodes);
  assert.equal(result.rates.log, 0.5);
  assert.ok(Math.abs(result.score - (51 ** (1 / 18) - 1)) < 1e-12);
  assert.equal(JSON.stringify(episodes), before);
  assert.deepEqual(score([...episodes].reverse()), result);
});

test('ten unique episodes required; duplicate identity rejects even with different seed/body', () => {
  assert.throws(() => score(campaign(false).slice(0, 9)), /10/);
  assert.throws(() => score(Array.from({ length: MAX_EPISODES + 1 }, (_, i) => episode(i))), /1000/);
  const episodes = campaign(false);
  episodes[9].runId = episodes[0].runId;
  assert.throws(() => score(episodes), /duplicate/);
  assert.throws(() => score(null), /episodes/);
});

test('unknown, missing and model-only achievement claims cannot count', () => {
  for (const mutate of [
    e => { e.achievements.claimed_diamond = { tick: 1 }; },
    e => { delete e.achievements.log; },
    e => { e.reported = ['diamond']; },
    e => { e.achievements.diamond = true; },
    e => { e.achievements.diamond = { tick: 1, source: 'model', evidence: 'I got a diamond' }; },
    e => { e.achievements.diamond = { tick: 1, source: 'rcon', evidence: '' }; },
    e => { e.achievements.diamond = { tick: 1, source: 'rcon', evidence: ' '.repeat(10) }; },
    e => { e.achievements.diamond = { tick: 1, source: 'rcon', evidence: 'x'.repeat(4097) }; },
  ]) {
    const episodes = campaign(false); mutate(episodes[0]);
    assert.throws(() => score(episodes));
  }
});

test('ticks must be safe integers within the observed episode horizon', () => {
  for (const value of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 1001, '1', null]) {
    const episodes = campaign(true); episodes[0].achievements.log.tick = value;
    assert.throws(() => score(episodes), /tick/);
  }
  for (const value of [0, 1000]) {
    const episodes = campaign(true); episodes[0].achievements.log.tick = value;
    assert.equal(score(episodes).score, 100);
  }
});

test('complete trusted observed provenance is mandatory, including zero-success episodes', () => {
  assert.throws(() => scoreCrafter(campaign(false)), /trusted observers/);
  assert.throws(() => scoreCrafter(campaign(false), { trustedObservers: [''] }));
  for (const mutate of [
    e => { e.provenance.kind = 'model'; }, e => { e.provenance.source = 'model'; },
    e => { e.provenance.observerId = 'unknown'; }, e => { e.provenance.complete = false; },
    e => { e.provenance.trusted = true; }, e => { delete e.provenance; },
    e => { e.sourceRevision = 'unknown'; }, e => { e.seed = 123; },
    e => { e.maxTicks = 0; }, e => { e.body = ''; }, e => { e.runId = ''; },
    e => { e.schema = 'ladder-result'; }, e => { e.achievements = []; },
  ]) {
    const episodes = campaign(false); mutate(episodes[0]);
    assert.throws(() => score(episodes));
  }
});

const script = fileURLToPath(new URL('./crafter-score.mjs', import.meta.url));
function withDirectory(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'crafter-score-'));
  try {
    for (const e of campaign(true)) writeFileSync(join(dir, `${e.runId}.json`), JSON.stringify(e));
    fn(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const cli = (dir, args = ['--trusted-observers', 'world-observer']) =>
  spawnSync(process.execPath, [script, dir, ...args], { encoding: 'utf8', timeout: 10000 });
const refused = result => {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /refused/);
};

test('CLI directory integration prints only score, episodes, rates', () => withDirectory(dir => {
  const result = cli(dir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), score(campaign(true)));
  refused(cli(dir, []));
  refused(cli(dir, ['--trusted-observers', 'model-author']));
  refused(cli(dir, ['--trusted-observers', 'world-observer', '--live']));
}));

test('CLI rejects malformed JSON and oversized inputs without echoing private input', () => withDirectory(dir => {
  const file = join(dir, 'run-0.json');
  writeFileSync(file, '{private-secret');
  const bad = cli(dir); refused(bad); assert.ok(!bad.stderr.includes('private-secret'));
  writeFileSync(file, ' '.repeat(MAX_FILE_BYTES + 1));
  refused(cli(dir));
  writeFileSync(file, Buffer.from([0xff])); refused(cli(dir));
}));

test('CLI rejects symlinks, missing files/directories, too few and duplicate episodes', () => withDirectory(dir => {
  writeFileSync(join(dir, 'run-9.json'), JSON.stringify(episode(0)));
  refused(cli(dir));
  rmSync(join(dir, 'run-9.json')); refused(cli(dir));
  symlinkSync(join(dir, 'run-0.json'), join(dir, 'run-9.json')); refused(cli(dir));
  refused(cli(join(dir, 'absent')));
  refused(cli(join(dir, 'run-0.json')));
}));
