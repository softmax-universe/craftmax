// Bounded OFFLINE inventory binding, not a Minecraft simulator or world writer.
// Private values never enter the public report. No CLI, transport or capture writer.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { canonical, readSealedRows } from './mind.mjs';

const loaded = new WeakSet();
const BINDING = 'offline-inventory-transfer-v1';
const source = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
const hash = v => createHash('sha256').update(canonical(v)).digest('hex');
const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const fail = () => { throw Error('invalid or unsupported fork probe'); };
function require(ok) { if (!ok) fail(); }
function keys(v, names) {
  require(v && typeof v === 'object' && !Array.isArray(v) && equal(Object.keys(v).sort(), names.split(' ').sort()));
}
function slots(rows) {
  require(Array.isArray(rows) && rows.length <= 27);
  const seen = new Set();
  for (const r of rows) {
    keys(r, 'slot item count components');
    require(Number.isInteger(r.slot) && r.slot >= 0 && r.slot < 27 && !seen.has(r.slot)); seen.add(r.slot);
    require(typeof r.item === 'string' && /^[a-z0-9_]+:[a-z0-9_]+$/.test(r.item));
    require(Number.isInteger(r.count) && r.count > 0 && r.count <= 64);
    require(r.components && typeof r.components === 'object' && !Array.isArray(r.components));
  }
  require(rows.every((r, i) => i === 0 || r.slot > rows[i - 1].slot));
}
function state(s) {
  canonical(s);
  keys(s, 'tick inventories'); keys(s.inventories, 'source destination hand');
  require(Number.isSafeInteger(s.tick) && s.tick >= 0 && s.tick <= 1024);
  Object.values(s.inventories).forEach(slots);
}
function act(a) {
  keys(a, 'kind from to slot target count');
  require(a.kind === 'inventory.transfer' && ['source', 'destination', 'hand'].includes(a.from)
    && ['source', 'destination', 'hand'].includes(a.to) && a.from !== a.to);
  require([a.slot, a.target].every(n => Number.isInteger(n) && n >= 0 && n < 27));
  require(Number.isInteger(a.count) && a.count > 0 && a.count <= 64);
}
// Complete semantics of this binding: one atomic slot transfer, no pending work,
// clocks, entities, reducers, partial stacks, external effects or implicit resets.
function advance(s, a) {
  act(a);
  const next = structuredClone(s), from = next.inventories[a.from], to = next.inventories[a.to];
  const stack = from.find(r => r.slot === a.slot), target = to.find(r => r.slot === a.target);
  require(stack && stack.count >= a.count);
  require(!target || target.item === stack.item && equal(target.components, stack.components) && target.count + a.count <= 64);
  if (target) target.count += a.count;
  else to.push({ ...structuredClone(stack), slot: a.target, count: a.count });
  stack.count -= a.count;
  if (!stack.count) from.splice(from.indexOf(stack), 1);
  to.sort((a, b) => a.slot - b.slot);
  next.tick++;
  state(next);
  return next;
}
function header(h) {
  canonical(h); keys(h, 'format version binding source_sha256 data_class initial_state');
  require(h.format === 'craftmax-offline-fork' && h.version === 1 && h.binding === BINDING);
  require(h.source_sha256 === source && ['minor', 'adult'].includes(h.data_class));
  state(h.initial_state); require(h.initial_state.tick === 0);
}
// For fixture authors only. This does not capture, seal, repair or publish a tape.
export function forkBinding() { return Object.freeze({ binding: BINDING, source_sha256: source }); }

