import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { WireLog } from '../wire-log.mjs';
import { buildWorldTape, decodeWorldTape, writeWorldTapeFile, WorldTapeError, MAX_COMPRESSED_BYTES } from '../world-tape.mjs';

const ID = n => `action-${String(n).padStart(8, '0')}-1111-1111-1111-111111111111`;
const NAMES = ['Notch_Steve', 'Herobrine42'];
const SECRET = 'fixture-bearer-token-9f3a';
const CHAT = 'meet me at the secret base please';

function wireFixture(t, count = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'world-tape-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'wire.jsonl'), log = new WireLog(path);
  log.addCredentials([SECRET]);
  for (let n = 1; n <= count; n++) {
    const a = log.wire({ server: 's', generation: 1, direction: 'to_adapter', message: { jsonrpc: '2.0', id: ID(n), method: 'mc.reply',
      params: { body: 'h_00000001', deadline_s: 10, args: { text: `${CHAT} ${NAMES[0]}` } } } });
    log.wire({ server: 's', generation: 1, direction: 'to_runtime', message: { jsonrpc: '2.0', id: ID(n), result: { status: 'done', note: NAMES[1] } } }, a);
  }
  const event = log.wire({ server: 's', generation: 1, direction: 'to_runtime', message: { jsonrpc: '2.0', method: 'mc.heard', params: { text: CHAT } } });
  const decision = log.decision(event, { prompt: 'private-prompt-fixture', name: NAMES[0] });
  log.modelCall(decision, { reply: 'model-reply-fixture', credential: SECRET });
  log.close();
  return readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
}
const snapshot = (over = {}) => ({ at: 1000, min: { x: 0, y: 64, z: 0 }, size: { x: 2, y: 1, z: 2 },
  palette: ['minecraft:air', 'minecraft:stone'], runs: [[1, 3], [0, 1]], ...over });
const basic = rows => ({
  snapshot: snapshot(),
  poses: [{ at: 1200, actors: [{ actor: 'p_abc123', x: 1.234, y: 64, z: 2, yaw: 90.04 }, { actor: 'h_00000001', x: 0, y: 65, z: 0 }] },
    { at: 1400, actors: [{ actor: 'p_abc123', x: 2, y: 64, z: 2 }] }],
  blocks: [{ at: 1300, x: 1, y: 64, z: 1, block: 'minecraft:air', actor: 'h_00000001' }],
  actions: rows.length ? [{ trace: ID(1), seq: 1 }, { trace: ID(2), seq: 3 }] : [],
  wireRows: rows,
});
const code = fn => { try { fn(); } catch (e) { assert.ok(e instanceof WorldTapeError, e.stack); return e.code; } assert.fail('expected refusal'); };

test('gzip roundtrip: real gzip NDJSON, ordered rows, joined actions', t => {
  const rows = wireFixture(t);
  const tape = buildWorldTape(basic(rows), { forbid: [...NAMES, SECRET, CHAT] });
  assert.equal(tape.bytes[0], 0x1f); assert.equal(tape.bytes[1], 0x8b);
  const text = gunzipSync(tape.bytes).toString('utf8');
  assert.ok(text.endsWith('\n'));
  const parsed = text.trim().split('\n').map(JSON.parse);
  assert.deepEqual(parsed.map(r => r.type), ['snapshot', 'poses', 'block', 'poses', 'action', 'action']);
  assert.deepEqual(parsed, decodeWorldTape(tape.bytes));
  assert.equal(parsed[1].actors[0].x, 1.23);
  const actions = parsed.filter(r => r.type === 'action');
  assert.deepEqual(actions.map(a => [a.trace, a.seq, a.receipt_seq, a.op, a.body, a.status]),
    [[ID(1), 1, 2, 'mc.reply', 'h_00000001', 'done'], [ID(2), 3, 4, 'mc.reply', 'h_00000001', 'done']]);
  assert.equal(tape.stats.poseStride, 1);
  // Deterministic output.
  assert.deepEqual(buildWorldTape(basic(rows)).bytes, tape.bytes);
});

