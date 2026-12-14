// Bounded Minecraft Creative pre-image ledger (subset of docs/ideas/flightdeck-creative-part-undo.md, #311).
//
// Pure, offline, in-memory bookkeeping. It performs no network, RCON, adapter or
// filesystem effects, imports nothing, and grants no action authority: a preview
// is inert data describing what a *future*, separately admitted restore could
// consider. Restoring still needs the normal Connector + adapter claim, reach and
// stop_epoch checks; nothing here substitutes for them.
//
// Cells are keyed (owner, world, body, stop epoch, job, part, x, y, z).
// Invariants:
//  - Creative only: every call must pass `creative === true` (capabilities.creative).
//  - A prior block is an *observation* recorded BEFORE mutation. Unobserved priors are
//    the string 'unknown' and are never upgraded to air (not even from a receipt's
//    `from`, which is only used as a cross-check against an observed prior).
//  - A cell becomes attested only by an `source:'adapter'` `status:'done'` receipt whose
//    `evidence.changed` is an enumerated array. A prior recorded after a cell was attested
//    is not a pre-image and is rejected. Partial/non-done receipts bind nothing, which
//    only ever shrinks what a later restore may consider.
//  - Rejections are atomic: a rejected call changes nothing. Capacity is global.
//  - Per-cell policy: first observation wins; an identical repeat is a no-op, a different
//    one is a conflict. Receipts for one cell must chain (`from` equals the previous `to`).
//    The same receipt id replayed with identical content is a no-op; with different
//    content it is a conflict.
//  - Cross-scope overlap is allowed but a cell later overwritten by another scope's
//    attested receipt (same owner/world/coordinate) is `contested` and not restorable.
//  - Stop epochs are opaque. The caller declares the current epoch per (owner, world,
//    body) with observeEpoch(); anything under another epoch is stale and rejected.

export const MAX_CELLS = 4096;
export const MAX_RECEIPTS = 4096;
export const MAX_BODIES = 1024;
const MAX_RETIRED_EPOCHS = 64;
const MAX_TEXT = 128;
export const UNKNOWN = 'unknown';

const RESOURCE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const text = v => typeof v === 'string' && v.length > 0 && v.length <= MAX_TEXT;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const posOk = p => p !== null && typeof p === 'object' && int(p.x, -30000000, 30000000) &&
  int(p.y, -2048, 2047) && int(p.z, -30000000, 30000000);
const resource = v => typeof v === 'string' && v.length <= MAX_TEXT && RESOURCE.test(v);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const FIELDS = ['owner', 'world', 'body', 'stopEpoch', 'job', 'part'];
const scopeOk = s => s !== null && typeof s === 'object' && FIELDS.every(k => text(s[k]));
const scopeKey = s => JSON.stringify(FIELDS.map(k => s[k]));
const triple = s => JSON.stringify([s.owner, s.world, s.body]);
const coordKey = (s, p) => JSON.stringify([s.owner, s.world, p.x, p.y, p.z]);
const cellKey = (sk, p) => `${sk}|${p.x},${p.y},${p.z}`;
// Top-down structural order: highest y first, then x, then z.
const topDown = (a, b) => b.pos.y - a.pos.y || a.pos.x - b.pos.x || a.pos.z - b.pos.z;

export class CreativePreimageLedger {
  #max;
  #cells = new Map();   // cellKey -> cell
  #coords = new Map();  // owner/world/coordinate -> Set<cell>
  #scopes = new Map();  // scopeKey -> {scope, cells:Set, receipts:Map<id,digest>}
  #epochs = new Map();  // triple -> {current, retired:Set}
  #receipts = 0;
  #owners = new Map();  // owner/world/body/epoch/receipt id -> scopeKey (one receipt binds one scope)
  #bound = 0;           // monotonic attested-write counter (ordering across scopes)

  constructor({ maxCells = MAX_CELLS } = {}) {
    if (!int(maxCells, 1, MAX_CELLS)) throw new RangeError(`maxCells must be an integer in 1..${MAX_CELLS}`);
    this.#max = maxCells;
  }

