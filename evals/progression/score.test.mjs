import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNG_IDS, RUNGS, compareEpisodes, rankEpisodes, rungCommands, scoreEpisode } from './score.mjs';

const BODY = 'Golem_1';
const MAX = 24000;
const PASS = 'Test passed, count: 1';
const ev = (rung, tick, n = 0) => ({ rung, tick, command: rungCommands(rung, BODY)[n], response: PASS });
// rungs: list of rung indexes, tick: the tick every one of them unlocked at (deepest tick = tick).
const episode = (rungs, tick, extra = {}) => scoreEpisode({
  maxTicks: MAX, body: BODY, evidence: rungs.map(i => ev(RUNG_IDS[i], tick)), ...extra,
});

test('ladder has 11 rungs worth 2^i in the documented order', () => {
  assert.deepEqual(RUNG_IDS, ['log', 'planks', 'crafting_table', 'wooden_pickaxe', 'cobblestone', 'stone_pickaxe',
    'iron_ore', 'furnace', 'iron_ingot', 'iron_pickaxe', 'diamond']);
  const all = episode([...RUNG_IDS.keys()], 100);
  assert.equal(all.score, 1000 * 2047 + (MAX - 100));
  assert.equal(all.deepestRung, 10);
});

test('empty evidence scores 0 and has no deepest tick', () => {
  const r = scoreEpisode({ maxTicks: MAX, body: BODY });
  assert.equal(r.score, 0);
  assert.equal(r.deepestRung, -1);
  assert.equal(r.deepestTick, null);
});

test('a rung reported by the mind but absent from RCON evidence scores 0', () => {
  const r = scoreEpisode({ maxTicks: MAX, body: BODY, reported: ['log', 'planks', 'diamond'], evidence: [ev('log', 50)] });
  assert.deepEqual(r.unlocked, ['log']);
  assert.equal(r.score, 1000 * 1 + (MAX - 50));
  assert.deepEqual(r.unverifiedReported, ['planks', 'diamond']);
  assert.equal(r.milestoneTick[10], null);
  const none = scoreEpisode({ maxTicks: MAX, body: BODY, reported: RUNG_IDS });
  assert.equal(none.score, 0);
});

test('evidence whose command, response, tick or rung is not valid never unlocks', () => {
  const bad = [
    { ...ev('diamond', 10), command: 'say diamond' },
    { ...ev('diamond', 10), command: rungCommands('log', BODY)[0] },
    { ...ev('diamond', 10, 0), command: rungCommands('diamond', 'Someone_else')[0] },
    { ...ev('diamond', 10), response: 'Test failed' },
    { ...ev('diamond', 10), response: undefined },
    { ...ev('diamond', -1) },
    { ...ev('diamond', 1.5) },
    { ...ev('diamond', 10), rung: 'netherite' },
  ];
  const r = scoreEpisode({ maxTicks: MAX, body: BODY, evidence: bad });
  assert.equal(r.score, 0);
  assert.equal(r.rejectedEvidence.length, bad.length);
});

test('a rung unlocks once, at its earliest passing tick, and keeps the RCON line that proved it', () => {
  const r = scoreEpisode({ maxTicks: MAX, body: BODY, evidence: [ev('log', 90), ev('log', 40, 0), ev('log', 70)] });
  assert.equal(r.milestoneTick[0], 40);
  assert.equal(r.rcon[0].command, rungCommands('log', BODY)[0]);
  assert.equal(r.score, 1000 + (MAX - 40));
});

test('alternative checks for a rung both unlock it', () => {
  assert.ok(RUNGS[4].checks.length > 1);
  const r = scoreEpisode({ maxTicks: MAX, body: BODY, evidence: [ev('cobblestone', 300, 1)] });
  assert.deepEqual(r.unlocked, ['cobblestone']);
});

test('the deepest tick is the tick of the deepest unlocked rung', () => {
  const r = scoreEpisode({ maxTicks: MAX, body: BODY, evidence: [ev('log', 10), ev('planks', 20), ev('crafting_table', 5)] });
  assert.equal(r.deepestRung, 2);
  assert.equal(r.deepestTick, 5);
});

test('tick term never goes negative past maxTicks', () => {
  const r = scoreEpisode({ maxTicks: 100, body: BODY, evidence: [ev('log', 500)] });
  assert.equal(r.score, 1000);
});

