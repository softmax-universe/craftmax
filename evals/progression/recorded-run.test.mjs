// Offline serialized-run contract tests for slice 1's score.mjs (PR #507).
// These are authored fixtures, NOT captures or evidence of Paper progression.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreEpisode, rankEpisodes } from './score.mjs';

const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/recorded-runs.json', import.meta.url), 'utf8'));
const score = run => scoreEpisode(run);

test('serialized mind-only run cannot unlock a rung or trust a cached result', () => {
  const run = fixture().runs[0];
  const result = score(run);
  assert.equal(result.score, 0);
  assert.equal(result.deepestRung, -1);
  assert.equal(result.deepestTick, null);
  assert.deepEqual(result.milestoneTick, Array(11).fill(null));
  assert.deepEqual(result.rcon, Array(11).fill(null));
  assert.deepEqual(result.unverifiedReported, ['diamond', 'iron_pickaxe']);
});

test('serialized partial run retains first passing RCON proof, not input order', () => {
  const run = fixture().runs[1];
  const result = score(run);
  assert.deepEqual(result.unlocked, ['log', 'planks', 'iron_ore']);
  assert.deepEqual(result.milestoneTick, [8, 15, null, null, null, null, 300, null, null, null, null]);
  assert.equal(result.rungSum, 67);
  assert.equal(result.deepestRung, 6);
  assert.equal(result.deepestTick, 300);
  assert.equal(result.score, 90700);
  assert.deepEqual(result.rcon[6], {
    command: 'execute if items entity Golem_1 container.* minecraft:deepslate_iron_ore',
    response: 'Test passed, count: 1',
  });
  assert.deepEqual(result.unverifiedReported, ['diamond']);
  assert.equal(result.rejectedEvidence.length, 1);
  assert.deepEqual(score({ ...run, evidence: [...run.evidence].reverse() }), result);
});

test('recorded diamond beats an early lower ladder even when raw tick bonus disagrees', () => {
  const run = fixture().runs[2];
  const diamond = score(run);
  assert.equal(diamond.rungSum, 1024);
  assert.equal(diamond.score, 1024000);
  assert.equal(diamond.deepestTick, 24000);
  // A complete lower ladder can have a larger raw score with a 24000-tick budget.
  const lower = score({ ...run, evidence: [
    ['log', '#minecraft:logs'], ['planks', '#minecraft:planks'],
    ['crafting_table', 'minecraft:crafting_table'], ['wooden_pickaxe', 'minecraft:wooden_pickaxe'],
    ['cobblestone', 'minecraft:cobblestone'], ['stone_pickaxe', 'minecraft:stone_pickaxe'],
    ['iron_ore', 'minecraft:raw_iron'], ['furnace', 'minecraft:furnace'],
    ['iron_ingot', 'minecraft:iron_ingot'], ['iron_pickaxe', 'minecraft:iron_pickaxe'],
  ].map(([rung, item]) => ({ rung, tick: 0,
    command: `execute if items entity Golem_1 container.* ${item}`, response: 'Test passed, count: 1' })) });
  assert.ok(lower.score > diamond.score);
  assert.deepEqual(rankEpisodes([lower, diamond]), [diamond, lower]);
});

test('same recorded rung set ranks by earliest deepest tick without mutating inputs', () => {
  const run = fixture().runs[2];
  const early = score({ ...run, evidence: run.evidence.map(e => ({ ...e, tick: 100 })) });
  const late = score(run);
  const input = [late, early];
  const before = structuredClone(input);
  assert.deepEqual(rankEpisodes(input), [early, late]);
  assert.deepEqual(input, before);
});

test('replay does not accept evidence copied from a different body or item check', () => {
  const run = fixture().runs[2];
  for (const command of [
    'execute if items entity OtherBody container.* minecraft:diamond',
    'execute if items entity Golem_1 container.* minecraft:iron_pickaxe',
  ]) {
    const result = score({ ...run, evidence: [{ ...run.evidence[0], command }] });
    assert.equal(result.score, 0);
    assert.equal(result.rejectedEvidence.length, 1);
  }
});

test('failed, missing and malformed responses cannot become successful replay evidence', () => {
  const run = fixture().runs[2];
  for (const response of ['Test failed', '', null, undefined, 'mind says: Test passed']) {
    const result = score({ ...run, evidence: [{ ...run.evidence[0], response }] });
    assert.equal(result.score, 0);
    assert.equal(result.rejectedEvidence.length, 1);
  }
});

test('duplicate serialized rows unlock once and rescoring does not mutate the record', () => {
  const run = fixture().runs[1];
  const before = structuredClone(run);
  const once = score(run);
  const twice = score({ ...run, evidence: [...run.evidence, ...run.evidence] });
  assert.equal(twice.score, once.score);
  assert.deepEqual(twice.milestoneTick, once.milestoneTick);
  assert.deepEqual(twice.rcon, once.rcon);
  assert.deepEqual(run, before);
  assert.deepEqual(score(JSON.parse(JSON.stringify(run))), once);
});
