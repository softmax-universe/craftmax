// Standalone opt-in policy. No library/recall/runner registration.
import { T } from './_toolbox.js';
import { key, same, distance } from './homestead.js';
import { routeContext, insideClaim } from './worksites.mjs';
import { validateContract, validateReceipt } from './schema.mjs';
const gravel = 'minecraft:gravel';
const bounded = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
const token = s => typeof s === 'string' && s.length > 0 && s.length <= 256;
const position = p => { try { validateContract(p, 'defs.json', 'pos'); return true; } catch { return false; } };

export function policy(o, m) {
  if (m.terminal) return m.terminal;
  const finish = reason => (m.terminal = { failed: `${m.pending ? 'outcome_unknown: ' : ''}${reason}` });
  try {
    const p = T.P(o), count = p.count ?? 1, maxWork = p.maxWork ?? count, maxTicks = p.maxTicks ?? 128;
    if (Object.keys(p).some(k => !['count','maxWork','maxTicks'].includes(k)) || !bounded(count, 32) || !bounded(maxWork, 32) || !bounded(maxTicks, 256)) return finish('invalid_params');
    if (!token(o.task?.id) || !token(o.app) || !token(o.body) || !token(o.custodyEpoch) || !token(o.claimEpoch)) return finish('custody_changed: missing identity');
    const error = routeContext(o);
    if (error) return finish(error);
    if (!Number.isSafeInteger(o.now) || o.observedAt > o.now || !Number.isSafeInteger(o.sequence) || o.sequence < 0 || !position(o.own.pos)) return finish('stale_observation: invalid clock/sequence/position');
    if (o.stop === true || o.outcomeUnknown === true) return finish('stopped_or_unknown');
    if (!Number.isSafeInteger(o.task.deadlineAt) || o.now >= o.task.deadlineAt) return finish('deadline');
    const scope = JSON.stringify([o.task.id, p, o.task.deadlineAt, o.app, o.body, o.owner.player, o.world, o.owner.stop_epoch, o.owner.presence_epoch, o.custodyEpoch, o.claimEpoch, o.claim]);
    m.scope ??= scope;
    if (m.scope !== scope) return finish('custody_changed: task/world/owner/claim changed');
    if (m.lastSequence !== undefined && (o.sequence <= m.lastSequence || o.observedAt < m.lastObservedAt || o.now < m.lastNow)) return finish('stale_observation: nonmonotonic reading');
    m.lastSequence = o.sequence; m.lastObservedAt = o.observedAt; m.lastNow = o.now;
    m.ticks = (m.ticks ?? 0) + 1;
    if (m.ticks > maxTicks) return finish('exhausted: tick budget');
    if (o.truncated !== false || !Array.isArray(o.observedBlocks) || o.observedBlocks.length > 256) return finish('unsafe_observation: bounded complete view required');
    const witness = o.blockObservation;
    if (!witness || witness.at !== o.observedAt || witness.sequence !== o.sequence || witness.world !== o.world
      || witness.owner !== o.owner.player || witness.body !== o.body || witness.custodyEpoch !== o.custodyEpoch) return finish('stale_or_foreign_observation: block witness mismatch');
    const cells = new Map();
    for (const b of o.observedBlocks) {
      if (!position(b.pos) || typeof b.name !== 'string' || cells.has(key(b.pos))) return finish('unsafe_observation: invalid/duplicate cell');
      cells.set(key(b.pos), b);
    }
    if (m.pending) {
      if (o.now >= m.pending.deadlineAt) return finish('deadline: pending dig expired');
      if (!insideClaim(o.claim, m.pending.pos)) return finish('not_in_claim: pending target revoked');
      if (!o.act || o.act.tag !== m.action._tag) return {};
      // Only a terminal, structurally valid, exact-intent receipt settles custody.
      const { tag, ...receipt } = o.act;
      try { validateReceipt(receipt, 'mc.dig', { args: { ...m.pending.pos, expectedBlock: gravel } }); }
      catch { return finish('invalid_receipt'); }
      if (receipt.status !== 'done') return finish(`${receipt.code}: dig did not finish`);
      const r = T.run(m.action, o, m.pending.spec);
      if (!r.ok) return finish('invalid_receipt');
      (m.spent ??= []).push(key(m.pending.pos));
      m.completed = (m.completed ?? 0) + 1;
      delete m.pending;
      if (m.completed === count) return (m.terminal = { done: true });
      return {}; // Never consume a receipt and dispatch another effect in one tick.
    }
    if ((m.work ?? 0) >= maxWork) return finish('exhausted: work budget');
    const candidates = [...cells.values()].filter(b => b.name === gravel && !(m.spent ?? []).includes(key(b.pos)))
      .sort((a,b) => distance(a.pos,o.own.pos)-distance(b.pos,o.own.pos) || key(a.pos).localeCompare(key(b.pos)));
    const target = candidates.find(b => {
      const above = cells.get(key({ ...b.pos, y: b.pos.y + 1 }));
      // Host attests current protection/support/LOS reach, never inferred from memory.
      // Requiring clear overhead excludes falling columns and supported attachments.
      return b.breakable === true && b.protected === false && b.supportsBuild === false && b.reachable === true
        && above?.name === 'minecraft:air' && insideClaim(o.claim, b.pos)
        && distance({ x:b.pos.x+.5, y:b.pos.y+.5, z:b.pos.z+.5 },o.own.pos) <= 4
        && !(b.pos.x === Math.floor(o.own.pos.x) && b.pos.z === Math.floor(o.own.pos.z) && b.pos.y <= Math.floor(o.own.pos.y));
    });
    if (!target) return finish('none_found: no safe fresh reachable gravel');
    const timeout = Math.min(10, Math.floor((o.task.deadlineAt-o.now)/1000));
    if (timeout < 1) return finish('deadline: insufficient action time');
    const spec = { kind:'dig', ...target.pos, expectedBlock:gravel, timeout };
    validateContract({ body:o.body, deadline_s:timeout, args:{ ...target.pos, expectedBlock:gravel } }, 'ops/mc.dig.json');
    m.pending = { pos:{ ...target.pos }, spec, deadlineAt:o.now + timeout*1000 };
    m.work = (m.work ?? 0) + 1;
    return T.run(m.action ??= {}, o, spec).c;
  } catch {
    return finish('unsafe_observation: malformed input');
  }
}
