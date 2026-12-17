import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { canonical } from '../replay/mind.mjs';
import { forkBinding, readForkTape, probeFork } from '../replay/fork-probe.mjs';

// Authored offline slot-transfer evidence, NOT a Paper capture or live result.
const item = 'minecraft:stone';
const components = { custom: { nested: [{ text: 'private fixture text', flags: [1, 2] }] } };
const stack = count => ({ slot: 0, item, count, components: structuredClone(components) });
const initial = () => ({ tick: 0, inventories: { source: [stack(3)], destination: [], hand: [] } });
const transfer = (from = 'source', to = 'hand', count = 1) => ({ kind: 'inventory.transfer', from, to, slot: 0, target: 0, count });
const goal = { inventory: 'destination', slot: 0, item, count: 1, components };
const opts = () => ({ tick: 1, acts: [transfer('hand', 'destination')], goal: structuredClone(goal) });
const hash = v => createHash('sha256').update(canonical(v)).digest('hex');
function fixture() {
  const checkpoint = initial(); checkpoint.tick = 1; checkpoint.inventories.source[0].count = 2; checkpoint.inventories.hand = [stack(1)];
  return [
    { format: 'craftmax-offline-fork', version: 1, ...forkBinding(), data_class: 'minor', initial_state: initial() },
    { type: 'step', seq: 1, action: transfer(), receipt: { tick: 1, status: 'done' }, state_sha256: hash(checkpoint) },
    { type: 'final', seq: 2, state: checkpoint },
  ];
}
function setup(t, mutate = () => {}) {
  const directory = mkdtempSync(join(tmpdir(), 'private-fork-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'tape.jsonl'), rows = fixture(); mutate(rows);
  const raw = rows.map(r => canonical(r) + '\n').join('');
  writeFileSync(path, raw + canonical({ type: 'end', steps: rows.length - 1, sha256: createHash('sha256').update(raw).digest('hex') }) + '\n', { mode: 0o600 });
  const read = () => readForkTape(path, { sourceSha256: forkBinding().source_sha256, dataClass: 'minor' });
  return { path, rows, read };
}

test('verified prefix forks full deep inventory state without source, tape, control or output aliases', t => {
  const { path, read } = setup(t), bytes = readFileSync(path), tape = read(), options = opts();
  const original = canonical(tape), input = canonical(options);
  const out = probeFork(tape, options);
  assert.deepEqual(out.report, { status: 'passed', tick: 1, branchSteps: 1, scope: 'offline-only' });
  const { branch, control } = out.privateState;
  assert.equal(control.inventories.hand[0].count, 1);
  assert.deepEqual(control.inventories.destination, []);
  assert.equal(branch.inventories.destination[0].count, 1);
  branch.inventories.source[0].components.custom.nested[0].flags.push(3);
  branch.inventories.destination[0].components.custom.nested[0].text = 'changed';
  assert.equal(control.inventories.source[0].components.custom.nested[0].flags.length, 2);
  assert.equal(control.inventories.hand[0].components.custom.nested[0].text, 'private fixture text');
  assert.equal(canonical(tape), original); assert.equal(canonical(options), input);
  assert.deepEqual(readFileSync(path), bytes); assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.ok(Object.isFrozen(tape.final.inventories.hand[0].components.custom.nested[0].flags));
  assert.equal(probeFork(tape, opts()).report.status, 'passed');
});

test('branch must produce result; control already containing it fails', t => {
  const tape = setup(t).read();
  assert.deepEqual(probeFork(tape, { ...opts(), acts: [transfer('hand', 'source')] }).report,
    { status: 'failed', reason: 'branch-missing-result' });
  assert.deepEqual(probeFork(tape, { ...opts(), goal: { ...goal, inventory: 'hand' } }).report,
    { status: 'failed', reason: 'control-has-result' });
  assert.equal(probeFork(tape, { ...opts(), goal: { ...goal, components: {} } }).report.reason, 'branch-missing-result');
});

test('same step hashes but different final inventory fails with bounded PRIVATE diff', t => {
  const { read } = setup(t, rows => { rows[2].state.inventories.hand[0].count = 2; });
  const out = probeFork(read(), opts());
  assert.deepEqual(out.report, { status: 'diverged', step: 1, field: 'final_state' });
  assert.equal(out.privateDiff.fields[0].field, 'hand');
  assert.ok(JSON.stringify(out.privateDiff).length < 5000);
  assert.ok(!JSON.stringify(out.report).includes('minecraft') && !JSON.stringify(out.report).includes('private'));
});

test('full suffix is verified even when forking at tick zero; corrupt checkpoint is not repaired', t => {
  const tape = setup(t, rows => { rows[1].state_sha256 = '0'.repeat(64); }).read();
  assert.equal(probeFork(tape, { ...opts(), tick: 0 }).report.status, 'invalid');
  assert.equal(probeFork(structuredClone(setup(t).read()), opts()).report.status, 'invalid');
});

test('missing, unknown, pending, cancelled and out-of-order receipts fail closed', t => {
  for (const mutate of [
    rows => delete rows[1].receipt,
    rows => rows[1].receipt.status = 'pending',
    rows => rows[1].receipt.status = 'unknown',
    rows => rows[1].receipt.status = 'cancelled',
    rows => rows[1].receipt.tick = 2,
    rows => rows[1].seq = 2,
    rows => rows[1].receipt.effect = 'guessed',
  ]) assert.throws(setup(t, mutate).read, /^Error: invalid or unsupported fork probe$/);
});

test('unsupported bindings, source/class drift, absent or extra state and reset acts reject', t => {
  for (const mutate of [
    rows => rows[0].binding = 'helper-core',
    rows => rows[0].source_sha256 = '0'.repeat(64),
    rows => rows[0].data_class = 'adult',
    rows => delete rows[0].initial_state.inventories.hand,
    rows => rows[0].initial_state.pending = [],
    rows => rows[0].initial_state.tick = 1,
    rows => delete rows[2].state,
    rows => rows[1].action.kind = 'state.reset',
    rows => rows[0].initial_state.inventories.source.push(stack(1)),
  ]) assert.throws(setup(t, mutate).read, /invalid or unsupported/);
  const { path, read } = setup(t);
  assert.throws(() => readForkTape(path), /invalid or unsupported/);
  const tape = read();
  for (const patch of [{ tick: -1 }, { tick: 2 }, { tick: 0.5 }, { acts: [] }, { acts: [{ kind: 'world.reset' }] },
    { acts: [transfer('hand', 'destination', 2)] }, { acts: Array(129).fill(transfer()) }]) {
    assert.equal(probeFork(tape, { ...opts(), ...patch }).report.status, 'invalid');
  }
});

test('abort never mutates input and cannot award success', t => {
  const tape = setup(t).read(), before = canonical(tape), abort = new AbortController(); abort.abort();
  assert.deepEqual(probeFork(tape, { ...opts(), signal: abort.signal }), { report: { status: 'cancelled' } });
  assert.equal(canonical(tape), before);
});

test('corrupt bytes, incomplete/cancelled capture and missing final marker reject without leaking path/text', t => {
  const { path, read } = setup(t), raw = readFileSync(path, 'utf8');
  for (const bytes of [raw.replace('private fixture text', 'changed private text'), raw.slice(0, -1), raw.split('\n').slice(0, 2).join('\n') + '\n']) {
    writeFileSync(path, bytes);
    assert.throws(read, /^Error: invalid or unsupported fork probe$/);
  }
});

test('large nested components are preserved but diff values are truncated', t => {
  const out = probeFork(setup(t, rows => { rows[2].state.inventories.hand[0].components.big = 'x'.repeat(10000); }).read(), opts());
  assert.equal(out.report.status, 'diverged'); assert.equal(out.privateDiff.truncated, true);
  assert.ok(out.privateDiff.fields.every(r => r.expected.length <= 384 && r.actual.length <= 384));
});

test('maximum sealed source tape still allows a valid one-act branch at its final tick', t => {
  const rows = fixture(), steps = [];
  let s = initial();
  for (let i = 1; i <= 1024; i++) {
    const a = i % 2 ? transfer('source', 'hand') : transfer('hand', 'source');
    const n = structuredClone(s); n.tick = i;
    if (i % 2) { n.inventories.source[0].count--; n.inventories.hand = [stack(1)]; } else { n.inventories.source[0].count++; n.inventories.hand = []; }
    steps.push({ type: 'step', seq: i, action: a, receipt: { tick: i, status: 'done' }, state_sha256: hash(n) }); s = n;
  }
  const tape = setup(t, r => { r.splice(1, 2, ...steps, { type: 'final', seq: 1025, state: s }); }).read();
  const out = probeFork(tape, { tick: 1024, acts: [transfer('source', 'destination')], goal });
  assert.equal(out.report.status, 'passed');
});
