import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import {
  encodeWorldTape, decodeWorldTape, validateWorldTape, MAX_WORLD_TAPE_BYTES,
  MAX_WORLD_TAPE_RAW_BYTES, MAX_WORLD_TAPE_ROWS, MAX_WORLD_TAPE_ROW_BYTES,
} from '../world-tape.mjs';

const session = '00000000-0000-4000-8000-000000000001';
const trace = 'action-00000000-0000-4000-8000-000000000002';
const actor = `p_${'a'.repeat(64)}`;
const clone = value => structuredClone(value);
function fixture() {
  const base = { version: 1, session, source: 'connector', kind: 'wire', at: 1,
    correlation_id: trace, server: 'private-server', body: 'helper-private', generation: 1 };
  const wire = [
    { ...base, seq: 1, logical_time: 1, direction: 'to_adapter', payload: {
      message: { jsonrpc: '2.0', id: trace, method: 'mc.place', params: { body: base.body, args: { block: 'minecraft:stone' } } },
      cause_seq: null, credential_redacted: false,
    } },
    { ...base, seq: 2, logical_time: 2, direction: 'to_runtime', payload: {
      message: { jsonrpc: '2.0', id: trace, result: { status: 'done' } }, cause_seq: 1, credential_redacted: false,
    } },
  ];
  const rows = [
    { version: 1, type: 'snapshot', at: 0, origin: [0, 64, 0], size: [2, 1, 1], palette: ['minecraft:air', 'minecraft:stone'], runs: [[0, 1], [1, 1]] },
    { version: 1, type: 'poses', at: 1, actors: [{ id: actor, pos: [0.5, 65, 0], yaw: 0, pitch: -45 }] },
    { version: 1, type: 'block', at: 2, pos: [0, 64, 0], block: 'minecraft:stone', actor },
    { version: 1, type: 'action', at: 2, trace, session, seq: 1, result_seq: 2 },
  ];
  return { rows, wire };
}
const rejects = (fn, code) => assert.throws(fn, error => error.code === code);

test('offline roundtrip retains full rows and unchanged canonical action/seq joins', () => {
  const { rows, wire } = fixture();
  const before = clone({ rows, wire });
  const encoded = encodeWorldTape(rows, wire);
  assert.equal(encoded.droppedPoseRows, 0);
  assert.ok(encoded.worldTapeBytes.length <= MAX_WORLD_TAPE_BYTES);
  assert.deepEqual(decodeWorldTape(encoded.worldTapeBytes, wire), rows);
  assert.deepEqual({ rows, wire }, before);
  assert.equal(gunzipSync(encoded.worldTapeBytes).toString(), rows.map(row => JSON.stringify(row) + '\n').join(''));
});

test('every exported action requires exactly one action and result, not just matching text', () => {
  for (const mutate of [
    ({ wire }) => wire.pop(),
    ({ wire }) => { for (const row of wire) row.payload.message.id = trace.replace(/2$/, '3'); },
    ({ wire }) => { const result = clone(wire[1]); result.seq = result.logical_time = 3; wire.push(result); },
    ({ wire }) => { wire[0].payload.message.method = 'hello'; },
    ({ wire }) => { wire[0].payload.message.method = 'not-an-action'; },
  ]) {
    const { rows, wire } = fixture(); mutate({ rows, wire });
    rejects(() => encodeWorldTape(rows, wire), 'world_tape_join_cardinality');
  }
  const { rows, wire } = fixture();
  const other = clone(wire).map(row => ({ ...row, session: session.replace(/1$/, '9') }));
  rejects(() => encodeWorldTape(rows, [...wire, ...other]), 'world_tape_join_cardinality');
});

test('join mismatch, invalid causality, duplicate tape action all fail closed', () => {
  for (const key of ['session', 'seq', 'result_seq']) {
    const { rows, wire } = fixture();
    rows[3][key] = key === 'session' ? session.replace(/1$/, '9') : 9;
    rejects(() => encodeWorldTape(rows, wire), 'world_tape_join_mismatch');
  }
  for (const mutate of [
    wire => { wire[1].payload.cause_seq = null; },
    wire => { wire[1].server = 'other'; wire[1].payload.cause_seq = null; },
  ]) {
    const { rows, wire } = fixture(); mutate(wire);
    rejects(() => encodeWorldTape(rows, wire), 'world_tape_join_mismatch');
  }
  const { rows, wire } = fixture();
  wire[1].payload.cause_seq = 2;
  rejects(() => encodeWorldTape(rows, wire), 'invalid_world_tape_wire');
  rows.push(clone(rows[3]));
  rejects(() => encodeWorldTape(rows, fixture().wire), 'world_tape_duplicate_action');
});

test('wire JSON-RPC errors join without inventing successful world effects', () => {
  const { rows, wire } = fixture();
  delete wire[1].payload.message.result;
  wire[1].payload.message.error = { code: -32000, message: 'private refusal' };
  assert.deepEqual(decodeWorldTape(encodeWorldTape(rows, wire).worldTapeBytes, wire), rows);
});

