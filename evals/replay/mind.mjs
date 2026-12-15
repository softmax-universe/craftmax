// Lossless opt-in host tape, deliberately NOT the privacy-projected wire log.
// Offline replay never opens an adapter, dispatches an action, or calls a model.
import { openSync, closeSync, writeSync, fsyncSync, fstatSync, readSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { step as coreStep } from '../../minds/core/index.js';
import {guardStep} from '../../minds/core/guard.js';
import { menuStep } from '../../minds/menu/index.js';
import { villagerStep, productVillagerStep } from './villager.mjs';
import { referenceAwayStep } from './away.mjs';
import {productAwayStep} from './product-away.mjs';
import {ownerRepliesStep} from './owner-replies.mjs';
import {limitsStep} from './limits.mjs';
import {ownerWallTransition} from '../../driver/src/owner-wall-transition.mjs';
import {ownerStorageTransition} from '../../driver/src/owner-storage-transition.mjs';
import {smallJobsTransition} from '../../driver/src/small-jobs-transition.mjs';
import {recoverableBuildStep} from '../../driver/src/recoverable-build-transition.mjs';
import {roofPairStep} from './roof.mjs';

// Fixed code bindings only. A tape never supplies a module path or executable code.
const reducers = new Map([['product-roof',roofPairStep], ['product-away',productAwayStep], ['product-owner-storage',ownerStorageTransition], ['product-recovery',recoverableBuildStep], ['product-owner-wall',ownerWallTransition], ['product-limits',limitsStep], ['product-owner-replies',ownerRepliesStep], ['helper-guard',guardStep], ['small-jobs-product', smallJobsTransition], ['helper-core', coreStep], ['helper-menu', menuStep], ['demo-villager', villagerStep], ['demo-villager-product', productVillagerStep], ['reference-away', referenceAwayStep]]);

const MAX_BYTES = 64 * 1024 * 1024, MAX_LINE = 1024 * 1024, MAX_STEPS = 100000;
const loadedTapes = new WeakSet();
const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
// Strict JSON: no Date/toJSON, sparse arrays, nonfinite numbers, undefined or
// prototypes that stringify would silently erase. Bound nesting before recursion.
function json(value) {
  const memo = new WeakMap(), active = new WeakSet();
  const stringSize = value => {
    if (Buffer.byteLength(value) > MAX_LINE) throw Error('tape expanded JSON size limit');
    return Buffer.byteLength(JSON.stringify(value));
  };
  const visit = (v, depth) => {
    if (depth > 128) throw Error('tape JSON nesting limit');
    if (v === null || typeof v === 'boolean') return { bytes: v === null ? 4 : v ? 4 : 5, height: 0 };
    if (typeof v === 'string') return { bytes: stringSize(v), height: 0 };
    if (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)) return { bytes: String(v).length, height: 0 };
    if (!v || typeof v !== 'object' || Object.getPrototypeOf(v) !== (Array.isArray(v) ? Array.prototype : Object.prototype)) throw Error('lossy tape JSON');
    if (active.has(v)) throw Error('cyclic tape JSON');
    const cached = memo.get(v);
    if (cached) {
      if (depth + cached.height > 128) throw Error('tape JSON nesting limit');
      return cached;
    }
    const names = Reflect.ownKeys(v);
    if (names.some(k => typeof k !== 'string')) throw Error('lossy tape JSON');
    const descriptors = Object.getOwnPropertyDescriptors(v);
    for (const key of names) {
      const d = descriptors[key];
      if (d.get || d.set || (!d.enumerable && !(Array.isArray(v) && key === 'length'))) throw Error('lossy tape descriptor');
    }
    const keys = Object.keys(v);
    if (Array.isArray(v) && (keys.length !== v.length || keys.some((k, i) => k !== String(i)))) throw Error('lossy tape array');
    active.add(v);
    let bytes = 2, height = 0;
    for (const [i, key] of keys.entries()) {
      const child = visit(descriptors[key].value, depth + 1);
      bytes += child.bytes + (i ? 1 : 0) + (Array.isArray(v) ? 0 : stringSize(key) + 1);
      height = Math.max(height, child.height + 1);
      if (bytes > MAX_LINE) throw Error('tape expanded JSON size limit');
    }
    active.delete(v);
    const result = { bytes, height }; memo.set(v, result); return result;
  };
  if (visit(value, 0).bytes > MAX_LINE) throw Error('tape expanded JSON size limit');
}
export function canonical(value) {
  json(value);
  return JSON.stringify(value, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : x);
}
function freeze(value) {
  if (value && typeof value === 'object') { for (const v of Object.values(value)) freeze(v); Object.freeze(value); }
  return value;
}
function keys(row, expected) {
  if (!row || typeof row !== 'object' || Array.isArray(row) ||
      !isDeepStrictEqual(Object.keys(row).sort(), expected.split(' ').sort())) throw Error('invalid tape fields');
}
function header(row) {
  json(row);
  keys(row, 'format version mind body initial_memory');
  if (row.format !== 'craftmax-mind-tape' || row.version !== 1 || !reducers.has(row.mind)) throw Error('unsupported tape format');
  if (typeof row.body !== 'string' || !row.body.length || row.body.length > 256 || row.initial_memory?.body !== row.body) throw Error('invalid tape body');
}
function event(row, body) {
  json(row);
  if (!row || typeof row.kind !== 'string' || !row.kind.length || row.body !== body) throw Error('invalid tape event body/kind');
}
function output(out, body) {
  json(out);
  keys(out, 'actions memory');
  if (!Array.isArray(out.actions) || out.memory?.body !== body) throw Error('invalid tape step output');
}

