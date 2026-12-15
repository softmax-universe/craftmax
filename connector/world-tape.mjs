// Offline world-tape codec (idea #145 slice 1). Local, opt-in library only: no
// network, viewer, upload, recorder hook or adapter/wire change. Callers pass
// already-trusted observation projections plus validated wire-log rows; output is
// one complete gzip NDJSON buffer or a named refusal, never a partial tape.
import { gzipSync, gunzipSync } from 'node:zlib';
import { openSync, writeSync, fsyncSync, closeSync, unlinkSync } from 'node:fs';
import { validateSession } from './wire-log.mjs';
import { schemas } from '../driver/src/schema.mjs';

export const MAX_COMPRESSED_BYTES = 25 * 1024 * 1024;
export const HARD_LIMITS = Object.freeze({
  uncompressedBytes: 128 * 1024 * 1024,
  snapshotCells: 64 * 1024 * 1024,
  snapshotRuns: 2_000_000,
  palette: 4096,
  poseFrames: 1_000_000,
  poseEntries: 4_000_000,
  actorsPerFrame: 256,
  blocks: 2_000_000,
  actions: 200_000,
  wireRows: 400_000,
  rowBytes: 65_536,
  inputNodes: 20_000_000,
  inputBytes: 256 * 1024 * 1024,
});
// Deterministic pose decimation ladder; the first and last frame always survive.
export const DOWNSAMPLE_STRIDES = Object.freeze([2, 4, 8, 16, 32, 64]);

export class WorldTapeError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'WorldTapeError';
    this.code = code;
  }
}
const refuse = (code, detail) => { throw new WorldTapeError(code, detail); };

const ACTOR = /^[ph]_[0-9A-Za-z_-]{1,70}$/;       // spec defs player_id / body_id
const BLOCK = /^minecraft:[a-z0-9_/.]{1,120}$/;    // same shape the wire log keeps in clear
const TRACE = /^action-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const OPS = new Set([...schemas.keys()].filter(k => k.startsWith('ops/')).map(k => k.slice(4, -5)));
const STATUSES = new Set(['done', 'rejected', 'failed', 'cancelled', 'timed_out', 'error']);
const MS = v => Number.isSafeInteger(v) && v >= 0;
const COORD = v => Number.isSafeInteger(v) && Math.abs(v) <= 30_000_000;
const plain = v => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

function exact(obj, allowed, what, optional = []) {
  if (!plain(obj)) refuse('malformed_input', `${what} must be a plain object`);
  for (const key of Object.keys(obj)) if (!allowed.includes(key) && !optional.includes(key)) refuse('unknown_field', `${what}.${key}`);
  for (const key of allowed) if (!Object.hasOwn(obj, key)) refuse('missing_field', `${what}.${key}`);
  return obj;
}
const list = (v, max, what) => {
  if (!Array.isArray(v)) refuse('malformed_input', `${what} must be an array`);
  if (v.length > max) refuse('input_too_large', `${what} has ${v.length} entries, limit ${max}`);
  return v;
};
const num = (v, what, max = 30_000_000, digits = 2) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > max) refuse('malformed_input', what);
  const scale = 10 ** digits;
  return Math.round(v * scale) / scale + 0; // + 0 normalizes -0
};
const pos3 = (v, what) => {
  exact(v, ['x', 'y', 'z'], what);
  for (const k of ['x', 'y', 'z']) if (!COORD(v[k])) refuse('malformed_input', `${what}.${k}`);
  return { x: v.x, y: v.y, z: v.z };
};

function limitsFor(options) {
  const out = { ...HARD_LIMITS, compressedBytes: MAX_COMPRESSED_BYTES };
  for (const [key, value] of Object.entries(options.limits ?? {})) {
    const hard = key === 'compressedBytes' ? MAX_COMPRESSED_BYTES : HARD_LIMITS[key];
    if (hard === undefined || !Number.isSafeInteger(value) || value < 1 || value > hard) refuse('bad_limit', key);
    out[key] = value;
  }
  return out;
}