test('privacy: names, chat, credentials and unknown fields never reach the tape', t => {
  const rows = wireFixture(t);
  const tape = buildWorldTape(basic(rows));
  const text = gunzipSync(tape.bytes).toString('utf8').toLowerCase();
  for (const s of [...NAMES, SECRET, CHAT, 'hi bob', 'model-reply-fixture', 'private-prompt-fixture']) assert.ok(!text.includes(s.toLowerCase()), s);
  // Wire-log hashes of text are not copied either: only allowlisted action fields.
  assert.deepEqual(Object.keys(JSON.parse(text.trim().split('\n').at(-1))),
    ['type', 'at', 'trace', 'seq', 'receipt_seq', 'op', 'body', 'status']);
  // Inputs that carry names/chat/mind data are refused, not scrubbed silently.
  for (const bad of [
    { poses: [{ at: 1, actors: [{ actor: 'p_abc', x: 0, y: 0, z: 0, name: NAMES[0] }] }] },
    { poses: [{ at: 1, actors: [{ actor: NAMES[0], x: 0, y: 0, z: 0 }] }] },
    { blocks: [{ at: 1, x: 0, y: 0, z: 0, block: 'minecraft:stone', actor: 'Herobrine42' }] },
    { blocks: [{ at: 1, x: 0, y: 0, z: 0, block: 'minecraft:stone', chat: CHAT }] },
    { mindTape: { prompt: 'x' } }, { chat: [CHAT] },
  ]) assert.ok(['unknown_field', 'malformed_input'].includes(code(() => buildWorldTape({ snapshot: snapshot(), ...bad }))));
  // Caller-supplied forbidden strings are a last-line scan over the whole tape.
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot(), poses: [{ at: 1001, actors: [{ actor: 'p_herobrine42', x: 0, y: 0, z: 0 }] }] }, { forbid: ['Herobrine42'] })), 'forbidden_string');
  // Decoder rejects tapes with added fields too.
  const dirty = gzipSync(Buffer.from(gunzipSync(tape.bytes).toString().replace('"status":"done"', `"status":"done","text":"${CHAT}"`)));
  assert.equal(code(() => decodeWorldTape(dirty)), 'unknown_field');
});

test('joins: valid binding and every malformed binding is refused', t => {
  const rows = wireFixture(t);
  const build = (actions, wireRows = rows) => () => buildWorldTape({ snapshot: snapshot(), actions, wireRows });
  assert.doesNotThrow(build([{ trace: ID(1), seq: 1 }]));
  assert.equal(code(build([{ trace: ID(1), seq: 2 }])), 'join_failed');           // seq mismatch
  assert.equal(code(build([{ trace: ID(9), seq: 1 }])), 'join_failed');           // unknown trace
  assert.equal(code(build([{ trace: ID(1), seq: 1 }, { trace: ID(1), seq: 1 }])), 'join_failed'); // reused
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], [])), 'join_failed');
  assert.equal(code(build([{ trace: ID(1) }])), 'missing_field');
  assert.equal(code(build([{ trace: ID(1), seq: 1, extra: 1 }])), 'unknown_field');
  assert.equal(code(build([{ trace: 'bad id with spaces', seq: 1 }])), 'malformed_input');
  // Ambiguous action: the same id sent twice. Wire-log validation or the join must refuse it.
  const dup = structuredClone(rows.slice(0, 2));
  dup.push({ ...structuredClone(rows[0]), seq: 3, logical_time: 3 }, { ...structuredClone(rows[1]), seq: 4, logical_time: 4, payload: { ...rows[1].payload, cause_seq: 3 } });
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], dup)), 'join_failed');
  // Missing result.
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], rows.slice(0, 1))), 'join_failed');
  // Duplicate receipt.
  const twice = [...rows.slice(0, 2), { ...structuredClone(rows[1]), seq: 3, logical_time: 3 }];
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], twice)), 'join_failed');
  // Receipt from a different connection generation is not the action's result.
  const foreign = structuredClone(rows.slice(0, 2)); foreign[1].generation = 2;
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], foreign)), 'invalid_wire_log');
  // Null/wrong causal links cannot masquerade as a same-ID result.
  const unbound = structuredClone(rows.slice(0, 2)); unbound[1].payload.cause_seq = null;
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], unbound)), 'join_failed');
  const status = structuredClone(rows.slice(0, 2)); status[1].payload.message.result.status = 'notch_steve';
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], status)), 'join_failed');
  const op = structuredClone(rows.slice(0, 2)); op[0].payload.message.method = 'secret.prompt';
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], op)), 'join_failed');
  // Credential-redacted rows cannot attest anything.
  const redacted = structuredClone(rows.slice(0, 2)); redacted[1].payload.credential_redacted = true;
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], redacted)), 'join_failed');
  // Non-contiguous / forged wire log is refused before any join.
  const gap = structuredClone(rows.slice(0, 2)); gap[1].seq = 5; gap[1].logical_time = 5;
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], gap)), 'invalid_wire_log');
  assert.equal(code(build([{ trace: ID(1), seq: 1 }], [{ nope: 1 }])), 'invalid_wire_log');
});

