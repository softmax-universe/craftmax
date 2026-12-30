import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LIMITS, TapeError, parseTape, createPlayback } from './tape.mjs';
const snapshot = () => ({ type: 'snapshot', at: 0, min: { x: -1, y: 64, z: 2 },
  size: { x: 2, y: 2, z: 2 }, palette: ['minecraft:stone', 'minecraft:air'], runs: [[0, 4], [1, 4]] });
const block = () => ({ type: 'block', at: 10, x: -1, y: 64, z: 2, block: 'minecraft:dirt', actor: 'h_1' });
const poses = () => ({ type: 'poses', at: 10, actors: [{ actor: 'h_1', x: 0, y: 65, z: 2, yaw: 1.5 }, { actor: 'p_1', x: 2, y: 64, z: 2 }] });
const action = () => ({ type: 'action', at: 10, trace: 'action-12345678-1234-1234-1234-123456789abc', seq: 1,
  receipt_seq: 2, op: 'mc.place', body: 'h_1', status: 'done' });
const fixture = () => [snapshot(), block(), poses(), action(),
  { type: 'block', at: 20, x: 9, y: 64, z: 2, block: 'minecraft:air' },
  { type: 'poses', at: 20, actors: [{ actor: 'h_1', x: 1, y: 65, z: 2 }] }];
const text = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const rejects = (rows, code, limits) => assert.throws(() => parseTape(text(rows), limits), e => e instanceof TapeError && (!code || e.code === code));