// Bound traversal before validating wire projections (whose payloads may contain
// nested opaque data). Inputs are trusted JSON projections, never live objects.
function boundInput(input, limits) {
  let nodes = 0, bytes = 0;
  const visit = (v, depth) => {
    if (++nodes > limits.inputNodes || depth > 32) refuse('input_too_large', 'input work budget');
    if (typeof v === 'string') bytes += Buffer.byteLength(v);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) bytes += 8;
    else if (Array.isArray(v)) {
      if (v.length > limits.inputNodes - nodes) refuse('input_too_large', 'input array');
      for (const entry of v) visit(entry, depth + 1);
    } else if (plain(v)) {
      for (const key of Object.keys(v)) {
        bytes += Buffer.byteLength(key);
        const d = Object.getOwnPropertyDescriptor(v, key);
        if (!Object.hasOwn(d, 'value')) refuse('malformed_input', 'accessor input');
        visit(d.value, depth + 1);
      }
    } else refuse('malformed_input', 'input must be JSON data');
    if (bytes > limits.inputBytes) refuse('input_too_large', 'input byte budget');
  };
  visit(input, 0);
}

// ---- row projections (explicit allowlists) ---------------------------------

function snapshotRow(input, limits) {
  exact(input, ['at', 'min', 'size', 'palette', 'runs'], 'snapshot');
  if (!MS(input.at)) refuse('malformed_input', 'snapshot.at');
  const min = pos3(input.min, 'snapshot.min');
  exact(input.size, ['x', 'y', 'z'], 'snapshot.size');
  let cells = 1;
  for (const k of ['x', 'y', 'z']) {
    if (!Number.isSafeInteger(input.size[k]) || input.size[k] < 1) refuse('malformed_input', `snapshot.size.${k}`);
    cells *= input.size[k];
    if (cells > limits.snapshotCells) refuse('input_too_large', `snapshot cells exceed ${limits.snapshotCells}`);
  }
  const palette = list(input.palette, limits.palette, 'snapshot.palette');
  if (!palette.length || palette.some(b => typeof b !== 'string' || !BLOCK.test(b))) refuse('malformed_input', 'snapshot.palette');
  if (new Set(palette).size !== palette.length) refuse('malformed_input', 'snapshot.palette duplicate');
  const runs = list(input.runs, limits.snapshotRuns, 'snapshot.runs');
  let total = 0;
  const outRuns = runs.map(run => {
    if (!Array.isArray(run) || run.length !== 2 || !Number.isSafeInteger(run[0]) || run[0] < 0 || run[0] >= palette.length ||
        !Number.isSafeInteger(run[1]) || run[1] < 1) refuse('malformed_input', 'snapshot.runs entry');
    total += run[1];
    if (total > cells) refuse('malformed_input', 'snapshot runs exceed size');
    return [run[0], run[1]];
  });
  if (total !== cells) refuse('malformed_input', 'snapshot runs do not cover size');
  return { type: 'snapshot', at: input.at, min, size: { x: input.size.x, y: input.size.y, z: input.size.z }, palette: [...palette], runs: outRuns };
}

function poseRows(frames, limits) {
  list(frames, limits.poseFrames, 'poses');
  let entries = 0;
  return frames.map((frame, i) => {
    exact(frame, ['at', 'actors'], `poses[${i}]`);
    if (!MS(frame.at)) refuse('malformed_input', `poses[${i}].at`);
    const actors = list(frame.actors, limits.actorsPerFrame, `poses[${i}].actors`);
    entries += actors.length;
    if (entries > limits.poseEntries) refuse('input_too_large', `pose entries exceed ${limits.poseEntries}`);
    const seen = new Set();
    return { type: 'poses', at: frame.at, actors: actors.map((a, j) => {
      exact(a, ['actor', 'x', 'y', 'z'], `poses[${i}].actors[${j}]`, ['yaw', 'pitch']);
      if (typeof a.actor !== 'string' || !ACTOR.test(a.actor)) refuse('malformed_input', `poses[${i}].actors[${j}].actor must be a p_/h_ pseudonymous ID`);
      if (seen.has(a.actor)) refuse('malformed_input', `poses[${i}] duplicate actor`);
      seen.add(a.actor);
      const out = { actor: a.actor, x: num(a.x, 'pose.x'), y: num(a.y, 'pose.y'), z: num(a.z, 'pose.z') };
      if (a.yaw !== undefined) out.yaw = num(a.yaw, 'pose.yaw', 10_000, 1);
      if (a.pitch !== undefined) out.pitch = num(a.pitch, 'pose.pitch', 10_000, 1);
      return out;
    }) };
  });
}

