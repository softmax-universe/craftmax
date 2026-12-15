import test from 'node:test';
import assert from 'node:assert/strict';
import { surveyLandmarks, SURVEY_LIMITS as L } from '../landmark-survey.mjs';
const stone = 'minecraft:stone', air = 'minecraft:air';
const pos = (x, y = 64, z = 0) => ({ x, y, z });
const block = (x, name = stone) => ({ pos: pos(x), name });
function fixture() {
  const context = { app: 'app', owner: 'owner', body: 'body', world: 'world', stopEpoch: 'stop', presenceEpoch: 'presence', now: 10_000 };
  return { context, snapshot: { ...context, observedAt: 9000, blocks: [block(2), block(3, air), block(9)] },
    signatures: [{ id: 'stone-and-air', cells: [{ offset: pos(0, 0), name: stone }, { offset: pos(1, 0), name: air }] }] };
}
const run = f => surveyLandmarks(f.snapshot, f.context, f.signatures);
const error = (f, code) => assert.throws(() => run(f), new RegExp(`landmark_survey:${code}$`));
function permutations(xs) {
  if (!xs.length) return [[]];
  return xs.flatMap((x, i) => permutations(xs.filter((_, j) => i !== j)).map(rest => [x, ...rest]));
}
function freeze(x) { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; }

test('literal observed material signatures return only candidates and snapshot timestamps', () => {
  const f = fixture();
  assert.deepEqual(run(freeze(f)), { observedAt: 9000, candidates: [{ signature: 'stone-and-air', pos: pos(2), observedAt: 9000 }] });
  const a = run(f), b = run(f);
  a.candidates[0].pos.x = 99;
  assert.equal(b.candidates[0].pos.x, 2);
});

test('block, signature and signature-cell permutations produce identical sorted results', () => {
  const f = fixture();
  f.signatures.push({ id: 'single', cells: [{ offset: pos(0, 0), name: stone }] });
  f.snapshot.blocks.push(block(2)); // identical duplicates are idempotent
  const expected = run(f);
  for (const blocks of permutations(f.snapshot.blocks)) {
    for (const signatures of permutations(f.signatures)) {
      for (const cells of permutations(f.signatures[0].cells)) {
        assert.deepEqual(run({ ...f, snapshot: { ...f.snapshot, blocks }, signatures: signatures.map(s => s.id === 'stone-and-air' ? { ...s, cells } : s) }), expected);
      }
    }
  }
});

test('signed-zero duplicate coordinates are permutation invariant on every axis', () => {
  const f = fixture();
  f.signatures = [{ id: 'single', cells: [{ offset: pos(0, 0), name: stone }] }];
  for (const axis of ['x', 'y', 'z']) {
    const positive = { x: 0, y: 0, z: 0 }, negative = { ...positive, [axis]: -0 };
    const blocks = [positive, negative].map(pos => ({ pos, name: stone }));
    const expected = { observedAt: 9000, candidates: [{ signature: 'single', pos: positive, observedAt: 9000 }] };
    for (const ordering of permutations(blocks)) {
      assert.deepEqual(run({ ...f, snapshot: { ...f.snapshot, blocks: ordering } }), expected);
    }
  }
});

test('missing and explicit unknown are not air; no geometry, rotation or material inference', () => {
  const f = fixture();
  for (const blocks of [[block(2)], [block(2), block(3, null)], [block(2), block(3, 'minecraft:cave_air')], [block(2, air), block(3)]]) {
    f.snapshot.blocks = blocks;
    assert.deepEqual(run(f).candidates, []);
  }
  f.snapshot.blocks = [];
  assert.deepEqual(run(f).candidates, []);
});

test('conflicting duplicate observations reject the entire survey in every order', () => {
  for (const name of [air, null]) {
    const f = fixture();
    f.snapshot.blocks.push(block(2, name));
    for (const blocks of permutations(f.snapshot.blocks)) error({ ...f, snapshot: { ...f.snapshot, blocks } }, 'conflicting_cell');
  }
});

test('every context binding is mandatory and foreign scope is rejected', () => {
  for (const k of ['app', 'owner', 'body', 'world', 'stopEpoch', 'presenceEpoch']) {
    for (const value of [undefined, null, '', 0, {}, 'x'.repeat(129)]) {
      const f = fixture(); f.snapshot[k] = value; error(f, 'invalid_context');
      const g = fixture(); g.context[k] = value; error(g, 'invalid_context');
    }
    const f = fixture(); f.snapshot[k] = 'foreign'; error(f, 'foreign_context');
  }
  for (const value of [null, [], undefined]) {
    const f = fixture(); f.context = value; error(f, 'invalid_context');
    const g = fixture(); g.snapshot = value; error(g, 'invalid_context');
  }
});