test('private wire names/chat/prompts/replies are never copied to tape or diagnostics', () => {
  const { rows, wire } = fixture();
  const secrets = ['AliceExample', 'BobExample', 'private chat words', 'private model prompt', 'private model reply'];
  wire[0].payload.message.params.args = { text: secrets.join(' ') };
  wire[0].payload.message.method = 'mc.reply';
  wire[1].payload.message.result.evidence = { private: secrets };
  const bytes = encodeWorldTape(rows, wire).worldTapeBytes;
  for (const secret of secrets) assert.ok(!gunzipSync(bytes).includes(Buffer.from(secret)));
  for (const type of ['snapshot', 'poses', 'block', 'action']) {
    for (const key of ['name', 'chat', 'prompt', 'reply', 'text', 'args', 'evidence']) {
      const changed = clone(rows); changed.find(row => row.type === type)[key] = secrets[0];
      rejects(() => encodeWorldTape(changed, wire), 'invalid_world_tape_row');
    }
  }
  for (const value of ['AliceExample', 'player-AliceExample', '00000000-0000-4000-8000-000000000001']) {
    const changed = clone(rows); changed[1].actors[0].id = value;
    rejects(() => encodeWorldTape(changed, wire), 'invalid_world_tape_row');
  }
  rows[2].block = 'minecraft:aliceexample';
  rejects(() => encodeWorldTape(rows, wire), 'invalid_world_tape_block');
});

test('schema rejects nested text, malformed numeric fields, versions and RLE', () => {
  const { rows, wire } = fixture();
  for (const mutate of [
    rows => { rows[0].version = 2; },
    rows => { rows[1].actors[0].name = 'AliceExample'; },
    rows => { rows[1].actors[0].pos[0] = Infinity; },
    rows => { rows[1].actors[0].yaw = NaN; },
    rows => { rows[2].pos.push(1); },
    rows => { rows[3].trace = 'AliceExample'; },
    rows => { rows[0].runs = [[0, -1]]; },
  ]) {
    const changed = clone(rows); mutate(changed);
    rejects(() => validateWorldTape(changed, wire), 'invalid_world_tape_row');
  }
  for (const runs of [[[9, 2]], [[0, 1]], [[0, 3]]]) {
    const changed = clone(rows); changed[0].runs = runs;
    rejects(() => encodeWorldTape(changed, wire), 'invalid_world_tape_snapshot');
  }
  const duplicate = clone(rows); duplicate[1].actors.push(clone(duplicate[1].actors[0]));
  rejects(() => encodeWorldTape(duplicate, wire), 'world_tape_duplicate_actor');
  rejects(() => encodeWorldTape(rows.slice(1), wire), 'world_tape_snapshot_required');
  rejects(() => encodeWorldTape([...rows, clone(rows[0])], wire), 'world_tape_time_order');
});

test('decoder rejects malformed gzip, invalid UTF8, duplicate keys and incomplete rows', () => {
  const { rows, wire } = fixture();
  const text = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  rejects(() => decodeWorldTape(Buffer.from('not gzip'), wire), 'invalid_world_tape_gzip');
  rejects(() => decodeWorldTape(gzipSync(Buffer.from([0xff, 10])), wire), 'invalid_world_tape_gzip');
  for (const bad of [text.slice(0, -1), text + 'partial', text + '\n', '{\n']) {
    rejects(() => decodeWorldTape(gzipSync(bad), wire), 'invalid_world_tape_ndjson');
  }
  rejects(() => decodeWorldTape(gzipSync(text.replace('"version":1', '"version":2,"version":1')), wire), 'noncanonical_world_tape_ndjson');
  rejects(() => decodeWorldTape(gzipSync(text.replace('"version":1', '"version": 1')), wire), 'noncanonical_world_tape_ndjson');
});

test('oversized inputs refuse with fixed codes and never truncate', () => {
  const { rows, wire } = fixture();
  rejects(() => decodeWorldTape(Buffer.alloc(MAX_WORLD_TAPE_BYTES + 1), wire), 'world_tape_too_large');
  rejects(() => decodeWorldTape(gzipSync(Buffer.alloc(MAX_WORLD_TAPE_RAW_BYTES + 1, 32)), wire), 'invalid_world_tape_gzip');
  rejects(() => encodeWorldTape(Array(MAX_WORLD_TAPE_ROWS + 1).fill(rows[1]), wire), 'world_tape_row_limit');
  const huge = clone(rows); huge[0].chat = 'x'.repeat(MAX_WORLD_TAPE_ROW_BYTES);
  rejects(() => encodeWorldTape(huge, wire), 'world_tape_row_too_large');
  rejects(() => encodeWorldTape(rows, wire, { maxBytes: 1 }), 'world_tape_too_large');
  for (const maxBytes of [0, NaN, MAX_WORLD_TAPE_BYTES + 1]) {
    rejects(() => encodeWorldTape(rows, wire, { maxBytes }), 'invalid_world_tape_limit');
  }
});

test('size pressure removes only complete pose rows; non-pose bytes remain identical', () => {
  const { rows, wire } = fixture();
  const poses = Array.from({ length: 100 }, (_, i) => ({ version: 1, type: 'poses', at: 1,
    actors: [{ id: `p_${randomBytes(32).toString('hex')}`, pos: [i, 65, 0], yaw: i, pitch: 0 }] }));
  const input = [rows[0], ...poses, ...rows.slice(2)];
  const min = encodeWorldTape(input.filter(row => row.type !== 'poses'), wire).worldTapeBytes.length;
  const encoded = encodeWorldTape(input, wire, { maxBytes: min + 600 });
  assert.ok(encoded.droppedPoseRows > 0);
  assert.ok(encoded.worldTapeBytes.length <= min + 600);
  const decoded = decodeWorldTape(encoded.worldTapeBytes, wire);
  assert.deepEqual(decoded.filter(row => row.type !== 'poses'), input.filter(row => row.type !== 'poses'));
  assert.equal(decoded.length + encoded.droppedPoseRows, input.length);
  for (const pose of decoded.filter(row => row.type === 'poses')) assert.ok(poses.some(original => JSON.stringify(original) === JSON.stringify(pose)));
  const none = encodeWorldTape(input, wire, { maxBytes: min });
  assert.equal(none.droppedPoseRows, poses.length);
});
