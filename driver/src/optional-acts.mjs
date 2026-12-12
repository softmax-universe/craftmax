// @ts-check
// Optional composites are capability-gated sugar over required block primitives.
import { validateParams, validateResult } from './schema.mjs';
import {executeCollect} from './collect.mjs';

const DONE = Object.freeze({ 'mc.clear_area': 'area_cleared', 'mc.fill_area': 'area_filled', 'mc.blueprint': 'blueprint_built' });
const air = id => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(id);
const resource = id => typeof id === 'string' && id.length <= 128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id);
const samePos = (a, b) => a && b && ['x', 'y', 'z'].every(k => a[k] === b[k]);
const invalid = message => Object.assign(new Error(message), { code: 'invalid_region' });

/** Pure inclusive-cell planner. Rejects invalid dimensions/volume before allocation.
 * Boxes normalize either corner. Shapes grow positively from their corner.
 * No navigation, replacement, inventory acquisition or authorization is implied.
 */
export function planOptional(op, args) {
  if (!Object.hasOwn(DONE, op)) throw new Error(`unsupported optional operation: ${op}`);
  const checked = validateParams(op, { body: 'h_plan', deadline_s: 60, args });
  if (!checked.ok) throw invalid(checked.errors.join('; '));
  const min = {}, max = {};
  if (op === 'mc.blueprint') {
    const { shape, size } = args;
    if ((shape === 'floor' && size.y !== 1) || (shape === 'wall' && size.z !== 1) ||
        (shape === 'pillar' && (size.x !== 1 || size.z !== 1))) throw invalid('invalid shape dimensions');
    for (const k of ['x', 'y', 'z']) { min[k] = args[k]; max[k] = args[k] + size[k] - 1; }
  } else {
    for (const k of ['x', 'y', 'z']) { min[k] = Math.min(args[k], args[k + '2']); max[k] = Math.max(args[k], args[k + '2']); }
  }
  if (max.x > 30000000 || max.z > 30000000 || max.y > 2047 ||
      (max.x - min.x + 1) * (max.y - min.y + 1) * (max.z - min.z + 1) > 96) throw invalid('region exceeds coordinate or 96-cell envelope bounds');
  if (op === 'mc.clear_area' && args.floor_y !== undefined) min.y = Math.max(min.y, args.floor_y + 1);
  const hollow = op === 'mc.blueprint' ? args.shape === 'hut' : args.hollow === true;
  const cells = [];
  for (let y = min.y; y <= max.y; y++) for (let x = min.x; x <= max.x; x++) for (let z = min.z; z <= max.z; z++) {
    if (!hollow || x === min.x || x === max.x || y === min.y || y === max.y || z === min.z || z === max.z) cells.push({ x, y, z });
  }
  const distance=p=>(p.x-args.x)**2+(p.z-args.z)**2;
  return cells.sort((a, b) => (op === 'mc.clear_area' ? b.y-a.y || distance(a)-distance(b) : a.y-b.y) || a.x-b.x || a.z-b.z);
}

