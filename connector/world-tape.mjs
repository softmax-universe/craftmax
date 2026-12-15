// Offline fixture codec only. No recorder, filesystem, upload or world authority.
import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import minecraftData from 'minecraft-data';
import { validateSession } from './wire-log.mjs';
import { MAX_WORLD_TAPE_UPLOAD_BYTES } from './world-tape-upload.mjs';

export const MAX_WORLD_TAPE_BYTES = MAX_WORLD_TAPE_UPLOAD_BYTES;
export const MAX_WORLD_TAPE_RAW_BYTES = 64 * 1024 * 1024;
export const MAX_WORLD_TAPE_ROWS = 100_000;
export const MAX_WORLD_TAPE_ROW_BYTES = 1024 * 1024;
const schema = JSON.parse(readFileSync(new URL('../spec/v0.1/log/world-tape.json', import.meta.url), 'utf8'));
const validate = new Ajv2020({ strict: true }).compile(schema);
const blocks = new Set(minecraftData('1.21.8').blocksArray.map(block => `minecraft:${block.name}`));
const fail = code => { const error = new Error(code); error.code = code; throw error; };

function lineFor(row) {
  let line;
  try { line = JSON.stringify(row); } catch { fail('invalid_world_tape_row'); }
  if (typeof line !== 'string') fail('invalid_world_tape_row');
  if (Buffer.byteLength(line) + 1 > MAX_WORLD_TAPE_ROW_BYTES) fail('world_tape_row_too_large');
  return line + '\n';
}

/** Strict closed rows: caller must supply adapter pseudonyms, never player names.
 * IDs are checked for shape, not independently attested as adapter-issued.
 * Wire input remains private and is never copied into the returned tape.
 */
export function validateWorldTape(rows, wireRows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_WORLD_TAPE_ROWS) fail('world_tape_row_limit');
  let bytes = 0, at = -1;
  for (const [index, row] of rows.entries()) {
    bytes += Buffer.byteLength(lineFor(row));
    if (bytes > MAX_WORLD_TAPE_RAW_BYTES) fail('world_tape_raw_too_large');
    if (!validate(row)) fail('invalid_world_tape_row');
    if (row.at < at) fail('world_tape_time_order');
    at = row.at;
    if (row.type === 'snapshot') {
      if (index !== 0) fail('world_tape_snapshot_order');
      if (row.palette.some(block => !blocks.has(block))) fail('invalid_world_tape_block');
      const volume = row.size.reduce((a, b) => a * b, 1);
      if (volume > 1_048_576 || row.runs.some(([index]) => index >= row.palette.length)
          || row.runs.reduce((n, [, count]) => n + count, 0) !== volume) fail('invalid_world_tape_snapshot');
    }
    if (row.type === 'block' && !blocks.has(row.block)) fail('invalid_world_tape_block');
    if (row.type === 'poses' && new Set(row.actors.map(actor => actor.id)).size !== row.actors.length) fail('world_tape_duplicate_actor');
  }
  if (rows[0].type !== 'snapshot') fail('world_tape_snapshot_required');
  // Bound the private join input before its existing wire-session validator.
  if (!Array.isArray(wireRows) || wireRows.length > MAX_WORLD_TAPE_ROWS) fail('invalid_world_tape_wire');
  let wireBytes = 0;
  for (const row of wireRows) {
    wireBytes += Buffer.byteLength(lineFor(row));
    if (wireBytes > MAX_WORLD_TAPE_RAW_BYTES) fail('world_tape_wire_too_large');
  }
  try { validateSession(wireRows); } catch { fail('invalid_world_tape_wire'); }
  const actions = new Map(), results = new Map();
  for (const wire of wireRows) {
    if (wire.kind !== 'wire') continue;
    const message = wire.payload.message;
    if (wire.direction === 'to_adapter' && message.method?.startsWith('mc.')) {
      const matches = actions.get(message.id) ?? [];
      matches.push(wire); actions.set(message.id, matches);
    } else if (wire.direction === 'to_runtime' && ('result' in message || 'error' in message)) {
      const matches = results.get(message.id) ?? [];
      matches.push(wire); results.set(message.id, matches);
    }
  }
  const seen = new Set();
  for (const row of rows) {
    if (row.type !== 'action') continue;
    if (seen.has(row.trace)) fail('world_tape_duplicate_action');
    seen.add(row.trace);
    const sent = actions.get(row.trace), received = results.get(row.trace);
    if (sent?.length !== 1 || received?.length !== 1) fail('world_tape_join_cardinality');
    const action = sent[0], result = received[0];
    if (row.session !== action.session || row.seq !== action.seq || row.result_seq !== result.seq
        || result.session !== action.session || result.server !== action.server
        || result.generation !== action.generation || result.body !== action.body
        || result.payload.cause_seq !== action.seq || result.seq <= action.seq) fail('world_tape_join_mismatch');
  }
  return rows;
}

/** Returns upload-boundary-compatible gzip bytes; never invokes that boundary.
 * Deterministic whole-row decimation drops alternating pose rows, eventually all
 * poses. Snapshot, block and action rows are never dropped or rewritten.
 */
export function encodeWorldTape(rows, wireRows, { maxBytes = MAX_WORLD_TAPE_BYTES } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_WORLD_TAPE_BYTES) fail('invalid_world_tape_limit');
  validateWorldTape(rows, wireRows);
  // Detach from caller-owned objects and reject non-JSON projections that differ
  // from the validated object (e.g. toJSON is an unknown field).
  let selected = rows.map(row => JSON.parse(lineFor(row)));
  validateWorldTape(selected, wireRows);
  const originalPoses = selected.filter(row => row.type === 'poses').length;
  for (;;) {
    const worldTapeBytes = gzipSync(selected.map(lineFor).join(''));
    if (worldTapeBytes.length <= maxBytes) return {
      worldTapeBytes, droppedPoseRows: originalPoses - selected.filter(row => row.type === 'poses').length,
    };
    let index = 0;
    const next = selected.filter(row => row.type !== 'poses' || ++index % 2 === 0);
    if (next.length === selected.length) fail('world_tape_too_large');
    selected = next;
  }
}

/** Decode canonical NDJSON only, including the final newline. Duplicate JSON
 * keys, trailing data, invalid UTF-8 and partial rows fail closed.
 */
export function decodeWorldTape(worldTapeBytes, wireRows) {
  if (!(worldTapeBytes instanceof Uint8Array) || !worldTapeBytes.byteLength) fail('invalid_world_tape_bytes');
  if (worldTapeBytes.byteLength > MAX_WORLD_TAPE_BYTES) fail('world_tape_too_large');
  let raw, text;
  try {
    raw = gunzipSync(worldTapeBytes, { maxOutputLength: MAX_WORLD_TAPE_RAW_BYTES });
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch { fail('invalid_world_tape_gzip'); }
  if (!text.endsWith('\n')) fail('invalid_world_tape_ndjson');
  const lines = text.slice(0, -1).split('\n');
  if (lines.length > MAX_WORLD_TAPE_ROWS) fail('world_tape_row_limit');
  const rows = lines.map(line => {
    if (Buffer.byteLength(line) + 1 > MAX_WORLD_TAPE_ROW_BYTES) fail('world_tape_row_too_large');
    let row;
    try { row = JSON.parse(line); } catch { fail('invalid_world_tape_ndjson'); }
    if (JSON.stringify(row) !== line) fail('noncanonical_world_tape_ndjson');
    return row;
  });
  return validateWorldTape(rows, wireRows);
}