test('CLI reads a real local file, exercises final/reset/forward, refuses truncated and invalid UTF-8', () => {
  const dir = mkdtempSync(join(tmpdir(), 'world-tape-'));
  try {
    const path = join(dir, 'local.jsonl');
    writeFileSync(path, text(fixture()), { mode: 0o600 });
    const run = () => spawnSync(process.execPath, [new URL('./play.mjs', import.meta.url).pathname, path], { encoding: 'utf8', timeout: 5000 });
    const result = run(); assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.seekEquality, true); assert.equal(output.frames, 6);
    assert.equal(new Map(output.initial.blocks).get('-1,64,2'), 'minecraft:stone');
    assert.equal(new Map(output.final.blocks).get('-1,64,2'), 'minecraft:dirt');
    writeFileSync(path, text(fixture()).slice(0, -1)); assert.equal(run().status, 1);
    writeFileSync(path, Buffer.from([0xff, 0x0a])); assert.equal(run().status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI refuses a FIFO without waiting for a writer', { skip: process.platform === 'win32' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'world-tape-fifo-'));
  try {
    const fifo = join(dir, 'input');
    const made = spawnSync('mkfifo', [fifo], { encoding: 'utf8' }); assert.equal(made.status, 0, made.stderr);
    const result = spawnSync(process.execPath, [new URL('./play.mjs', import.meta.url).pathname, fifo], { encoding: 'utf8', timeout: 2000 });
    assert.equal(result.error, undefined); assert.equal(result.status, 1);
    assert.match(result.stderr, /Local playback refused/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('initial/final cells, x/z/y run order, unknown vs observed air, action annotations', () => {
  const tape = parseTape(text(fixture())), p = createPlayback(tape);
  assert.equal(tape.frames, 6); assert.deepEqual(tape.actors, ['h_1', 'p_1']);
  assert.equal(p.cellAt(-1, 64, 2), 'minecraft:stone');
  assert.equal(p.cellAt(0, 64, 3), 'minecraft:stone');
  assert.equal(p.cellAt(-1, 65, 2), 'minecraft:air');
  assert.equal(p.cellAt(9, 64, 2), null);
  p.seek(5);
  assert.equal(p.cellAt(-1, 64, 2), 'minecraft:dirt');
  assert.equal(p.cellAt(9, 64, 2), 'minecraft:air');
  assert.equal(p.cellAt(10, 64, 2), null);
  assert.equal(p.state().actionCount, 1); assert.equal(p.state().action.trace, action().trace);
  assert.deepEqual(p.state().poses.map(p => p.actor), ['h_1']);
});

test('all backward/forward seeks and reset match fresh playback; selection has no effects', () => {
  const tape = parseTape(text(fixture())), p = createPlayback(tape);
  for (const target of [5, 0, 3, 1, 5, 2, 4, 0]) {
    assert.deepEqual(p.seek(target), createPlayback(tape).seek(target));
  }
  p.select('h_1'); p.seek(2); assert.equal(p.state().selectedPose.x, 0);
  p.seek(0); assert.equal(p.state().selectedPose, null);
  assert.equal(p.state().selected, 'h_1');
  p.seek(5); assert.equal(p.state().selectedPose.x, 1);
  p.select(null); assert.deepEqual(p.reset(), createPlayback(tape).state());
  assert.throws(() => p.select('h_missing'), { code: 'selection' });
  for (const bad of [-1, 6, 0.5, NaN, '1']) assert.throws(() => p.seek(bad), { code: 'frame' });
});

test('caller mutation cannot change tape or playback', () => {
  const tape = parseTape(text(fixture())), p = createPlayback(tape);
  assert.ok(Object.isFrozen(tape)); assert.ok(Object.isFrozen(tape.actors));
  const state = p.seek(5); state.blocks[0][1] = 'minecraft:gold_block'; state.poses[0].x = 999; state.action.op = 'mc.stop';
  assert.deepEqual(p.state(), createPlayback(tape).seek(5));
  assert.throws(() => createPlayback({ frames: 1 }), { code: 'unvalidated' });
});

test('refuses duplicate records and ordering ambiguity, permits different records at same time', () => {
  rejects([snapshot(), snapshot()], 'duplicate_snapshot');
  rejects([snapshot(), block(), block()], 'duplicate_block');
  rejects([snapshot(), poses(), poses()], 'duplicate_poses');
  const dup = poses(); dup.actors.push({ ...dup.actors[0] }); rejects([snapshot(), dup], 'duplicate_actor');
  rejects([snapshot(), action(), action()], 'duplicate_action');
  const reused = action(); reused.trace = 'action-aaaaaaaa-1234-1234-1234-123456789abc';
  rejects([snapshot(), action(), reused], 'duplicate_action');
  rejects([snapshot(), poses(), block()], 'order');
  rejects([snapshot(), { ...block(), at: -1 }], 'timestamp');
  rejects([snapshot(), { ...block(), at: 20 }, poses()], 'order');
  rejects([block()], 'snapshot_first');
  assert.doesNotThrow(() => parseTape(text([snapshot(), block(), poses(), action()])));
});

test('complete rows, format and explicit allowlists only; unsupported tapes refused', () => {
  for (const raw of ['', text([snapshot()]).slice(0, -1), text([snapshot()]) + '{', '\n', 'null\n', '[]\n', '{bad}\n']) {
    assert.throws(() => parseTape(raw), TapeError);
  }
  for (const type of ['chat', 'model', 'constructor', '__proto__', ['action'], ['block'], {}, null, 1]) rejects([snapshot(), { type, at: 1 }], 'unsupported');
  rejects([{ ...snapshot(), version: 2 }], 'fields');
  rejects([snapshot(), { ...block(), name: 'Alice' }], 'fields');
  rejects([snapshot(), { ...action(), op: 'mc.say' }], 'action');
  rejects([snapshot(), { ...poses(), actors: [{ ...poses().actors[0], name: 'Alice' }] }], 'fields');
  rejects([{ ...snapshot(), min: { ...snapshot().min, dimension: 'world' } }], 'fields');
});

test('hostile labels cannot become HTML, URLs or executable content', () => {
  for (const label of ['<img src=x onerror=alert(1)>', '</script>', 'javascript:alert(1)', 'Alice', 'h_<svg>', '__proto__']) {
    rejects([snapshot(), { ...block(), actor: label }], 'actor');
    rejects([{ ...snapshot(), palette: [label, 'minecraft:air'] }], 'palette');
    rejects([snapshot(), { ...action(), trace: label }], 'action');
  }
  const html = readFileSync(new URL('./viewer.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /innerHTML|outerHTML|\beval\s*\(|https?:\/\/|fetch\s*\(|WebSocket/);
  assert.match(html, /textContent/); assert.match(html, /connect-src 'none'/);
});

test('coordinate, timestamp, run and numeric bounds', () => {
  for (const n of [1.1, 30_000_001, -30_000_001, '0', null]) {
    rejects([snapshot(), { ...block(), x: n }], 'coordinates');
    rejects([snapshot(), { ...poses(), actors: [{ actor: 'h_1', x: n, y: 0, z: 0 }] }], 'coordinates');
  }
  for (const at of [0.1, -1, Number.MAX_SAFE_INTEGER + 1, '0']) rejects([{ ...snapshot(), at }], 'timestamp');
  for (const runs of [[[0, 7]], [[0, 9]], [[2, 8]], [[0, 0]], [[0, 8, 0]], [[0, 1.5]]]) rejects([{ ...snapshot(), runs }], 'runs');
  rejects([{ ...snapshot(), min: { x: 30_000_000, y: 0, z: 0 } }], 'coordinates');
  rejects([snapshot(), { ...poses(), actors: [{ ...poses().actors[0], yaw: 10_001 }] }], 'angle');
});

test('input byte, row, cell, actor, pose and work caps cannot be raised', () => {
  const rows = fixture(), raw = text(rows);
  assert.throws(() => parseTape(raw, { bytes: raw.length - 1 }), { code: 'bytes' });
  rejects(rows, 'row_bytes', { rowBytes: 20 }); rejects(rows, 'rows', { rows: 2 });
  rejects(rows, 'cells', { cells: 7 }); rejects(rows, 'cells', { cells: 8 }); // later new observed cell
  rejects(rows, 'entries', { actors: 1 }); rejects(rows, 'pose_entries', { poseEntries: 1 });
  rejects(rows, 'work', { work: 5 });
  for (const [k, v] of Object.entries(LIMITS)) assert.throws(() => parseTape(raw, { [k]: v + 1 }), { code: 'limits' });
  assert.throws(() => parseTape(raw, { nope: 1 }), { code: 'fields' });
  assert.throws(() => parseTape('x'.repeat(LIMITS.bytes + 1)), { code: 'bytes' });
  const huge = snapshot(); huge.size = { x: 1000, y: 1000, z: 1000 }; rejects([huge], 'cells');
});