test('freshness includes exact TTL boundary and rejects future/malformed times', () => {
  const f = fixture(); f.snapshot.observedAt = f.context.now - L.ageMs;
  assert.equal(run(f).candidates.length, 1);
  for (const at of [f.context.now - L.ageMs - 1, f.context.now + 1, -1, NaN, Infinity, 1.5, undefined, '9000']) {
    const g = fixture(); g.snapshot.observedAt = at; error(g, 'stale_context');
  }
  for (const now of [-1, NaN, Infinity, 1.5, undefined, '10000']) {
    const g = fixture(); g.context.now = now; error(g, 'stale_context');
  }
});

test('invalid block coordinates and materials refuse rather than dropping bad cells', () => {
  for (const p of [null, {}, [], pos(0.5), pos(NaN), pos(Infinity), pos(30_000_001), pos(0, 2049), pos(0, 0, -30_000_001), pos('2')]) {
    const f = fixture(); f.snapshot.blocks.push({ pos: p, name: stone }); error(f, 'invalid_block');
  }
  for (const name of [undefined, '', 'stone', 'other:stone', 'minecraft:Stone', 'minecraft:stone[axis=x]', 1, 'minecraft:' + 'x'.repeat(129)]) {
    const f = fixture(); f.snapshot.blocks.push(block(15, name));
    // block() defaults undefined; construct it explicitly here.
    f.snapshot.blocks.at(-1).name = name; error(f, 'invalid_block');
  }
  const f = fixture(); f.snapshot.blocks.push(null); error(f, 'invalid_block');
});

test('signature validation rejects ambiguous, unknown and oversized definitions', () => {
  for (const signatures of [null, {}, [], Array(L.signatures + 1).fill(null)]) {
    const f = fixture(); f.signatures = signatures; error(f, 'invalid_signatures');
  }
  for (const id of [undefined, '', 1, 'x'.repeat(129)]) {
    const f = fixture(); f.signatures[0].id = id; error(f, 'invalid_signature_id');
  }
  const duplicate = fixture(); duplicate.signatures.push(structuredClone(duplicate.signatures[0])); error(duplicate, 'invalid_signature_id');
  for (const cells of [null, {}, [], Array(L.cells + 1).fill(null)]) {
    const f = fixture(); f.signatures[0].cells = cells; error(f, 'invalid_signature_cells');
  }
  for (const offset of [null, {}, pos(0.5, 0), pos(L.offset + 1, 0), pos(0, -L.offset - 1), pos(0, 0, NaN)]) {
    const f = fixture(); f.signatures[0].cells[0].offset = offset; error(f, 'invalid_signature_cell');
  }
  for (const name of [null, undefined, 'air', 'minecraft:Air']) {
    const f = fixture(); f.signatures[0].cells[0].name = name; error(f, 'invalid_signature_cell');
  }
  const f = fixture(); f.signatures[0].cells.push({ ...f.signatures[0].cells[0], name: air }); error(f, 'duplicate_signature_cell');
});

test('input and output limits fail closed without truncating or returning partial results', () => {
  for (const blocks of [null, {}, Array(L.blocks + 1).fill(null)]) {
    const f = fixture(); f.snapshot.blocks = blocks; error(f, 'invalid_blocks');
  }
  const f = fixture();
  f.signatures = [{ id: 'single', cells: [{ offset: pos(0, 0), name: stone }] }];
  f.snapshot.blocks = Array.from({ length: L.candidates }, (_, i) => block(i));
  assert.equal(run(f).candidates.length, L.candidates);
  f.snapshot.blocks.push(block(L.candidates)); error(f, 'too_many_candidates');
  f.snapshot.blocks = Array.from({ length: L.blocks }, (_, i) => block(i, null));
  assert.deepEqual(run(f).candidates, []);
});

test('coordinate boundaries and negative literal offsets are supported', () => {
  const f = fixture();
  f.snapshot.blocks = [{ pos: pos(-30_000_000, -2048, 30_000_000), name: stone }];
  f.signatures[0].cells = [{ offset: pos(0, 0), name: stone }];
  assert.equal(run(f).candidates.length, 1);
  f.signatures[0].cells = [{ offset: pos(-1, 0), name: stone }];
  error(f, 'missing_signature_origin');
  f.snapshot.blocks = [block(0), block(-1)];
  f.signatures[0].cells.push({ offset: pos(0, 0), name: stone });
  assert.deepEqual(run(f).candidates[0].pos, pos(0));
});
