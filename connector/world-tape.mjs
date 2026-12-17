// Observation-only, private local gzip NDJSON. No network, action replay or world inference.
import { openSync, writeSync, fsyncSync, closeSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import { redactCredentials } from './wire-log.mjs';

export const WORLD_TAPE_MAX_BYTES = 25 * 1024 * 1024;
const ajv = new Ajv({ strict: true });
ajv.addSchema(JSON.parse(readFileSync(new URL('../spec/v0.1/defs.json', import.meta.url))));
const validate = ajv.compile(JSON.parse(readFileSync(new URL('../spec/v0.1/log/world-tape.json', import.meta.url))));
export const validateWorldTapeRow = row => !!validate(row);
export class WorldTapeError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const point = p => p && ({ x: p.x, y: p.y, z: p.z });
const cell = c => ({ pos: point(c.pos), block: c.block });

export class WorldTape {
  #fd; #bytes = 0; #failed = false; #connector; #maxBytes;
  constructor(path, { maxBytes = WORLD_TAPE_MAX_BYTES } = {}) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > WORLD_TAPE_MAX_BYTES) throw new WorldTapeError('world_tape_invalid_limit');
    this.#maxBytes = maxBytes;
    this.#fd = openSync(path, 'wx', 0o600);
  }
  bindConnector(connector) {
    if (this.#connector && this.#connector !== connector) throw new WorldTapeError('world_tape_already_bound');
    this.#connector = connector;
  }
  // Called only after the paired wire row is durable. Never copy arbitrary evidence,
  // request arguments, player display names, chat, result notes or model content.
  record(wireLog, context, raw, credentials) {
    wireLog.check(context);
    const m = redactCredentials(raw, credentials);
    const base = { version: 1, session: context.session, server: context.server,
      generation: context.generation, body: context.body, seq: context.seq,
      at: Date.now(), trace: null };
    const rows = [];
    const add = (kind, data, trace = null) => rows.push({ ...base, kind, trace, data });
    if (context.direction === 'to_adapter' && m.method !== 'hello' && context.body) {
      add('action', { phase: 'attempt', op: m.method }, context.wire_id);
    } else if (context.direction === 'to_runtime' && context.body && m.id && (m.result || m.error)) {
      add('action', { phase: 'receipt', outcome: m.error ? 'protocol_error' : m.result.status }, context.wire_id);
      // Returned changes are observations, even on partial/cancelled results.
      for (const c of m.result?.evidence?.changed ?? []) add('block', cell({ pos: c.pos, block: c.to }), context.wire_id);
      const blocks = m.result?.evidence?.blocks;
      if (blocks?.length) add('snapshot', { partial: true, blocks: blocks.map(cell) }, context.wire_id);
    } else if (context.direction === 'to_runtime' && m.method === 'mc.state') {
      const d = m.params.data;
      const poses = [{ actor: context.body, pos: point(d.pos) }];
      if (d.owner?.online && d.owner.player && d.owner.pos) poses.push({ actor: d.owner.player, pos: point(d.owner.pos) });
      for (const e of d.entities ?? []) if (e.player) poses.push({ actor: e.player, pos: point(e.pos) });
      add('poses', { poses });
      const blocks = [...(d.near ?? []), ...(d.scan ?? [])].map(cell);
      if (blocks.length) add('snapshot', { partial: true, blocks });
    }
    this.#write(rows);
  }
  #write(rows) {
    if (this.#failed || this.#fd === undefined) throw new WorldTapeError('world_tape_unavailable');
    if (!rows.length) return;
    if (!rows.every(validateWorldTapeRow)) throw new WorldTapeError('world_tape_invalid_row');
    // Concatenated gzip members decompress to a single NDJSON stream. Each batch
    // is bounded by an already bounded wire observation, not a whole-run buffer.
    const bytes = gzipSync(rows.map(r => JSON.stringify(r) + '\n').join(''));
    if (this.#bytes + bytes.length > this.#maxBytes) {
      this.#failed = true;
      throw new WorldTapeError('world_tape_size_limit');
    }
    try {
      for (let offset = 0; offset < bytes.length;) {
        const n = writeSync(this.#fd, bytes, offset, bytes.length - offset);
        if (!n) throw Error('short write');
        offset += n;
      }
      fsyncSync(this.#fd);
      this.#bytes += bytes.length;
    } catch { this.#failed = true; throw new WorldTapeError('world_tape_write_failed'); }
  }
  close() { if (this.#fd !== undefined) { closeSync(this.#fd); this.#fd = undefined; } }
}