export function validateCompositeReceipt(op, args, cells, r) {
  const e = r.evidence;
  const invalidReceipt = () => { throw new Error('invalid optional receipt: contradictory progress'); };
  if (r.status === 'rejected') {
    if ((e.changed?.length ?? 0) || (e.skipped?.length ?? 0) || (e.completed ?? 0)) invalidReceipt();
    return;
  }
  if (!Array.isArray(e.changed) || !Array.isArray(e.skipped) || e.completed !== e.changed.length) invalidReceipt();
  const planned = new Set(cells.map(p => JSON.stringify(p)));
  const seen = new Set();
  for (const c of e.changed) {
    const key = JSON.stringify({x:c.pos.x,y:c.pos.y,z:c.pos.z});
    if (!planned.has(key) || seen.has(key) || c.from === c.to || (op === 'mc.clear_area'
      ? air(c.from) || !air(c.to) || (args.blocks && !args.blocks.includes(c.from))
      : !air(c.from) || c.to !== args.block)) invalidReceipt();
    seen.add(key);
  }
  for (const s of e.skipped) {
    const key = JSON.stringify({x:s.pos.x,y:s.pos.y,z:s.pos.z});
    if (!planned.has(key) || seen.has(key) || (op === 'mc.clear_area' ? s.code === 'occupied' || (s.code === 'filtered' && !args.blocks) : s.code === 'already_air' || s.code === 'filtered')) invalidReceipt();
    seen.add(key);
  }
  // Native traversal is hover-dependent: a partial layer need not be a raster
  // prefix. Earlier layers must still be complete before any later-layer work.
  const layers=[...new Set(cells.map(p=>p.y))];
  let incomplete=false;
  for(const y of layers) {
    const layer=cells.filter(p=>p.y===y), count=layer.filter(p=>seen.has(JSON.stringify(p))).length;
    if(incomplete && count) invalidReceipt();
    if(count<layer.length) incomplete=true;
  }
  if (r.status === 'done' && seen.size !== cells.length) invalidReceipt();
}

/** Execute using a current body.appeared descriptor {body, capabilities:{ops}}.
 * Returns an action RESULT (not the Connector's JSON-RPC response wrapper).
 * Native advertisement dispatches once; a native refusal never triggers fallback.
 * forceFallback selects required primitives even when the composite is advertised.
 *
 * Fallback requires readBlock(pos, {body, remaining_ms}), a trusted host-owned
 * async observation returning a known resource ID. It MUST check claim and normal
 * visibility BEFORE reading the world; throw {code:'not_in_claim'} for excluded
 * cells. Unknown/omitted query cells are NOT air. This callback adds no authority:
 * the adapter still checks claim/reach/inventory/protection for each primitive.
 * Reads may race; expectedBlock fences dig, while place still refuses occupancy.
 *
 * A single monotonic budget includes reads and serial receipts. The last partial
 * second is not dispatched (wire deadlines have a one-second minimum): a one-second
 * fallback budget deliberately performs no reads/actions and returns timed_out.
 * Observation waits are bounded; late resolution never dispatches a primitive. No retries,
 * no same-ID reuse, no speculative success. Transport/protocol/read exceptions
 * reject with .evidence containing only confirmed progress (uncertain work is not
 * counted). The caller owns cancellation and observation callback lifetime.
 * Use an unpaced Connector: its FIFO admission cannot enforce a composite's
 * absolute deadline, so fallback refuses paced connectors before doing work.
 */
/**
 * @param {any} connector
 * @param {any} body
 * @param {string} op
 * @param {any} args
 * @param {{readBlock?: (pos: any, context: any) => any, deadline_s?: number, forceFallback?: boolean}} options
 */