test('limits: oversize inputs are refused by name before work', t => {
  const rows = wireFixture(t);
  const lim = limits => ({ limits });
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ poseFrames: 1 }))), 'input_too_large');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ blocks: 0 }))), 'bad_limit');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ compressedBytes: MAX_COMPRESSED_BYTES + 1 }))), 'bad_limit');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ wireRows: 3 }))), 'input_too_large');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ actors: 1 }))), 'bad_limit');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ actorsPerFrame: 1 }))), 'input_too_large');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ uncompressedBytes: 100 }))), 'tape_over_limit');
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot({ size: { x: 100000, y: 100000, z: 100000 } }) })), 'input_too_large');
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot({ runs: [[1, 3]] }) })), 'malformed_input'); // does not cover size
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot({ runs: [[2, 4]] }) })), 'malformed_input'); // bad palette index
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot({ palette: ['Stone'] }) })), 'malformed_input');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ inputNodes: 10 }))), 'input_too_large');
  assert.equal(code(() => buildWorldTape(basic(rows), lim({ inputBytes: 10 }))), 'input_too_large');
  const deep = {}; let cursor = deep; for (let i = 0; i < 40; i++) cursor = cursor.next = {};
  const nested = structuredClone(rows); nested[0].payload.message.extra = deep;
  assert.equal(code(() => buildWorldTape({ snapshot: snapshot(), wireRows: nested })), 'input_too_large');
  const tape = buildWorldTape(basic(rows));
  assert.equal(code(() => decodeWorldTape(tape.bytes, lim({ poseFrames: 1 }))), 'input_too_large');
  assert.equal(code(() => decodeWorldTape(tape.bytes, lim({ poseEntries: 2 }))), 'input_too_large');
  assert.equal(code(() => decodeWorldTape(tape.bytes, lim({ actions: 1 }))), 'input_too_large');
  // Decompression bomb: refused by the output bound, not expanded.
  const bomb = gzipSync(Buffer.alloc(8 * 1024 * 1024, 0x20));
  assert.equal(code(() => decodeWorldTape(bomb, lim({ uncompressedBytes: 1024 * 1024 }))), 'tape_over_limit');
  assert.equal(code(() => decodeWorldTape(Buffer.from('not gzip'))), 'bad_gzip');
  assert.equal(code(() => decodeWorldTape(Buffer.alloc(11), lim({ compressedBytes: 10 }))), 'tape_over_cap');
});

function poseFrames(n) {
  return Array.from({ length: n }, (_, i) => ({ at: 2000 + i * 200, actors: [
    { actor: 'p_abc123', x: i * 0.37 + (randomBytes(1)[0] / 255), y: 64, z: (randomBytes(1)[0] / 17) },
    { actor: 'h_00000001', x: randomBytes(1)[0] / 3, y: 65, z: randomBytes(1)[0] / 5 }] }));
}