function blockRows(blocks, limits) {
  list(blocks, limits.blocks, 'blocks');
  return blocks.map((b, i) => {
    exact(b, ['at', 'x', 'y', 'z', 'block'], `blocks[${i}]`, ['actor']);
    if (!MS(b.at)) refuse('malformed_input', `blocks[${i}].at`);
    const p = pos3({ x: b.x, y: b.y, z: b.z }, `blocks[${i}]`);
    if (typeof b.block !== 'string' || !BLOCK.test(b.block)) refuse('malformed_input', `blocks[${i}].block`);
    const out = { type: 'block', at: b.at, ...p, block: b.block };
    if (b.actor !== undefined) {
      if (typeof b.actor !== 'string' || !ACTOR.test(b.actor)) refuse('malformed_input', `blocks[${i}].actor must be a p_/h_ pseudonymous ID`);
      out.actor = b.actor;
    }
    return out;
  });
}

// Each action binds a caller-claimed (trace, seq) to exactly one trusted wire
// action and exactly one same-scope receipt. Anything else is refused.
function actionRows(actions, wireRows, limits) {
  list(actions, limits.actions, 'actions');
  list(wireRows, limits.wireRows, 'wireRows');
  if (actions.length && !wireRows.length) refuse('join_failed', 'actions require wire rows');
  if (wireRows.length) {
    try { validateSession(wireRows); } catch (e) { refuse('invalid_wire_log', e.message); }
  }
  const sent = new Map(), received = new Map();
  for (const row of wireRows) {
    if (row.kind !== 'wire') continue;
    const message = row.payload.message, id = message.id;
    if (typeof id !== 'string') continue;
    if (row.direction === 'to_adapter' && message.method !== 'hello') {
      (sent.get(id) ?? sent.set(id, []).get(id)).push(row);
    } else if (row.direction === 'to_runtime') {
      (received.get(id) ?? received.set(id, []).get(id)).push(row);
    }
  }
  const traces = new Set();
  return actions.map((a, i) => {
    exact(a, ['trace', 'seq'], `actions[${i}]`);
    if (typeof a.trace !== 'string' || !TRACE.test(a.trace)) refuse('malformed_input', `actions[${i}].trace`);
    if (!Number.isSafeInteger(a.seq) || a.seq < 1) refuse('malformed_input', `actions[${i}].seq`);
    if (traces.has(a.trace)) refuse('join_failed', `duplicate trace in actions: ${a.trace}`);
    traces.add(a.trace);
    const out = sent.get(a.trace) ?? [];
    if (out.length === 0) refuse('join_failed', `no wire action for trace ${a.trace}`);
    if (out.length > 1) refuse('join_failed', `ambiguous wire action for trace ${a.trace}`);
    const [action] = out;
    if (action.seq !== a.seq) refuse('join_failed', `seq mismatch for trace ${a.trace}`);
    const same = (received.get(a.trace) ?? []).filter(r => r.session === action.session &&
      r.server === action.server && r.generation === action.generation);
    if (same.length === 0) refuse('join_failed', `no wire result for trace ${a.trace}`);
    if (same.length > 1) refuse('join_failed', `ambiguous wire result for trace ${a.trace}`);
    const [receipt] = same;
    if (receipt.payload.cause_seq !== action.seq || receipt.body !== action.body ||
        receipt.correlation_id !== action.correlation_id) refuse('join_failed', `receipt cause mismatch for trace ${a.trace}`);
    if (receipt.seq <= action.seq) refuse('join_failed', `result precedes action for trace ${a.trace}`);
    if (action.payload.credential_redacted || receipt.payload.credential_redacted) refuse('join_failed', `credential-redacted row for trace ${a.trace}`);
    const m = receipt.payload.message, hasResult = Object.hasOwn(m, 'result'), hasError = Object.hasOwn(m, 'error');
    if (hasResult === hasError) refuse('join_failed', `receipt for trace ${a.trace} is neither result nor error`);
    const status = hasError ? 'error' : m.result?.status;
    if (typeof status !== 'string' || !STATUSES.has(status)) refuse('join_failed', `unusable status for trace ${a.trace}`);
    const op = action.payload.message.method;
    if (typeof op !== 'string' || !OPS.has(op)) refuse('join_failed', `unusable op for trace ${a.trace}`);
    if (action.body !== null && (typeof action.body !== 'string' || !ACTOR.test(action.body))) refuse('join_failed', `unusable body for trace ${a.trace}`);
    return { type: 'action', at: action.at, trace: a.trace, seq: action.seq, receipt_seq: receipt.seq, op, body: action.body, status };
  });
}

// ---- encoding --------------------------------------------------------------

