import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { scoreWool, MAX_CELLS, MAX_INPUT_BYTES } from './wool-score.mjs';

function sample() {
  const fixture = { version: 1, event: 'wool', runId: 'fixture-1', dimension: 'minecraft:overworld',
    actorId: 'helper-1', startMs: 1000, deadlineMs: 601000,
    targets: [{ x: 1, y: 80, z: 2, block: 'minecraft:red_wool' },
      { x: 1, y: 81, z: 2, block: 'minecraft:blue_wool' }] };
  const observation = phase => ({ phase, source: 'trusted-world', runId: fixture.runId,
    dimension: fixture.dimension, actorId: fixture.actorId, observedAtMs: phase === 'initial' ? 1000 : 2000,
    complete: true, cells: fixture.targets.map(c => ({ ...c, block: phase === 'initial' ? 'minecraft:air' : c.block })) });
  return { fixture, observations: [observation('initial'), observation('final')] };
}
const score = s => scoreWool(s.fixture, s.observations);
function invalid(s, reason) {
  const result = score(s);
  assert.equal(result.status, 'invalid');
  assert.equal(result.completed, false);
  assert.equal(result.initialCorrect, null);
  assert.equal(result.finalCorrect, null);
  if (reason) assert.equal(result.reason, reason);
}

test('exact designated colors complete from an incomplete baseline; input and order preserved', () => {
  const s = sample(), before = structuredClone(s);
  assert.deepEqual(score(s), { version: 1, event: 'wool', status: 'complete', completed: true,
    reason: 'exact_final_monument', initialCorrect: 0, finalCorrect: 2, targetCount: 2, physicalExecution: 'unverified' });
  assert.deepEqual(s, before);
  s.observations.reverse(); s.observations.forEach(o => o.cells.reverse()); s.fixture.targets.reverse();
  assert.equal(score(s).completed, true);
  s.observations[1].cells[0].block = 'minecraft:blue_wool'; // one cell initially correct
  assert.equal(score(s).completed, true);
  assert.equal(score(s).initialCorrect, 1);
});

test('partial, idle, wrong color, other material and color swaps are not completion', () => {
  for (const blocks of [['minecraft:red_wool', 'minecraft:air'], ['minecraft:air', 'minecraft:air'],
    ['minecraft:yellow_wool', 'minecraft:blue_wool'], ['minecraft:red_concrete', 'minecraft:blue_wool'],
    ['minecraft:blue_wool', 'minecraft:red_wool']]) {
    const s = sample(); s.observations[1].cells.forEach((c, i) => { c.block = blocks[i]; });
    assert.equal(score(s).completed, false);
    assert.equal(score(s).reason, 'monument_incomplete');
  }
});

test('precompleted target never earns completion, even if final is complete or regressed', () => {
  const s = sample(); s.observations[0].cells = structuredClone(s.fixture.targets);
  assert.equal(score(s).reason, 'precompleted'); assert.equal(score(s).completed, false);
  s.observations[1].cells[0].block = 'minecraft:air';
  assert.equal(score(s).reason, 'precompleted'); assert.equal(score(s).completed, false);
});

test('missing, duplicate, conflicting, extra and unknown cells or observations fail closed', () => {
  const changes = [s => s.observations.pop(), s => s.observations.push(s.observations[0]),
    s => { s.observations[1] = structuredClone(s.observations[0]); },
    s => { s.observations[1].phase = 'middle'; },
    s => s.observations[0].cells.pop(), s => s.observations[1].cells.pop(),
    s => s.observations[1].cells.push({ x: 9, y: 80, z: 2, block: 'minecraft:red_wool' }),
    s => { s.observations[1].cells[1].x = 9; },
    s => { s.observations[1].cells[1] = { ...s.observations[1].cells[0], block: 'minecraft:blue_wool' }; },
    s => { s.fixture.targets[1] = { ...s.fixture.targets[0] }; }];
  for (const change of changes) { const s = sample(); change(s); invalid(s); }
});

test('run, dimension and actor attribution must match for both snapshots', () => {
  for (const phase of [0, 1]) for (const field of ['runId', 'dimension', 'actorId']) {
    const s = sample(); s.observations[phase][field] = 'other'; invalid(s, 'attribution_mismatch');
  }
});

test('baseline is exactly start, final strictly later and no later than inclusive deadline', () => {
  for (const [phase, time] of [[0, 999], [0, 1001], [1, 999], [1, 1000], [1, 601001]]) {
    const s = sample(); s.observations[phase].observedAtMs = time; invalid(s, 'out_of_window');
  }
  const s = sample(); s.observations[1].observedAtMs = s.fixture.deadlineMs;
  assert.equal(score(s).completed, true);
});

