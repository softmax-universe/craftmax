// Owned disposable reference fixture only. No model calls or production endpoint.
import assert from 'node:assert/strict';
import { openSync, closeSync, readSync, writeSync, fsyncSync, fstatSync, constants, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { canonical, parseRow } from './mind.mjs';
import { capturePath } from './capture-path.mjs';
import { validateParams, validateResult } from '../../driver/src/schema.mjs';
import { requireDisposable, verifyOwnedReference } from '../jobs/safety.mjs';
import { validateIdle } from '../counterfactual/fairness.mjs';
const MAX_BYTES = 1024 * 1024;
const loaded = new WeakSet();
const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
const keys = (value, names) => assert.deepEqual(Object.keys(value).sort(), names.split(' ').sort());
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };

// Fixed local corpus bindings; a tape can never provide a path, task, or RCON.
export function worldCase(id) {
  const file = new Map([['haul-single', 'tasks.json'], ['build-floor', 'build-tasks.json']]).get(id);
  assert.ok(file, 'unsupported saved reference case');
  const task = JSON.parse(readFileSync(new URL(`../jobs/${file}`, import.meta.url))).tasks.find(t => t.id === id);
  return { task, binding: hash(task) };
}
export function exampleActs(id) {
  const { task } = worldCase(id);
  const act = (kind, payload) => ({ kind, payload });
  const go = (x, y, z) => act('mc.goto', { x, y, z, r: 1 });
  const source = { x: -6, y: 78, z: 0 };
  const item = task.world.source[0].item;
  const acts = [go(-6, 79, 0), act('mc.take', { ...source, item, count: id === 'haul-single' ? 1 : 4 })];
  if (id === 'haul-single') acts.push(go(6, 79, 0), act('mc.store', { x: 6, y: 78, z: 0, item, count: 1 }));
  else for (const { x, y, z, block } of task.expected.blocks) acts.push(go(x, y + 2, z), act('mc.place', { x, y, z, block }));
  acts.push(act('mc.query', { what: 'inventory' }), act('mc.stop', {}));
  return acts;
}

// Lossless palette encoding of EVERY block, including air and properties. No
// target-only projection, hashes in place of observations, or reducer grading.
export function packWorld({ snapshot: s, provenance: p }) {
  assert.equal(s.blocks.length, 31213);
  const palette = [], indices = [], seen = new Map();
  let n = 0;
  for (let x = -24; x <= 24; x++) for (let y = 77; y <= 89; y++) for (let z = -24; z <= 24; z++) {
    const b = s.blocks[n++];
    assert.deepEqual({ x: b.x, y: b.y, z: b.z }, { x, y, z });
    const state = { block: b.block, properties: b.properties }, key = canonical(state);
    if (!seen.has(key)) { seen.set(key, palette.length); palette.push(state); }
    indices.push(seen.get(key));
  }
  return { bounds: s.bounds, palette, indices, source: s.source, destination: s.destination,
    hand: s.hand, noDrops: s.noDrops, expectedWorld: s.expectedWorld, start: p.start, helper: s.helper };
}
function unpackWorld(w) {
  keys(w, 'bounds palette indices source destination hand noDrops expectedWorld start helper');
  assert.deepEqual(w.bounds, { min: { x: -24, y: 77, z: -24 }, max: { x: 24, y: 89, z: 24 } });
  assert.ok(Array.isArray(w.palette) && w.palette.length > 0 && w.palette.length <= 256);
  for (const state of w.palette) { keys(state, 'block properties'); assert.equal(typeof state.block, 'string'); assert.ok(state.properties && !Array.isArray(state.properties) && typeof state.properties === 'object'); }
  assert.ok(Array.isArray(w.indices) && w.indices.length === 31213 && w.indices.every(i => Number.isInteger(i) && i >= 0 && i < w.palette.length));
  assert.ok(typeof w.noDrops === 'boolean' && typeof w.expectedWorld === 'boolean');
  keys(w.start, 'x y z'); assert.ok(Object.values(w.start).every(Number.isFinite));
  keys(w.helper, 'pos health'); keys(w.helper.pos, 'x y z');
  assert.ok(Object.values(w.helper.pos).every(Number.isFinite) && Number.isFinite(w.helper.health) && w.helper.health >= 0);
  for (const [rows, slotted] of [[w.source, true], [w.destination, true], [w.hand, false]]) {
    assert.ok(Array.isArray(rows) && rows.length <= (slotted ? 27 : 1));
    for (const row of rows) {
      keys(row, slotted ? 'slot item count' : 'item count');
      assert.ok(typeof row.item === 'string' && Number.isSafeInteger(row.count) && row.count > 0 && row.count <= 64);
      if (slotted) assert.ok(Number.isInteger(row.slot) && row.slot >= 0 && row.slot < 27);
    }
    if (slotted) assert.equal(new Set(rows.map(r => r.slot)).size, rows.length);
  }
  const blocks = []; let n = 0;
  for (let x = -24; x <= 24; x++) for (let y = 77; y <= 89; y++) for (let z = -24; z <= 24; z++) blocks.push({ x, y, z, ...w.palette[w.indices[n++]] });
  return { bounds: w.bounds, blocks, source: w.source, destination: w.destination, hand: w.hand, noDrops: w.noDrops, expectedWorld: w.expectedWorld };
}
function validate(data) {
  canonical(data); // descriptors, depth, expansion and lossless JSON checked first
  keys(data, 'format version case binding starting_world actions results final_world');
  assert.equal(data.format, 'craftmax-reference-world'); assert.equal(data.version, 1);
  const { task, binding } = worldCase(data.case); assert.equal(data.binding, binding);
  validateIdle(task, unpackWorld(data.starting_world)); unpackWorld(data.final_world);
  // Only complete successful saved profiles are supported. TRUE is a complete
  // server block-state/tile-NBT comparison to the pinned authored final clone.
  // false===false would lose NBT differences and can never establish equality.
  assert.equal(data.final_world.expectedWorld, true);
  assert.equal(data.final_world.noDrops, true);
  assert.deepEqual(data.final_world.hand, []);
  assert.ok(Array.isArray(data.actions) && data.actions.length > 0 && data.actions.length <= task.budget.actions);
  assert.ok(Array.isArray(data.results) && data.results.length === data.actions.length);
  for (const [i, a] of data.actions.entries()) {
    keys(a, 'kind payload');
    assert.ok(['mc.goto', 'mc.dig', 'mc.place', 'mc.take', 'mc.store', 'mc.query', 'mc.stop'].includes(a.kind));
    assert.ok(validateParams(a.kind, { body: 'h_replay', deadline_s: 10, args: a.payload }).ok);
    if (a.kind === 'mc.query') assert.deepEqual(a.payload, { what: 'inventory' });
    if (['mc.goto', 'mc.dig', 'mc.place', 'mc.take', 'mc.store'].includes(a.kind)) assert.ok(['x', 'y', 'z'].every(k => Number.isFinite(a.payload[k]) && a.payload[k] >= taskBounds[k][0] && a.payload[k] <= taskBounds[k][1]));
    assert.ok(validateResult(a.kind, data.results[i]).ok);
    assert.ok(['done', 'rejected'].includes(data.results[i].status));
  }
  return task;
}
const taskBounds = { x: [-24, 24], y: [77, 89], z: [-24, 24] };