/** Use returned actions for host dispatch; record all resulting events, including
 * recorded-port llm.reply, before the next advance. finish only at the intended
 * session boundary. close without finish leaves explicitly incomplete evidence.
 */
export class MindTape {
  #fd; #memory; #body; #step; #seq = 0; #bytes = 0; #digest = createHash('sha256');
  constructor(path, { body, initialMemory, mind = 'helper-core' }) {
    json(initialMemory);
    this.#memory = structuredClone(initialMemory); this.#body = body;
    const first = { format: 'craftmax-mind-tape', version: 1, mind, body, initial_memory: this.#memory };
    header(first); this.#step = reducers.get(mind);
    this.#fd = openSync(path, 'wx', 0o600);
    try { this.#write(first); } catch (error) { this.close(); throw error; }
  }
  #write(row, digest = true) {
    if (this.#fd === undefined) throw Error('tape closed');
    const raw = Buffer.from(canonical(row) + '\n');
    if (raw.length > MAX_LINE || this.#bytes + raw.length > MAX_BYTES) throw Error('tape size limit');
    for (let off = 0; off < raw.length;) {
      const n = writeSync(this.#fd, raw, off, raw.length - off);
      if (!n) throw Error('short tape write');
      off += n;
    }
    fsyncSync(this.#fd); this.#bytes += raw.length;
    if (digest) this.#digest.update(raw);
  }
  advance(input) {
    if (this.#fd === undefined) throw Error('tape closed');
    try {
      if (this.#seq >= MAX_STEPS) throw Error('tape step limit');
      event(input, this.#body);
      const e = freeze(structuredClone(input)), m = freeze(structuredClone(this.#memory));
      const out = this.#step(e, m); output(out, this.#body);
      this.#write({ type: 'step', seq: this.#seq + 1, event: e, actions: out.actions, memory_sha256: hash(out.memory) });
      this.#seq++; this.#memory = structuredClone(out.memory);
      return out;
    } catch (error) { this.close(); throw error; }
  }
  finish() {
    if (this.#fd === undefined) throw Error('tape closed');
    try {
      if (!this.#seq) throw Error('empty tape');
      const sha256 = this.#digest.digest('hex');
      this.#write({ type: 'end', steps: this.#seq, sha256 }, false);
      return sha256;
    } finally { this.close(); }
  }
  close() { if (this.#fd !== undefined) { closeSync(this.#fd); this.#fd = undefined; } }
}

export function parseRow(line) {
  const row = JSON.parse(line); // syntax first; bounded line, no evaluation
  const stack = [];
  for (const match of line.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],]/g)) {
    const token = match[0], top = stack.at(-1);
    if (token === '{') stack.push({ keys: new Set(), key: true });
    else if (token === '[') stack.push({ keys: null });
    else if (token === '}' || token === ']') stack.pop();
    else if (token === ',') { if (top?.keys) top.key = true; }
    else if (top?.keys && top.key) {
      const key = JSON.parse(token);
      if (top.keys.has(key)) throw Error('duplicate tape JSON member');
      top.keys.add(key); top.key = false;
    }
  }
  return row;
}

// Read one bounded regular file, not a FIFO/device/symlink. No wire-log fallback:
// hashed text/model records cannot be reconstructed and must never count as replay.
export function readSealedRows(path, {expectedSha256,validateHeader} = {}) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let raw;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw Error('tape requires bounded regular file');
    // Fixed-size read also bounds a concurrently growing file.
    const buffer = Buffer.alloc(stat.size + 1);
    // readFileSync with a fd would read through concurrent growth without a cap.
    let n = 0;
    while (n < buffer.length) {
      const count = readSync(fd, buffer, n, buffer.length - n, null);
      if (!count) break;
      n += count;
    }
    if (n !== stat.size) throw Error('tape changed while reading');
    // A default TextDecoder strips a UTF-8 BOM, changing the byte stream
    // before checksum verification. Our writer never emits one; reject it.
    if (n >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) throw Error('tape BOM forbidden');
    raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, n));
  } finally { closeSync(fd); }
  if (!raw.endsWith('\n')) throw Error('incomplete tape');
  // Bound allocation before checking row count: newline-dense input otherwise
  // allocates millions of array entries inside the byte cap. One extra row
  // beyond a maximal complete tape is enough to reject the entire input.
  const lines = raw.slice(0, -1).split('\n', MAX_STEPS + 3);
  if (lines.length > MAX_STEPS + 2 || lines.some(line => Buffer.byteLength(line) + 1 > MAX_LINE)) throw Error('tape size limit');
  const rows = lines.map(parseRow);
  validateHeader?.(rows[0]);
  const end = rows.at(-1);
  if (end?.type !== 'end') throw Error('incomplete tape');
  keys(end, 'type steps sha256');
  if (!Number.isSafeInteger(end.steps) || end.steps < 1 || end.steps !== rows.length - 2) throw Error('invalid tape step count');
  const checksum = createHash('sha256').update(lines.slice(0, -1).join('\n') + '\n').digest('hex');
  if (end.sha256 !== checksum) throw Error('tape checksum mismatch');
  if (expectedSha256 !== undefined && checksum !== expectedSha256) throw Error('tape differs from sealed capture');
  return rows;
}

export function readTape(path, options = {}) {
  const rows = readSealedRows(path, {...options,validateHeader:row=>{
    if (row?.format !== 'craftmax-mind-tape') throw Error('unsupported tape format (wire logs are not lossless)');
    header(row);
  }});
  const steps = rows.slice(1, -1);
  for (const [i, row] of steps.entries()) {
    keys(row, 'type seq event actions memory_sha256');
    if (row.type !== 'step' || row.seq !== i + 1 || !Array.isArray(row.actions) ||
        typeof row.memory_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.memory_sha256)) throw Error('invalid tape step');
    event(row.event, rows[0].body); json(row.actions);
  }
  const tape = freeze({ header: rows[0], steps });
  loadedTapes.add(tape);
  return tape;
}

// Injection is an in-process test seam only; CLI uses fixed real reducer bindings.
export function replayMind(tape, options = {}) {
  return replayTo(tape, options, tape?.steps?.length, false);
}

// Canonical verified checkpoint: never accepts caller-supplied per-step resets.
export function replayCheckpoint(tape, {body, at} = {}) {
  return replayTo(tape, {body}, at, true);
}

export function advanceCheckpoint(mind, input, memory) {
  const step = reducers.get(mind);
  if (!step) throw Error('unsupported tape binding');
  json(memory); event(input, memory.body);
  const out = step(freeze(structuredClone(input)), freeze(structuredClone(memory)));
  output(out, memory.body);
  return freeze(structuredClone(out));
}

function replayTo(tape, { body, step } = {}, at, checkpoint) {
  if (!loadedTapes.has(tape)) throw Error('readTape validation required');
  if (typeof body !== 'string' || body !== tape.header.body) throw Error('explicit matching --body required');
  if (!Number.isSafeInteger(at) || at < 0 || at > tape.steps.length) throw Error('invalid checkpoint index');
  step ??= reducers.get(tape.header.mind);
  let memory = freeze(structuredClone(tape.header.initial_memory));
  for (const row of tape.steps.slice(0, at)) {
    const out = step(freeze(structuredClone(row.event)), memory);
    output(out, body);
    if (!isDeepStrictEqual(out.actions, row.actions)) {
      if (checkpoint) throw Error('checkpoint diverged');
      return { status: 'diverged', step: row.seq, field: 'actions' };
    }
    if (hash(out.memory) !== row.memory_sha256) {
      if (checkpoint) throw Error('checkpoint diverged');
      return { status: 'diverged', step: row.seq, field: 'memory' };
    }
    memory = freeze(structuredClone(out.memory));
  }
  return checkpoint ? freeze(structuredClone(memory)) : { status: 'passed', steps: tape.steps.length };
}