  get size() { return this.#cells.size; }
  get capacity() { return this.#max; }

  // Declare the current stop epoch for a body. Changing it retires the old epoch:
  // existing scopes stay readable (stale) but accept no further records or receipts.
  observeEpoch({ owner, world, body, stopEpoch } = {}) {
    const t = { owner, world, body };
    if (!text(owner) || !text(world) || !text(body) || !text(stopEpoch)) return fail('bad_scope');
    const k = triple(t), cur = this.#epochs.get(k);
    if (cur?.closed) return fail('epoch_history_full');
    if (cur?.current === stopEpoch) return { ok: true, changed: false };
    if (cur?.retired.has(stopEpoch)) return fail('stale_epoch');
    if (!cur && this.#epochs.size >= MAX_BODIES) return fail('too_many_bodies');
    const retired = cur?.retired ?? new Set();
    // Never forget a revocation. At the bound, close this body's ledger rather
    // than leave the previous epoch advertised as current after a Stop.
    if (cur && retired.size >= MAX_RETIRED_EPOCHS) {
      this.#epochs.set(k, { current: null, retired, closed: true });
      return { ok: true, changed: true, closed: true };
    }
    if (cur) retired.add(cur.current);
    this.#epochs.set(k, { current: stopEpoch, retired });
    return { ok: true, changed: !!cur };
  }

  // Record observed prior blocks BEFORE mutation. entries: [{pos, prior_block}] where
  // prior_block is a resource id observed by the adapter (e.g. mc.query) or 'unknown'
  // (or omitted/null) when unobserved.
  recordPriors(scope, entries, { creative } = {}) {
    const gate = this.#gate(scope, creative);
    if (gate) return gate;
    if (!Array.isArray(entries) || entries.length === 0 || entries.length > this.#max) return fail('bad_entries');
    const sk = scopeKey(scope), plan = new Map();
    for (const e of entries) {
      if (e === null || typeof e !== 'object' || !posOk(e.pos)) return fail('bad_entries');
      const prior = e.prior_block ?? UNKNOWN;
      if (prior !== UNKNOWN && !resource(prior)) return fail('bad_entries');
      const ck = cellKey(sk, e.pos), seen = plan.get(ck);
      if (seen && seen.prior !== prior) return fail('conflict', { reason: 'duplicate_in_batch' });
      const cell = this.#cells.get(ck);
      if (cell) {
        if (cell.bound) return fail('late_prior', { pos: { ...e.pos } });
        if (cell.prior !== prior) return fail('conflict', { reason: 'prior_changed', pos: { ...e.pos } });
      }
      plan.set(ck, { pos: { x: e.pos.x, y: e.pos.y, z: e.pos.z }, prior, exists: !!cell });
    }
    const fresh = [...plan.values()].filter(c => !c.exists);
    if (this.#cells.size + fresh.length > this.#max) return fail('overflow', { capacity: this.#max, size: this.#cells.size });
    for (const c of fresh) this.#add(scope, sk, c.pos, c.prior);
    return { ok: true, added: fresh.length, duplicates: plan.size - fresh.length };
  }

  // Bind an adapter-confirmed receipt: {id, source:'adapter', result:{status:'done',
  // evidence:{changed:[{pos,from,to}]}}}. Cells with no recorded prior are registered as
  // 'unknown'. Atomic; returns {ok:false, code} without side effects on any rejection.
  bindReceipt(scope, receipt, { creative } = {}) {
    const gate = this.#gate(scope, creative);
    if (gate) return gate;
    if (receipt === null || typeof receipt !== 'object') return fail('bad_receipt');
    const id = receipt.id;
    if (!(text(id) || int(id, 0, Number.MAX_SAFE_INTEGER))) return fail('bad_receipt');
    if (receipt.source !== 'adapter') return fail('not_adapter_receipt');
    // Optional self-identification on the receipt must agree with the scope it is bound into.
    if (receipt.body !== undefined && receipt.body !== scope.body) return fail('foreign_receipt');
    if (receipt.stop_epoch !== undefined && receipt.stop_epoch !== scope.stopEpoch) return fail('stale_epoch');
    if (receipt.result?.status !== 'done') return fail('not_done');
    const changed = receipt.result?.evidence?.changed;
    if (!Array.isArray(changed)) return fail('changed_not_enumerated');
    if (changed.length > this.#max) return fail('overflow', { capacity: this.#max });
    const sk = scopeKey(scope), digest = JSON.stringify(changed), known = this.#scopes.get(sk)?.receipts;
    const ok = JSON.stringify([scope.owner, scope.world, scope.body, scope.stopEpoch, id]), holder = this.#owners.get(ok);
    if (holder !== undefined && holder !== sk) return fail('foreign_receipt');
    if (known?.has(id)) return known.get(id) === digest ? { ok: true, bound: 0, duplicate: true } : fail('conflict', { reason: 'receipt_id_reused' });
    const seen = new Set(), plan = [];
    for (const c of changed) {
      if (c === null || typeof c !== 'object' || !posOk(c.pos) || !resource(c.from) || !resource(c.to)) return fail('bad_receipt');
      const ck = cellKey(sk, c.pos);
      if (seen.has(ck)) return fail('conflict', { reason: 'duplicate_cell_in_receipt' });
      seen.add(ck);
      const cell = this.#cells.get(ck);
      if (cell?.bound ? c.from !== cell.lastTo : cell && cell.prior !== UNKNOWN && c.from !== cell.prior) {
        return fail('conflict', { reason: cell.bound ? 'chain_broken' : 'prior_mismatch', pos: { ...c.pos } });
      }
      plan.push({ c, cell });
    }
    const fresh = plan.filter(p => !p.cell).length;
    if (this.#cells.size + fresh > this.#max) return fail('overflow', { capacity: this.#max, size: this.#cells.size });
    if (changed.length > 0 && this.#receipts >= MAX_RECEIPTS) return fail('receipt_overflow');
    for (const { c, cell } of plan) {
      const target = cell ?? this.#add(scope, sk, c.pos, UNKNOWN);
      // Invalidation belongs to the surviving cell, not to the overwriter's
      // lifetime. Discard is bookkeeping, never evidence of a world restore.
      for (const other of this.#coords.get(coordKey(scope, c.pos)) ?? []) {
        if (other.sk !== sk && other.bound) other.invalidated = true;
      }
      target.bound = true;
      target.lastTo = c.to;
      target.order = ++this.#bound;
    }
    if (changed.length > 0) {
      this.#scopes.get(sk).receipts.set(id, digest);
      this.#owners.set(ok, sk);
      this.#receipts++;
    }
    return { ok: true, bound: plan.length, registered_unknown: fresh };
  }

  // Inert snapshot. Never an actuator, handle or capability; `actions` is always empty.
  preview(scope, { creative } = {}) {
    if (creative !== true) return fail('not_creative');
    if (!scopeOk(scope)) return fail('bad_scope');
    const sk = scopeKey(scope), entry = this.#scopes.get(sk);
    if (!entry) return fail('unknown_scope');
    const stale = this.#epochs.get(triple(scope))?.current !== scope.stopEpoch;
    const restorable = [];
    let changed = 0, unknown = 0, contested = 0, unattested = 0;
    for (const cell of entry.cells) {
      if (!cell.bound) { unattested++; continue; }
      changed++;
      if (cell.prior === UNKNOWN) unknown++;
      else if (this.#contested(cell)) contested++;
      else restorable.push({ pos: { ...cell.pos }, restore_to: cell.prior });
    }
    restorable.sort(topDown);
    // A superseded stop epoch withholds every cell: old data is reported, never offered.
    const withheld = stale ? restorable.length : 0;
    if (stale) restorable.length = 0;
    const out = {
      authority: 'none',
      actions: [],
      scope: Object.fromEntries(FIELDS.map(k => [k, scope[k]])),
      stale,
      total_changed: changed,
      restorable: restorable.length,
      withheld_stale: withheld,
      unknown,
      contested,
      unattested,
      summary: `${restorable.length}/${changed}`,
      cells: restorable,
    };
    return deepFreeze(out);
  }

  // Free a scope's cells (e.g. after its restore finished or was abandoned).
  discard(scope) {
    if (!scopeOk(scope)) return fail('bad_scope');
    const sk = scopeKey(scope), entry = this.#scopes.get(sk);
    if (!entry) return { ok: true, removed: 0 };
    for (const cell of entry.cells) {
      this.#cells.delete(cellKey(sk, cell.pos));
      const ck = coordKey(scope, cell.pos), set = this.#coords.get(ck);
      set?.delete(cell);
      if (set?.size === 0) this.#coords.delete(ck);
    }
    this.#receipts -= entry.receipts.size;
    for (const [k, v] of this.#owners) if (v === sk) this.#owners.delete(k);
    this.#scopes.delete(sk);
    return { ok: true, removed: entry.cells.size };
  }

  #gate(scope, creative) {
    if (creative !== true) return fail('not_creative');
    if (!scopeOk(scope)) return fail('bad_scope');
    const e = this.#epochs.get(triple(scope));
    if (!e) return fail('epoch_unobserved');
    if (e.current !== scope.stopEpoch) return fail('stale_epoch');
    return null;
  }

  #add(scope, sk, pos, prior) {
    let entry = this.#scopes.get(sk);
    if (!entry) this.#scopes.set(sk, entry = { cells: new Set(), receipts: new Map() });
    const cell = { sk, pos: { x: pos.x, y: pos.y, z: pos.z }, prior, bound: false, lastTo: null, order: 0 };
    this.#cells.set(cellKey(sk, pos), cell);
    entry.cells.add(cell);
    const ck = coordKey(scope, pos);
    let set = this.#coords.get(ck);
    if (!set) this.#coords.set(ck, set = new Set());
    set.add(cell);
    return cell;
  }

  #contested(cell) {
    if (cell.invalidated) return true;
    for (const other of this.#coords.get(this.#coordOf(cell)) ?? []) {
      if (other.sk !== cell.sk && other.bound && other.order > cell.order) return true;
    }
    return false;
  }

  #coordOf(cell) {
    const [owner, world] = JSON.parse(cell.sk);
    return JSON.stringify([owner, world, cell.pos.x, cell.pos.y, cell.pos.z]);
  }
}

function deepFreeze(v) {
  if (v !== null && typeof v === 'object') {
    for (const k of Object.keys(v)) deepFreeze(v[k]);
    Object.freeze(v);
  }
  return v;
}
