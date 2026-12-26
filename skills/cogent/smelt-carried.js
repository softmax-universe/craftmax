// Standalone, opt-in offline leaf. Not registered or wired to the runner.
import { T, resource } from './_toolbox.js';
import { validateContract } from './schema.mjs';
import { validateOptionalReceipt } from './survival-contract.mjs';

const PROFILE = 'paper-detached-coal-v1';
const resourceId = x => typeof x === 'string' && resource(x);
const fuels = ['minecraft:coal', 'minecraft:charcoal'];
const integer = (n, lo, hi) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const text = x => typeof x === 'string' && x.length > 0 && x.length <= 128;
const pos = p => p && ['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]));
const inside = (c, p) => pos(p) && (c === null || c && pos(c.min) && pos(c.max) && ['x', 'y', 'z'].every(k => c.min[k] <= c.max[k] && p[k] >= c.min[k] && p[k] <= c.max[k]));
const fresh = (at, o) => Number.isSafeInteger(o.now) && Number.isSafeInteger(at) && o.now >= at && o.now - at <= 5000;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function context(o) {
  if (o.connected !== true || o.truncated !== false || o.bodyTask !== null) return 'unavailable observation';
  if (![o.app, o.body, o.world, o.custody, o.expectedOwner].every(text)) return 'unknown scope';
  if (!o.owner || o.owner.player !== o.expectedOwner || o.owner.online !== true || !text(o.owner.stop_epoch) || !text(o.owner.presence_epoch)) return 'owner/presence/Stop unavailable';
  if (!fresh(o.observedAt, o) || !fresh(o.smelt?.at, o)) return 'stale observation';
  if (!inside(o.claim, o.own?.pos)) return 'claim unavailable';
  if (o.smelt?.profile !== PROFILE || o.smelt.authoritative !== true || (!Array.isArray(o.operations) || !o.operations.includes('mc.smelt'))) return 'unsupported smelt profile/operation';
  return null;
}
function inventory(stacks) {
  if (!Array.isArray(stacks) || stacks.length > 256) throw Error('inventory unavailable');
  const slots = new Set(), totals = {}, plain = {};
  for (const s of stacks) {
    if (!integer(s.slot, 0, 255) || slots.has(s.slot) || !resourceId(s.item) || !integer(s.count, 1, 64) || typeof s.components !== 'string' || s.components.length > 8192) throw Error('invalid component inventory');
    slots.add(s.slot);
    // Host emits an opaque canonical component identity; empty string means plain.
    const key = JSON.stringify([s.item, s.components]);
    totals[key] = (totals[key] || 0) + s.count;
    if (s.components === '') plain[s.item] = (plain[s.item] || 0) + s.count;
  }
  return { totals, plain };
}
const scope = o => [o.app, o.body, o.world, o.custody, o.expectedOwner, o.owner.stop_epoch, o.owner.presence_epoch, o.claim, o.task?.id];
function plan(o) {
  const p = T.P(o), r = o.smelt.recipe;
  if (p.enabled !== true || !resourceId(p.item) || !resourceId(p.recipe) || !integer(p.count, 1, 64) || !integer(p.timeout, 1, 60)) throw Error('explicit bounded recipe/count/timeout opt-in required');
  // This is a host-resolved recipe, never a model-authored recipe graph. The host
  // must attest uniqueness because canonical mc.smelt accepts input, not recipe ID.
  if (!r || r.unique !== true || r.id !== p.recipe || r.input !== p.item || !resourceId(r.output) || !r.id.startsWith('minecraft:') || !integer(r.yield, 1, 64) || !integer(r.cookTicks, 1, 1200) || !['minecraft:furnace', 'minecraft:blast_furnace', 'minecraft:smoker'].includes(r.station)) throw Error('unsupported/ambiguous recipe');
  if (fuels.includes(r.input) || fuels.includes(r.output) || r.input === r.output || r.yield * p.count > 64 || r.cookTicks * p.count * 50 + 1000 > p.timeout * 1000) throw Error('unsupported recipe or time/count budget');
  if (o.smelt.stationsComplete !== true || !Array.isArray(o.smelt.stations) || o.smelt.stations.length !== 1) throw Error('ambiguous/unknown station');
  const s = o.smelt.stations[0];
  if (!text(s.id) || s.world !== o.world || s.kind !== r.station || !inside(o.claim, s.pos) || s.loaded !== true || s.visible !== true || s.authorized !== true || s.locked !== false || s.empty !== true || s.viewers !== 0 || s.burnTicks !== 0 || s.cookTicks !== 0 || !Number.isFinite(s.bodyDistance) || s.bodyDistance < 0 || s.bodyDistance > 4 || !Number.isFinite(s.eyeDistance) || s.eyeDistance < 0 || s.eyeDistance > 4) throw Error('station not accessible, empty and non-burning');
  const inv = inventory(o.smelt.inventory), reserve = p.reserve ?? {};
  if (!reserve || Array.isArray(reserve) || typeof reserve !== 'object' || Object.entries(reserve).some(([k, v]) => !resourceId(k) || !integer(v, 0, 16384))) throw Error('invalid reserve');
  const needed = Math.ceil(p.count / 8);
  if ((inv.plain[p.item] || 0) - p.count < (reserve[p.item] || 0)) throw Error('insufficient plain raw input/reserve');
  // Canonical Paper consumes plain coal/charcoal in storage-slot order. Budget
  // only that existing carried fuel; burning station capacity is never credited.
  let left = needed;
  const delta = { [p.item]: -p.count, [r.output]: r.yield * p.count };
  for (const stack of [...o.smelt.inventory].sort((a, b) => a.slot - b.slot)) {
    if (stack.components !== '' || !fuels.includes(stack.item)) continue;
    const n = Math.min(left, stack.count); left -= n;
    delta[stack.item] = (delta[stack.item] || 0) - n;
  }
  if (left) throw Error('insufficient carried plain fuel');
  for (const [item, n] of Object.entries(reserve)) if ((inv.plain[item] || 0) + (delta[item] || 0) < n) throw Error('reserve would be consumed');
  const expected = { ...inv.totals };
  for (const [item, n] of Object.entries(delta)) {
    const key = JSON.stringify([item, '']); expected[key] = (expected[key] || 0) + n;
    if (!expected[key]) delete expected[key];
  }
  return { spec: { kind: 'smelt', item: p.item, count: p.count, timeout: p.timeout }, output: r.output, produced: r.yield * p.count, expected, params: structuredClone(p), recipe: structuredClone(r), station: structuredClone(s) };
}
function equalTotals(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k]);
}
export function policy(o, m) {
  if (m.terminal) return structuredClone(m.terminal);
  const fail = why => (m.terminal = { failed: `smelt_carried: ${why}`, ...(m.job ? { unknown: true } : {}) });
  try {
    const error = context(o); if (error) return fail(error);
    if (!m.job) {
      const job = plan(o);
      if (!text(o.task?.id) || !integer(o.sequence, 1, Number.MAX_SAFE_INTEGER)) return fail('task/sequence unavailable');
      m.scope = structuredClone(scope(o)); m.job = job;
      m.started = o.now; m.at = o.smelt.at; m.sequence = o.sequence;
      m.action = {};
      const result = T.run(m.action, o, job.spec);
      m.tag = m.action._tag;
      return result.c;
    }
    if (!same(m.scope, scope(o)) || !same(m.job.params, T.P(o))) return fail('custody/intent changed');
    if (o.now < m.started || o.now > m.started + m.job.spec.timeout * 1000) return fail('deadline exhausted');
    if (!integer(o.sequence, 1, Number.MAX_SAFE_INTEGER) || o.sequence <= m.sequence || o.smelt.at <= Math.max(m.at, m.started)) return fail('fresh post-dispatch observation required');
    if (!same(o.smelt.recipe, m.job.recipe) || !same(o.smelt.stations, [m.job.station]) || o.smelt.stationsComplete !== true) return fail('station/recipe changed');
    if (o.act?.tag !== m.tag) return {}; // bounded wait; no second dispatch
    const { tag, ...receipt } = o.act;
    validateContract(receipt, 'result.schema.json');
    validateOptionalReceipt(receipt, 'mc.smelt', { args: { item: m.job.spec.item, count: m.job.spec.count } });
    if (o.act.status !== 'done' || o.act.code !== 'smelted' || o.act.evidence.item !== m.job.output || o.act.evidence.count !== m.job.produced) return fail('partial/failed/contradictory receipt; reconcile');
    const inv = inventory(o.smelt.inventory);
    if (!equalTotals(inv.totals, m.job.expected)) return fail('inventory does not confirm exact exchange; reconcile');
    // Consume with the unchanged canonical helper only after validating evidence.
    const result = T.run(m.action, o, m.job.spec);
    if (!result.ok) return fail('terminal receipt unavailable');
    m.terminal = { done: true };
    return { done: true };
  } catch (error) { return fail(error.message); }
}