export async function executeOptional(connector, body, op, args, { readBlock, deadline_s = 60, forceFallback = false } = {}) {
  if(op==='mc.collect')return executeCollect(connector,body,args,{deadline_s,forceFallback});
  // No required owner-transfer primitive exists in v0.1; never substitute chest delivery.
  if(op==='mc.give')return {status:'rejected',code:'unsupported',note:'Owner-transfer primitive not frozen.',evidence:{}};
  const cells = planOptional(op, args);
  if (!Number.isInteger(deadline_s) || deadline_s < 1 || deadline_s > 60) throw new Error('deadline_s must be an integer in 1..60');
  if (typeof body?.body !== 'string' || !Array.isArray(body?.capabilities?.ops)) throw new Error('body must be a current {body, capabilities:{ops}} descriptor');
  const capabilities = body.capabilities.ops;
  if (!forceFallback && capabilities.includes(op)) {
    const response = await connector.act(op, body.body, args, { deadline_s });
    if (response.error) throw Object.assign(new Error(response.error.message), { response });
    const check = validateResult(op, response.result);
    if (!check.ok) throw new Error(`invalid optional receipt: ${check.errors.join('; ')}`);
    validateCompositeReceipt(op, args, cells, response.result);
    return response.result;
  }
  if (connector.pace) throw new Error('fallback requires an unpaced Connector for absolute deadline admission');
  const primitive = op === 'mc.clear_area' ? 'mc.dig' : 'mc.place';
  if (!capabilities.includes(primitive)) throw new Error(`fallback requires advertised ${primitive}`);
  if (typeof readBlock !== 'function') throw new Error('fallback requires trusted readBlock; missing observations are not air');
  const evidence = { changed: [], skipped: [], completed: 0 };
  const end = performance.now() + deadline_s * 1000;
  const remaining = () => end - performance.now();
  const timeout = () => ({ status: 'timed_out', code: 'deadline', note: 'Composite deadline reached.', evidence });
  const skip = (pos, code) => evidence.skipped.push({ pos, code });
  try {
    for (const pos of cells) {
      if (remaining() < 1000) return timeout();
      let current;
      try {
        const expired = Symbol('observation deadline');
        let timer;
        try {
          current = await Promise.race([
            Promise.resolve().then(() => readBlock({ ...pos }, { body: body.body, remaining_ms: remaining() })),
            new Promise(resolve => { timer = setTimeout(() => resolve(expired), Math.max(0, remaining())); }),
          ]);
        } finally { clearTimeout(timer); }
        if (current === expired) return timeout();
      }
      catch (error) {
        if (error?.code === 'not_in_claim') {
          if (remaining() < 1000) return timeout();
          skip(pos, 'not_in_claim'); continue;
        }
        throw error;
      }
      if (remaining() < 1000) return timeout();
      if (!resource(current)) throw new Error('readBlock must return a known resource ID, never omitted/unknown air');
      if (primitive === 'mc.dig' && air(current)) { skip(pos, 'already_air'); continue; }
      if (primitive === 'mc.dig' && args.blocks && !args.blocks.includes(current)) { skip(pos, 'filtered'); continue; }
      if (primitive === 'mc.place' && !air(current)) { skip(pos, 'occupied'); continue; }
      const actionArgs = primitive === 'mc.dig' ? { ...pos, expectedBlock: current } : { ...pos, block: args.block };
      const response = await connector.act(primitive, body.body, actionArgs, { deadline_s: Math.floor(remaining() / 1000) });
      if (response.error) throw Object.assign(new Error(response.error.message), { response });
      const r = response.result;
      const check = validateResult(primitive, r);
      if (!check.ok) throw new Error(`invalid primitive receipt: ${check.errors.join('; ')}`);
      const changes = r.evidence.changed ?? [];
      if (changes.length > 1 || changes.some(c => !samePos(c.pos, pos) ||
          c.from === c.to || c.from !== current || (primitive === 'mc.dig' ? !air(c.to) : c.to !== args.block))) throw new Error('primitive receipt does not prove the planned mutation');
      if ((r.status !== 'done' && changes.length !== 0) || (r.status === 'done' && changes.length !== 1))
        throw new Error('primitive receipt contradicts terminal status or lacks a committed mutation');
      evidence.changed.push(...structuredClone(changes));
      evidence.completed = evidence.changed.length;
      if (Object.hasOwn(r.evidence, 'held')) evidence.held = structuredClone(r.evidence.held);
      // Receipt latency is part of the one absolute budget, including the last
      // cell and claim refusals. Retain validated committed progress on expiry.
      if (remaining() <= 0) return timeout();
      if (r.status === 'rejected' && r.code === 'not_in_claim' && changes.length === 0) { skip(pos, 'not_in_claim'); continue; }
      if (r.status !== 'done') return {
        ...r,
        ...(r.status === 'rejected' ? {status: 'failed', code: 'interrupted', note: `Primitive ${r.code}: ${r.note}`} : {}),
        evidence: { ...r.evidence, ...evidence },
      };
    }
    return { status: 'done', code: DONE[op], note: '', evidence };
  } catch (error) {
    const thrown = /** @type {Error & {evidence?: any}} */ (error instanceof Error ? error : new Error(String(error)));
    thrown.evidence = structuredClone(evidence);
    throw thrown;
  }
}