const ORDER = { snapshot: 0, block: 1, poses: 2, action: 3 };
function ndjson(rows, limits) {
  const lines = [];
  let bytes = 0;
  for (const row of rows) {
    const line = JSON.stringify(row) + '\n';
    const n = Buffer.byteLength(line);
    if (row.type !== 'snapshot' && n > limits.rowBytes) refuse('row_too_large', row.type);  // snapshot is bounded by runs/palette/uncompressed caps
    bytes += n;
    if (bytes > limits.uncompressedBytes) refuse('tape_over_limit', `uncompressed tape exceeds ${limits.uncompressedBytes} bytes`);
    lines.push(line);
  }
  return Buffer.from(lines.join(''));
}

function decimate(frames, stride) {
  return frames.filter((_, i) => i % stride === 0 || i === frames.length - 1);
}

/**
 * buildWorldTape({snapshot, poses, blocks, actions, wireRows}, {limits, forbid})
 * -> { bytes: Buffer(gzip NDJSON), rows, stats }
 * `forbid` lists known names/secrets; any occurrence in the tape refuses it.
 */
export function buildWorldTape(input, options = {}) {
  exact(input, ['snapshot'], 'input', ['poses', 'blocks', 'actions', 'wireRows']);
  const limits = limitsFor(options);
  boundInput(input, limits);
  const snapshot = snapshotRow(input.snapshot, limits);
  const poses = poseRows(input.poses ?? [], limits);
  const blocks = blockRows(input.blocks ?? [], limits);
  const actions = actionRows(input.actions ?? [], input.wireRows ?? [], limits);
  const forbid = options.forbid ?? [];
  if (!Array.isArray(forbid) || forbid.length > 256) refuse('bad_option', 'forbid');
  if (forbid.some(s => typeof s !== 'string' || s.length > 256)) refuse('bad_option', 'forbid');
  if (!Array.isArray(forbid) || forbid.some(s => typeof s !== 'string' || !s.length)) refuse('bad_option', 'forbid');
  const assemble = frames => {
    const merged = [...blocks, ...frames, ...actions].map((row, i) => ({ row, i }))
      .sort((a, b) => a.row.at - b.row.at || ORDER[a.row.type] - ORDER[b.row.type] || a.i - b.i);
    if (merged.length && merged[0].row.at < snapshot.at) refuse('malformed_input', 'row precedes snapshot');
    return [snapshot, ...merged.map(m => m.row)];
  };
  const attempt = frames => {
    const rows = assemble(frames);
    const raw = ndjson(rows, limits);
    const text = raw.toString('utf8').toLowerCase();
    for (const s of forbid) if (text.includes(s.toLowerCase())) refuse('forbidden_string', 'tape contains a forbidden name or secret');
    return { rows, bytes: gzipSync(raw, { level: 6 }), uncompressedBytes: raw.length };
  };
  // Over either size bound (uncompressed or compressed) the only lossy step is
  // deterministic pose decimation; snapshot, blocks and actions are never dropped.
  const tooBig = out => out === null || out.bytes.length > limits.compressedBytes;
  const tryAttempt = frames => { try { return attempt(frames); } catch (e) { if (e?.code === 'tape_over_limit') return null; throw e; } };
  let stride = 1, out = tryAttempt(poses);
  for (const next of DOWNSAMPLE_STRIDES) {
    if (!tooBig(out) || poses.length < 3) break;
    stride = next;
    out = tryAttempt(decimate(poses, stride));
  }
  if (out === null) refuse('tape_over_limit', `uncompressed tape exceeds ${limits.uncompressedBytes} bytes even at pose stride ${stride}`);
  if (out.bytes.length > limits.compressedBytes) {
    refuse('tape_over_cap', `compressed tape ${out.bytes.length} bytes exceeds ${limits.compressedBytes} even at pose stride ${stride}`);
  }
  return { bytes: out.bytes, rows: out.rows, stats: { compressedBytes: out.bytes.length, uncompressedBytes: out.uncompressedBytes,
    rows: out.rows.length, poseStride: stride, poseFramesIn: poses.length, poseFramesOut: out.rows.filter(r => r.type === 'poses').length } };
}

// ---- decoding (bounded) ----------------------------------------------------

