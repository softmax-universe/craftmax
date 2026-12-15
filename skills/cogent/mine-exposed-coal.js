// Opt-in, observed coal only. No retrieval/runtime registration or movement.
import { T } from './_toolbox.js';
import { insideClaim } from './worksites.mjs';
import { validateContract, validateReceipt } from './schema.mjs';
const axes = ['x', 'y', 'z'];
const key = p => axes.map(k => p[k]).join(',');
const same = (a, b) => a && b && key(a) === key(b);
const ore = n => n === 'minecraft:coal_ore' || n === 'minecraft:deepslate_coal_ore';
const fresh = (at, now) => Number.isSafeInteger(at) && at <= now && now - at <= 2000;
const count = o => o.items?.['minecraft:coal'] === undefined ? 0 : o.items['minecraft:coal'];
const scope = o => JSON.stringify([o.app, o.body, o.world, o.expectedOwner, o.custodyEpoch,
  o.claimEpoch, o.owner?.stop_epoch, o.owner?.presence_epoch, o.task]);
function context(o) {
  if (!Number.isSafeInteger(o.now) || !fresh(o.observedAt, o.now) || !Number.isSafeInteger(o.sequence)) return 'stale_observation';
  if (![o.app, o.body, o.world, o.expectedOwner, o.custodyEpoch, o.claimEpoch,
    o.owner?.stop_epoch, o.owner?.presence_epoch, o.task?.id].every(x => typeof x === 'string' && x.length)) return 'missing_custody';
  if (o.connected !== true || o.owner?.online !== true || o.owner.player !== o.expectedOwner || o.task.requester !== o.expectedOwner || o.stop === true) return 'custody_changed';
  if (o.truncated !== false || o.bodyTask !== null || o.safe !== true || !Array.isArray(o.observedBlocks) || o.observedBlocks.length > 512) return 'unsafe_observation';
  if (o.claim !== null && !axes.every(k => Number.isSafeInteger(o.claim?.min?.[k])
    && Number.isSafeInteger(o.claim?.max?.[k]))) return 'not_in_claim';
  if (!insideClaim(o.claim, o.own?.pos)) return 'not_in_claim';
  if (!o.items || typeof o.items !== 'object' || Array.isArray(o.items)
    || !Number.isSafeInteger(count(o)) || count(o) < 0
    || !fresh(o.inventoryAt, o.now)) return 'unknown_inventory';
  return null;
}
function finish(m, code, unknown = false) {
  m.terminal = { failed: code, evidence: { gained: m.gained ?? 0, unknown, pendingTag: m.action?._tag ?? null } };
  return structuredClone(m.terminal);
}
function candidates(o, m) {
  const cells = new Map();
  for (const b of o.observedBlocks) {
    validateContract(b.pos, 'defs.json', 'pos');
    const prior = cells.get(key(b.pos));
    if (prior && JSON.stringify(prior) !== JSON.stringify(b)) throw new Error('conflicting_observation');
    cells.set(key(b.pos), b);
  }
  return [...cells.values()].filter(b => ore(b.name) && !m.retired.includes(key(b.pos))
    && fresh(b.observedAt, o.now) && b.visible === true && b.reachable === true
    && b.natural === true && b.playerBuilt === false && b.safe === true
    && insideClaim(o.claim, b.pos)
    && Math.hypot(...axes.map(k => b.pos[k] + .5 - o.own.pos[k])) <= 4
    && axes.some(k => [-1, 1].some(d => {
      const p = { ...b.pos, [k]: b.pos[k] + d }, a = cells.get(key(p));
      return a?.name === 'minecraft:air' && a.visible === true && fresh(a.observedAt, o.now);
    })))
    .sort((a, b) => Math.hypot(...axes.map(k => a.pos[k] - o.own.pos[k]))
      - Math.hypot(...axes.map(k => b.pos[k] - o.own.pos[k])) || key(a.pos).localeCompare(key(b.pos)));
}
export function policy(o, m) {
  // A retired task cannot acquire authority again, even after offline/online ABA.
  if (m.terminal) {
    if (m.action?._tag && o.act?.tag === m.action._tag && !m.lateReceipt) m.lateReceipt = structuredClone(o.act);
    return structuredClone(m.terminal);
  }
  const pending = !!m.action?._tag;
  // Retain matching evidence even when this very tick loses admission authority.
  if (pending && o.act?.tag === m.action._tag) m.receipt = structuredClone(o.act);
  let error;
  try { error = context(o); } catch { error = 'missing_metadata'; }
  if (error) return finish(m, error, pending);
  if (m.scope && m.scope !== scope(o)) return finish(m, 'custody_changed', pending);
  if (!m.scope) {
    const n = T.P(o).count;
    if (!Number.isSafeInteger(n) || n < 1 || n > 16 || T.P(o).total !== undefined) return finish(m, 'invalid_count');
    m.scope = scope(o); m.want = n; m.gained = 0; m.started = o.now; m.lastNow = o.now;
    m.lastSequence = o.sequence; m.ticks = 0; m.attempts = 0; m.retired = [];
  } else if (o.now < m.lastNow || o.sequence <= m.lastSequence) return finish(m, 'stale_observation', pending);
  m.lastNow = o.now; m.lastSequence = o.sequence;
  if (++m.ticks > 256 || o.now - m.started >= 60000) return finish(m, 'budget_exhausted', pending);
  if (pending) {
    if (o.now - m.sentAt >= 10000) return finish(m, 'outcome_unknown', true);
    if (o.act?.tag !== m.action._tag) return {};
    const { tag, ...receipt } = o.act;
    try { validateReceipt(receipt, 'mc.dig', m.payload); }
    catch { m.receipt = structuredClone(o.act); return finish(m, 'invalid_receipt', true); }
    m.receipt = structuredClone(o.act);
    if (receipt.status === 'rejected' && Object.keys(receipt.evidence).length === 0 && count(o) === m.before) {
      T.run(m.action, o); m.retired.push(key(m.target.pos));
      return {};
    }
    // Non-done effects, including partial/timed-out/cancelled work, stay unknown.
    // A trusted receipt-bound inventory snapshot is required, not mere pickup timing.
    const change = receipt.evidence.changed?.[0];
    const delta = count(o) - m.before;
    if (receipt.status !== 'done' || !same(change?.pos, m.target.pos) || change.from !== m.target.name
      || change.to !== 'minecraft:air' || o.inventoryReceiptTag !== tag || o.inventoryAt < m.sentAt
      || delta < 0 || delta > 1) return finish(m, 'outcome_unknown', true);
    T.run(m.action, o); m.retired.push(key(m.target.pos)); m.gained += delta;
    if (!delta) return finish(m, 'no_progress');
    if (m.gained >= m.want) {
      m.terminal = { done: true, evidence: { gained: m.gained, unknown: false, pendingTag: null } };
      return structuredClone(m.terminal);
    }
    return {};
  }
  if (!Array.isArray(o.supportedOps) || !o.supportedOps.includes('mc.dig')) return finish(m, 'unsupported_act');
  const tool = o.carriedTool;
  if (!tool || typeof tool.item !== 'string' || !/^minecraft:(wooden|stone|iron|golden|diamond|netherite)_pickaxe$/.test(tool.item)
    || !Number.isSafeInteger(o.items[tool.item]) || o.items[tool.item] < 1 || !Number.isSafeInteger(tool.remaining) || tool.remaining < 1
    || tool.silkTouch !== false || tool.fortune !== 0) return finish(m, 'tool_unavailable');
  if (!Number.isSafeInteger(o.coalCapacity) || o.coalCapacity < 1) return finish(m, 'inventory_full');
  if (m.attempts >= 32) return finish(m, 'budget_exhausted');
  let target;
  try { target = candidates(o, m)[0]; } catch { return finish(m, 'conflicting_or_invalid_observation'); }
  if (!target) return finish(m, 'none_found');
  const spec = { kind: 'dig', ...target.pos, expectedBlock: target.name, timeout: 10 };
  const payload = { body: o.body, deadline_s: 10, args: { ...target.pos, expectedBlock: target.name } };
  try { validateContract(payload, 'ops/mc.dig.json'); } catch { return finish(m, 'unsupported_act'); }
  m.payload = payload; m.target = structuredClone(target); m.before = count(o); m.sentAt = o.now; m.attempts++;
  return T.run(m.action ??= {}, o, spec).c;
}