test('overflow: deterministic downsampling fits the cap, else named refusal, never a partial row', () => {
  const input = { snapshot: snapshot(), poses: poseFrames(4000), blocks: [{ at: 2100, x: 1, y: 64, z: 1, block: 'minecraft:stone' }] };
  const full = buildWorldTape(input);
  const cap = Math.floor(full.stats.compressedBytes * 0.6);
  const small = buildWorldTape(input, { limits: { compressedBytes: cap } });
  assert.ok(small.stats.poseStride > 1 && small.bytes.length <= cap);
  assert.ok(small.stats.poseFramesOut < small.stats.poseFramesIn);
  const decoded = decodeWorldTape(small.bytes);          // every row complete and valid
  const poses = decoded.filter(r => r.type === 'poses');
  assert.equal(poses[0].at, input.poses[0].at);
  assert.equal(poses.at(-1).at, input.poses.at(-1).at);   // final frame preserved
  assert.equal(decoded.filter(r => r.type === 'block').length, 1);
  assert.deepEqual(buildWorldTape(input, { limits: { compressedBytes: cap } }).bytes, small.bytes);
  // Blocks and snapshot are never decimated: an impossible cap is a named refusal.
  assert.equal(code(() => buildWorldTape(input, { limits: { compressedBytes: 40 } })), 'tape_over_cap');
  // Truncating a valid tape mid-row is detected, not tolerated.
  const raw = gunzipSync(full.bytes);
  assert.equal(code(() => decodeWorldTape(gzipSync(raw.subarray(0, raw.length - 7)))), 'partial_row');
});

const rnd = (buf, i) => ((buf[i] << 16) | (buf[i + 1] << 8) | buf[i + 2]) % 29_000_000;

test('real 25 MiB cap: incompressible poses are downsampled under the cap', () => {
  const n = 1_000_000, buf = randomBytes(n * 9);
  const poses = Array.from({ length: n }, (_, i) => ({ at: 5000 + i, actors: [{ actor: 'p_abc123', x: rnd(buf, i * 9) + 0.25, y: rnd(buf, i * 9 + 3) + 0.5, z: rnd(buf, i * 9 + 6) + 0.75 },
    { actor: 'h_00000001', x: rnd(buf, i * 9 + 1) + 0.25, y: rnd(buf, i * 9 + 4) + 0.5, z: rnd(buf, i * 9 + 7) + 0.75 }] }));
  const tape = buildWorldTape({ snapshot: snapshot(), poses });
  assert.ok(tape.stats.poseStride > 1 && tape.bytes.length <= MAX_COMPRESSED_BYTES, JSON.stringify(tape.stats));
  const decoded = decodeWorldTape(tape.bytes);
  assert.equal(decoded.filter(r => r.type === 'poses').at(-1).at, 5000 + n - 1);
});

test('writeWorldTapeFile: exclusive 0600 local file that decodes back', t => {
  const dir = mkdtempSync(join(tmpdir(), 'world-tape-out-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tape = buildWorldTape({ snapshot: snapshot() });
  const path = join(dir, 'out.jsonl.gz');
  assert.equal(writeWorldTapeFile(path, tape).bytes, tape.bytes.length);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(decodeWorldTape(readFileSync(path)), decodeWorldTape(tape.bytes));
  assert.throws(() => writeWorldTapeFile(path, tape), /EEXIST/);   // never overwrite
  assert.equal(code(() => writeWorldTapeFile(join(dir, 'bad.gz'), { bytes: gzipSync('{"type":"snapshot"}\n') })), 'missing_field');
  assert.ok(!existsSync(join(dir, 'bad.gz')));
});

test('no network: module has no network imports and codec works with network primitives refused', async t => {
  const source = readFileSync(new URL('../world-tape.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map(m => m[1]).sort(), ['../driver/src/schema.mjs', './wire-log.mjs', 'node:fs', 'node:zlib']);
  assert.ok(!/\b(fetch|WebSocket|XMLHttpRequest|http|https|net|dgram|tls)\b\s*[.(]/.test(source.replace(/\/\/.*$/gm, '')));
  const refusing = () => { throw Error('network used'); };
  const net = await import('node:net'), originalFetch = globalThis.fetch, originalConnect = net.Socket.prototype.connect;
  globalThis.fetch = refusing; net.Socket.prototype.connect = refusing;
  t.after(() => { globalThis.fetch = originalFetch; net.Socket.prototype.connect = originalConnect; });
  const tape = buildWorldTape({ snapshot: snapshot(), poses: poseFrames(3) });
  assert.equal(decodeWorldTape(tape.bytes).length, 4);
});