export function readForkTape(path, { sourceSha256, dataClass } = {}) {
  try {
    require(sourceSha256 === source && ['minor', 'adult'].includes(dataClass));
    const rows = readSealedRows(path, { validateHeader: header });
    const h = rows[0]; require(h.data_class === dataClass && h.source_sha256 === sourceSha256);
    const steps = rows.slice(1, -1);
    require(steps.length >= 1 && steps.length <= 1025);
    const final = steps.pop(); keys(final, 'type seq state');
    require(final.type === 'final' && final.seq === steps.length + 1); state(final.state);
    for (const [i, r] of steps.entries()) {
      canonical(r); keys(r, 'type seq action receipt state_sha256');
      require(r.type === 'step' && r.seq === i + 1); act(r.action);
      keys(r.receipt, 'tick status');
      // Receipts are ordered and terminal, never inferred, joined positionally
      // without their tick, synthesized, or used to repair a missing checkpoint.
      require(r.receipt.tick === r.seq && r.receipt.status === 'done');
      require(typeof r.state_sha256 === 'string' && /^[a-f0-9]{64}$/.test(r.state_sha256));
    }
    const tape = freeze({ header: h, steps, final: final.state }); loaded.add(tape); return tape;
  } catch { fail(); }
}

// Raw mismatches are private return data only, bounded independently of the tape.
// Callers must NOT log/attach this object. The report is safe to publish alone.
function diff(expected, actual) {
  const fields = ['tick', 'source', 'destination', 'hand'];
  const rows = [];
  for (const field of fields) {
    const a = field === 'tick' ? expected.tick : expected.inventories[field];
    const b = field === 'tick' ? actual.tick : actual.inventories[field];
    if (!equal(a, b)) rows.push({ field, expected: canonical(a).slice(0, 384), actual: canonical(b).slice(0, 384) });
  }
  return { fields: rows, truncated: fields.some(field => {
    const a = field === 'tick' ? expected.tick : expected.inventories[field];
    const b = field === 'tick' ? actual.tick : actual.inventories[field];
    return !equal(a, b) && (canonical(a).length > 384 || canonical(b).length > 384);
  }) };
}
function resultPresent(s, goal) {
  return s.inventories[goal.inventory].some(r => r.slot === goal.slot && r.item === goal.item
    && equal(r.components, goal.components) && r.count >= goal.count);
}
function goalSpec(g) {
  keys(g, 'inventory slot item count components');
  require(['source', 'destination', 'hand'].includes(g.inventory));
  slots([{ slot: g.slot, item: g.item, count: g.count, components: g.components }]);
}

export function probeFork(tape, { tick, acts, goal, signal } = {}) {
  try {
    require(loaded.has(tape));
    require(Number.isSafeInteger(tick) && tick >= 0 && tick <= tape.steps.length);
    canonical(acts); require(Array.isArray(acts) && acts.length > 0 && acts.length <= 128); acts.forEach(act);
    canonical(goal); goalSpec(goal);
    const cancelled = () => { if (signal?.aborted) throw Error('cancelled'); };
    cancelled();
    // Verify the ENTIRE original tape, including its independent final result,
    // before trusting any prefix. A valid byte checksum alone is not replay proof.
    let current = structuredClone(tape.header.initial_state), checkpoint = tick === 0 ? structuredClone(current) : null;
    for (const row of tape.steps) {
      cancelled(); current = advance(current, row.action);
      require(hash(current) === row.state_sha256);
      if (row.seq === tick) checkpoint = structuredClone(current);
    }
    if (!equal(current, tape.final)) return {
      report: { status: 'diverged', step: tape.steps.length, field: 'final_state' },
      privateDiff: diff(tape.final, current),
    };
    require(checkpoint);
    const control = structuredClone(checkpoint), before = structuredClone(control);
    let branch = structuredClone(checkpoint);
    if (resultPresent(control, goal)) return { report: { status: 'failed', reason: 'control-has-result' } };
    for (const a of acts) { cancelled(); branch = advance(branch, a); }
    cancelled();
    require(equal(control, before));
    if (resultPresent(control, goal)) return { report: { status: 'failed', reason: 'control-has-result' } };
    if (!resultPresent(branch, goal)) return { report: { status: 'failed', reason: 'branch-missing-result' } };
    return { report: { status: 'passed', tick, branchSteps: acts.length, scope: 'offline-only' },
      // Isolated copies, deliberately private; never a world snapshot/delivery claim.
      privateState: { control, branch } };
  } catch { return { report: { status: signal?.aborted ? 'cancelled' : 'invalid' } }; }
}