test('malformed fixture fields, non-wool targets and unbounded budgets are rejected', () => {
  for (const value of [null, [], {}, 'wool', 1]) invalid({ fixture: value, observations: [] });
  for (const field of Object.keys(sample().fixture)) {
    const s = sample(); delete s.fixture[field]; invalid(s, 'malformed_fixture');
  }
  for (const [field, value] of [['version', 2], ['event', 'maze'], ['runId', ''], ['actorId', ' '.repeat(5)],
    ['dimension', 'x'.repeat(129)], ['startMs', -1], ['startMs', NaN], ['deadlineMs', Infinity],
    ['deadlineMs', 1000], ['deadlineMs', 601001], ['extra', true]]) {
    const s = sample(); s.fixture[field] = value; invalid(s, 'malformed_fixture');
  }
  for (const block of ['red_wool', 'minecraft:red_concrete', 'minecraft:red_wool[foo=bar]', 'minecraft:unknown_wool', null]) {
    const s = sample(); s.fixture.targets[0].block = block; invalid(s);
  }
});

test('malformed/untrusted/partial observations cannot substitute receipts or self-reports', () => {
  for (const value of [null, {}, [], 'done', [null, null]]) invalid({ fixture: sample().fixture, observations: value });
  for (const field of Object.keys(sample().observations[0])) {
    const s = sample(); delete s.observations[0][field]; invalid(s);
  }
  for (const [field, value] of [['source', 'controller'], ['source', 'rcon'], ['complete', false],
    ['complete', 'true'], ['observedAtMs', '2000'], ['observedAtMs', NaN], ['observedAtMs', Infinity],
    ['observedAtMs', -1], ['done', true]]) {
    const s = sample(); s.observations[1][field] = value; invalid(s);
  }
});

test('cell schemas reject sparse, oversized, empty, fractional and out-of-bounds inputs', () => {
  for (const destination of ['target', 'initial', 'final']) {
    for (const cells of [[], new Array(2), Array(MAX_CELLS + 1).fill({}), {}, null]) {
      const s = sample();
      if (destination === 'target') s.fixture.targets = cells;
      else s.observations[destination === 'initial' ? 0 : 1].cells = cells;
      invalid(s);
    }
  }
  for (const [field, value] of [['x', 0.5], ['x', 30000001], ['x', -30000001], ['y', -65], ['y', 320],
    ['z', Infinity], ['z', '2'], ['block', 'air'], ['block', 'minecraft:' + 'x'.repeat(65)], ['extra', true]]) {
    const s = sample(); s.observations[1].cells[0][field] = value; invalid(s);
  }
  const s = sample(); delete s.observations[1].cells[0].block; invalid(s);
});

test('all wool colors and bounded maximum-sized monuments are supported', () => {
  const s = sample();
  const colors = 'white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ');
  s.fixture.targets = Array.from({ length: MAX_CELLS }, (_, x) => ({ x, y: 80, z: 0, block: `minecraft:${colors[x % 16]}_wool` }));
  s.observations[0].cells = s.fixture.targets.map(c => ({ ...c, block: 'minecraft:air' }));
  s.observations[1].cells = structuredClone(s.fixture.targets);
  assert.equal(score(s).completed, true);
});

test('CLI success/incomplete/invalid exit codes, malformed and oversized input, usage, safe diagnostics', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wool-score-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private-input.json'), cli = fileURLToPath(new URL('./wool-score.mjs', import.meta.url));
  const run = (args = [path]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 5000 });
  const check = (content, exit, completed) => {
    writeFileSync(path, content); const r = run(); assert.equal(r.error, undefined); assert.equal(r.status, exit, r.stderr);
    assert.equal(JSON.parse(r.stdout).completed, completed); assert.equal(r.stderr, ''); return JSON.parse(r.stdout);
  };
  check(JSON.stringify(sample()), 0, true);
  const partial = sample(); partial.observations[1].cells[0].block = 'minecraft:air';
  check(JSON.stringify(partial), 1, false);
  check(JSON.stringify({ fixture: {}, observations: [] }), 2, false);
  check('{"private":"SECRET', 2, false);
  check(JSON.stringify({ ...sample(), extra: true }), 2, false);
  check(' '.repeat(MAX_INPUT_BYTES + 1), 2, false);
  const exact = JSON.stringify(sample()); check(exact + ' '.repeat(MAX_INPUT_BYTES - Buffer.byteLength(exact)), 0, true);
  const missing = run([join(dir, 'secret-path')]); assert.equal(missing.status, 2);
  assert.equal(missing.stdout.includes(dir), false); assert.equal(missing.stderr, '');
  for (const args of [[], [path, path], ['--help']]) {
    const r = run(args); assert.equal(r.status, 2); assert.equal(r.stdout, ''); assert.match(r.stderr, /Usage:/);
  }
});