test('for every pair of rung sets the higher deepest rung wins, regardless of ticks', () => {
  // All 2047 non-empty rung sets. Worst case: the higher set unlocked at the last tick, the lower set at tick 0.
  const subsets = Array.from({ length: 2 ** 11 - 1 }, (_, m) => m + 1);
  const rungs = m => RUNG_IDS.map((_, i) => i).filter(i => m & (1 << i));
  const deepest = m => 31 - Math.clz32(m);
  const build = (m, t, max) => scoreEpisode({ maxTicks: max, body: BODY, evidence: rungs(m).map(i => ev(RUNG_IDS[i], t)) });
  const slow = new Map(subsets.map(m => [m, build(m, MAX, MAX)]));
  const fast = new Map(subsets.map(m => [m, build(m, 0, MAX)]));
  // Raw score agrees while the tick term cannot cross a rung boundary (maxTicks < 1000).
  const rawSlow = new Map(subsets.map(m => [m, build(m, 999, 999).score]));
  const rawFast = new Map(subsets.map(m => [m, build(m, 0, 999).score]));
  let pairs = 0;
  for (const a of subsets) {
    for (const b of subsets) {
      if (deepest(a) <= deepest(b)) continue;
      pairs++;
      assert.ok(compareEpisodes(slow.get(a), fast.get(b)) < 0, `set ${a} must beat ${b}`);
      assert.ok(rawSlow.get(a) > rawFast.get(b), `raw score ${a} must beat ${b}`);
    }
  }
  assert.ok(pairs > 1_000_000);
});

test('one rung higher beats every mix of lower rungs', () => {
  for (let k = 1; k < 11; k++) {
    const lower = episode([...Array(k).keys()], 0);
    const higher = episode([k], MAX);
    assert.ok(compareEpisodes(higher, lower) < 0);
  }
});

test('equal rung sets rank by earlier deepest tick', () => {
  const rungs = [0, 1, 2, 3];
  const early = episode(rungs, 100);
  const late = episode(rungs, 900);
  assert.equal(early.rungSum, late.rungSum);
  assert.ok(early.score > late.score);
  assert.deepEqual(rankEpisodes([late, early]), [early, late]);
  assert.equal(compareEpisodes(early, early), 0);
});

test('rankEpisodes orders by rung set first, then tick, and is stable', () => {
  const a = episode([0, 1], 10), b = episode([0, 1, 2], 20000), c = episode([0, 1, 2], 30);
  assert.deepEqual(rankEpisodes([a, b, c]), [c, b, a]);
});

test('invalid inputs throw', () => {
  assert.throws(() => scoreEpisode({ maxTicks: 0, body: BODY }), TypeError);
  assert.throws(() => scoreEpisode({ maxTicks: MAX, body: BODY, evidence: 'x' }), TypeError);
  assert.throws(() => rungCommands('log', 'bad body; op me'), TypeError);
});

test('achievements.json has the frozen 11 rungs and each rung has an RCON check', () => {
  const doc = JSON.parse(readFileSync(new URL('./achievements.json', import.meta.url), 'utf8'));
  assert.equal(doc.rungs.length, 11);
  for (const r of doc.rungs) assert.ok(r.checks.length >= 1 && r.checks.every(c => /^#?minecraft:[a-z_/]+$/.test(c)), r.id);
});

const tune = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./tune.mjs', import.meta.url)), ...args], { encoding: 'utf8' });

test('tune.mjs --check passes on the committed pin', () => {
  const r = tune('--check');
  assert.equal(r.status, 0, r.stderr);
});

test('tune.mjs --check exits non-zero after a value is hand-edited', () => {
  const doc = JSON.parse(readFileSync(new URL('./baseline-tuning.json', import.meta.url), 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'tune-'));
  const edits = {
    flag: d => { d.baselines.miner.tuned = !d.baselines.miner.tuned; },
    order: d => { d.baselines.scrounger.priority.reverse(); },
    seed: d => { d.seeds.heldOut.push(7); },
  };
  for (const [name, edit] of Object.entries(edits)) {
    const copy = structuredClone(doc);
    edit(copy);
    const file = join(dir, `${name}.json`);
    writeFileSync(file, JSON.stringify(copy));
    const r = tune('--check', '--file', file);
    assert.notEqual(r.status, 0, `${name} edit must fail the check`);
    assert.match(r.stderr, /digest mismatch/);
  }
  const ok = join(dir, 'ok.json');
  writeFileSync(ok, JSON.stringify(doc));
  assert.equal(tune('--check', '--file', ok).status, 0);
});

test('tune.mjs --write re-pins an edited file so the check passes again', () => {
  const doc = JSON.parse(readFileSync(new URL('./baseline-tuning.json', import.meta.url), 'utf8'));
  doc.baselines.miner.tuned = true;
  const file = join(mkdtempSync(join(tmpdir(), 'tune-')), 'w.json');
  writeFileSync(file, JSON.stringify(doc));
  assert.notEqual(tune('--check', '--file', file).status, 0);
  assert.equal(tune('--write', '--file', file).status, 0);
  assert.equal(tune('--check', '--file', file).status, 0);
});