/** Decode and re-validate a tape with bounded input, output and row counts. */
export function decodeWorldTape(bytes, options = {}) {
  const limits = limitsFor(options);
  if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) refuse('malformed_input', 'tape must be bytes');
  if (bytes.length > limits.compressedBytes) refuse('tape_over_cap', 'compressed tape exceeds cap');
  let raw;
  try { raw = gunzipSync(bytes, { maxOutputLength: limits.uncompressedBytes }); } catch (e) {
    refuse(e?.code === 'ERR_BUFFER_TOO_LARGE' ? 'tape_over_limit' : 'bad_gzip', e?.code ?? e.message);
  }
  if (!raw.length || raw[raw.length - 1] !== 0x0a) refuse('partial_row', 'tape does not end in a complete row');
  const rows = [];
  const maxRows = 1 + limits.poseFrames + limits.blocks + limits.actions;
  for (let start = 0; start < raw.length;) {
    if (rows.length >= maxRows) refuse('input_too_large', 'decoded row count');
    const end = raw.indexOf(0x0a, start);
    if (rows.length && end - start > limits.rowBytes) refuse('row_too_large', `row ${rows.length}`);
    let row; try { row = JSON.parse(raw.subarray(start, end).toString('utf8')); } catch { refuse('partial_row', `row ${rows.length}`); }
    boundInput(row, limits);
    rows.push(row);
    start = end + 1;
  }
  const first = rows[0];
  if (!plain(first) || first.type !== 'snapshot') refuse('malformed_input', 'tape must start with a snapshot');
  const { type: _type, ...snapshotInput } = first;
  const snapshot = snapshotRow(snapshotInput, limits);
  if (JSON.stringify(snapshot) !== JSON.stringify(first)) refuse('malformed_input', 'snapshot is not canonical');
  let last = snapshot.at, entries = 0;
  const counts = { poses: 0, block: 0, action: 0 }, traces = new Set();
  for (const [i, row] of rows.slice(1).entries()) {
    if (!plain(row)) refuse('malformed_input', `row ${i + 1}`);
    const { type, ...rest } = row;
    let checked;
    if (type === 'poses') [checked] = poseRows([rest], limits);
    else if (type === 'block') [checked] = blockRows([rest], limits);
    else if (type === 'action') checked = decodeAction(rest);
    else refuse(type === 'snapshot' ? 'duplicate_snapshot' : 'unknown_row', `row ${i + 1}`);
    const cap = type === 'poses' ? limits.poseFrames : type === 'block' ? limits.blocks : limits.actions;
    if (++counts[type] > cap) refuse('input_too_large', `decoded ${type} count`);
    if (type === 'poses' && (entries += row.actors.length) > limits.poseEntries) refuse('input_too_large', 'decoded pose entries');
    if (type === 'action') {
      if (traces.has(row.trace)) refuse('join_failed', 'duplicate decoded trace');
      traces.add(row.trace);
    }
    if (JSON.stringify(checked) !== JSON.stringify(row)) refuse('malformed_input', `row ${i + 1} is not canonical`);
    if (row.at < last) refuse('malformed_input', `row ${i + 1} out of order`);
    last = row.at;
  }
  return rows;
}
function decodeAction(a) {
  exact(a, ['at', 'trace', 'seq', 'receipt_seq', 'op', 'body', 'status'], 'action');
  if (!MS(a.at) || typeof a.trace !== 'string' || !TRACE.test(a.trace) || !Number.isSafeInteger(a.seq) || a.seq < 1 ||
      !Number.isSafeInteger(a.receipt_seq) || a.receipt_seq <= a.seq || typeof a.op !== 'string' || !OPS.has(a.op) ||
      (a.body !== null && (typeof a.body !== 'string' || !ACTOR.test(a.body))) || typeof a.status !== 'string' || !STATUSES.has(a.status)) refuse('malformed_input', 'action');
  return { type: 'action', at: a.at, trace: a.trace, seq: a.seq, receipt_seq: a.receipt_seq, op: a.op, body: a.body, status: a.status };
}

/** Explicit opt-in local write: exclusive 0600 file, complete or removed. */
export function writeWorldTapeFile(path, tape) {
  if (!tape || !Buffer.isBuffer(tape.bytes)) refuse('malformed_input', 'tape');
  decodeWorldTape(tape.bytes);
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (let off = 0; off < tape.bytes.length;) {
      const n = writeSync(fd, tape.bytes, off, tape.bytes.length - off);
      if (!n) throw Error('short write');
      off += n;
    }
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    try { unlinkSync(path); } catch { /* best effort */ }
    refuse('write_failed', e.message);
  }
  closeSync(fd);
  return { path, bytes: tape.bytes.length };
}