export function readWorldTape(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let raw;
  try {
    const stat = fstatSync(fd); assert.ok(stat.isFile() && stat.size <= MAX_BYTES);
    const buffer = Buffer.alloc(stat.size + 1); let n = 0, count;
    while (n < buffer.length && (count = readSync(fd, buffer, n, buffer.length - n, null))) n += count;
    assert.equal(n, stat.size);
    raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, n));
  } finally { closeSync(fd); }
  assert.ok(raw.endsWith('\n') && !raw.slice(0, -1).includes('\n'));
  const envelope = parseRow(raw); keys(envelope, 'data sha256');
  assert.equal(envelope.sha256, hash(envelope.data)); validate(envelope.data);
  const tape = freeze(envelope.data); loaded.add(tape); return tape;
}
function writeWorldTape(fd, data) {
  validate(data);
  const text = canonical({ data, sha256: hash(data) }) + '\n';
  assert.ok(Buffer.byteLength(text) <= MAX_BYTES);
  const bytes = Buffer.from(text); let n = 0;
  while (n < bytes.length) n += writeSync(fd, bytes, n, bytes.length - n);
  fsyncSync(fd);
}
export async function openWorldHost() {
  verifyOwnedReference(process.env);
  const { openIsolatedPaper } = await import('../jobs/isolated-paper.mjs');
  return openIsolatedPaper({ capacity: 1, ownerPhysics: false });
}
export async function recordWorld(path, { id = 'build-floor', open = openWorldHost } = {}) {
  requireDisposable(process.env);
  const acts = exampleActs(id);
  // Reserve privately before acquiring the destructive fixture. Failure leaves
  // an invalid empty capture, never a purported replayable prefix.
  path = capturePath(path);
  const fd = openSync(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
  let host;
  try {
    const { task, binding } = worldCase(id); let starting_world;
    host = await open();
    const observation = await host.run(task, { capture: true, acts, beforeActs: value => { starting_world = packWorld(value); } });
    const data = { format: 'craftmax-reference-world', version: 1, case: id, binding, starting_world,
      actions: acts, results: observation.provenance.receipts.map(r => r.result), final_world: packWorld(observation) };
    writeWorldTape(fd, data);
    assert.equal(hash(readWorldTape(path)), hash(data), 'capture readback differs');
    return { status: 'recorded', steps: acts.length };
  } finally { try { await host?.close(); } finally { closeSync(fd); } }
}
export async function replayWorld(tape, { open = openWorldHost } = {}) {
  assert.ok(loaded.has(tape), 'readWorldTape validation required');
  const task = validate(tape); // validate ALL inputs before any connection/reset
  requireDisposable(process.env);
  let host;
  const divergence = (step, field) => ({ status: 'diverged', step, field });
  const stop = {};
  let mismatch;
  try {
    host = await open();
    const observed = await host.run(task, { capture: true, acts: structuredClone(tape.actions),
      beforeActs: value => { if (!equal(packWorld(value), tape.starting_world)) { mismatch = divergence(0, 'starting_world'); throw stop; } },
      onReceipt: (result, step) => { if (!equal(result, tape.results[step - 1])) { mismatch = divergence(step, 'results'); throw stop; } } });
    if (!equal(packWorld(observed), tape.final_world)) return divergence(tape.actions.length, 'final_world');
    return { status: 'passed', steps: tape.actions.length };
  } catch (error) { if (mismatch) return mismatch; throw error; }
  finally { await host?.close(); }
}
