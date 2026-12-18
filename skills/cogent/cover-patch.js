// Standalone opt-in policy; intentionally not registered in library/skill-index.
// Host contract: normalized observations plus authoritative world/app/body,
// expectedOwner and now (as for worksite policies). observedBlocks must be current,
// not remembered cells. The host must persist intent before mc.place, recheck live
// custody at dispatch, and retain outcome_unknown on interrupted IO. This pure
// policy cannot replace those runner/server fences. No navigation or gathering.
import { T } from './_toolbox.js';
import { contract, validate, validateReceipt } from './schema.mjs';
import { routeContext, insideClaim } from './worksites.mjs';

export const params = Object.freeze({
  type: 'object', additionalProperties: false, required: ['block', 'targets'],
  properties: {
    block: { type: 'string', enum: ['minecraft:dirt', 'minecraft:stone', 'minecraft:cobblestone'] },
    targets: { type: 'array', minItems: 1, maxItems: 16, uniqueItems: true, items: contract('defs.json').$defs.pos },
  },
});
export const requiredOps = Object.freeze(['mc.place']);
const axes = ['x', 'y', 'z'];
const key = p => axes.map(k => p[k]).join(',');
const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
// Conservative known full-cube supports, distinct from the carried fill palette.
// Unknown/modded blocks and partial, fluid, gravity or interactive supports are
// refused; this is not a general collision-shape inference from resource names.
const SOLID_SUPPORT = new Set(['minecraft:dirt', 'minecraft:stone', 'minecraft:cobblestone',
  'minecraft:grass_block', 'minecraft:deepslate',
  'minecraft:granite', 'minecraft:diorite', 'minecraft:andesite', 'minecraft:tuff',
  'minecraft:sandstone', 'minecraft:red_sandstone', 'minecraft:bedrock',
  'minecraft:glass', 'minecraft:netherrack', 'minecraft:end_stone']);
const supported = name => SOLID_SUPPORT.has(name) ||
  /^minecraft:(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak)_(log|planks)$/.test(name ?? '');
const fail = (mem, reason) => (mem.result = { failed: reason });

export function policy(obs, mem) {
  try {
    const contextError = routeContext(obs);
    if (contextError) return fail(mem, contextError);
    if (!obs.app || !obs.body || obs.connected !== true || obs.bodyTask !== null) return fail(mem, 'custody_changed: connected idle body required');
    if (!Number.isSafeInteger(obs.now) || !Number.isSafeInteger(obs.sequence) || obs.sequence < 1) return fail(mem, 'stale_observation: clock and sequence required');
    const p = obs.task?.params;
    validate(p, params, { root: contract('defs.json') });
    if (typeof obs.task.id !== 'string' || !obs.task.id) return fail(mem, 'invalid_task: task ID required');
    const scope = JSON.stringify([obs.app, obs.body, obs.expectedOwner, obs.world, obs.owner.stop_epoch, obs.owner.presence_epoch, obs.task.id, p]);
    mem.scope ??= scope;
    if (mem.scope !== scope) return fail(mem, 'custody_changed: task, owner, world, presence or Stop changed');
    if (mem.result) return mem.result;
    if (new Set(p.targets.map(key)).size !== p.targets.length) return fail(mem, 'invalid_targets: duplicate cells');
    if (axes.some(k => Math.max(...p.targets.map(t => t[k])) - Math.min(...p.targets.map(t => t[k])) > 7)) return fail(mem, 'invalid_targets: patch exceeds eight-cell envelope');
    if (mem.at !== undefined && (obs.observedAt < mem.at || obs.sequence < mem.sequence)) return fail(mem, 'stale_observation: observation regressed');
    mem.at = obs.observedAt; mem.sequence = obs.sequence;
    if (!Array.isArray(obs.observedBlocks)) return fail(mem, 'unseen_target: current observedBlocks required');
    const seen = new Map();
    for (const b of obs.observedBlocks) {
      validate(b.pos, contract('defs.json').$defs.pos);
      const k = key(b.pos);
      if (seen.has(k) && seen.get(k) !== b.name) return fail(mem, 'target_changed: contradictory cell observations');
      seen.set(k, b.name);
    }
    mem.completed ??= [];
    if (mem.pending) {
      const pending = mem.pending;
      // Never clear an uncertain tag and re-emit the same placement.
      if (obs.act?.tag !== pending.tag) return fail(mem, 'outcome_unknown: missing matching receipt; reconcile before another task');
      try {
        const { tag, ...raw } = obs.act; // tag is the policy envelope, not wire receipt data.
        validateReceipt(raw, 'mc.place', { body: obs.body, deadline_s: 10, args: { block: p.block, ...pending.pos } });
      } catch { return fail(mem, 'outcome_unknown: invalid placement receipt'); }
      if (obs.act.status !== 'done') return fail(mem, `${obs.act.code}: placement not completed; no retry`);
      // A terminal receipt is not completion evidence. Wait without replay for a
      // strictly newer state pull before examining the changed cell.
      if (obs.observedAt <= pending.at || obs.sequence <= pending.sequence) return {};
      if (seen.get(key(pending.pos)) !== p.block) return fail(mem, 'target_changed: fresh observation did not confirm placement');
      mem.completed.push(key(pending.pos));
      delete mem.pending;
    }
    for (const target of p.targets) {
      if (!insideClaim(obs.claim, target)) return fail(mem, 'not_in_claim: foreign patch target');
      const name = seen.get(key(target));
      if (mem.completed.includes(key(target))) {
        if (name !== p.block) return fail(mem, 'target_changed: completed patch cell no longer observed');
        continue;
      }
      if (!AIR.has(name)) return fail(mem, name === undefined ? 'unseen_target: unknown is not air' : 'target_changed: patch cell is occupied');
      const below = { ...target, y: target.y - 1 };
      if (!insideClaim(obs.claim, below) || !supported(seen.get(key(below)))) return fail(mem, 'unsupported_target: observed solid support inside claim required');
      // Conservative local-only reach; native mc.place still enforces line of
      // sight, claim/provenance and live owner authority. No path is inferred.
      if (Math.hypot(...axes.map(k => obs.own.pos[k] - (target[k] + 0.5))) > 4) return fail(mem, 'out_of_reach: patch requires navigation outside this policy');
      if (key(obs.own.pos) === key(target)) return fail(mem, 'unsupported_target: occupied by helper');
    }
    if (mem.completed.length === p.targets.length) return mem.result = { done: true };
    const remaining = p.targets.length - mem.completed.length;
    const stock = obs.items?.[p.block];
    if (!Number.isSafeInteger(stock) || stock < remaining) return fail(mem, 'insufficient_stock: carry every remaining patch block');
    const target = p.targets.find(t => !mem.completed.includes(key(t)));
    // Reuse the existing pure skill action/tag contract, retaining our pending
    // record until both a matching receipt and fresh changed cell are observed.
    const action = T.run({}, obs, { kind: 'place', block: p.block, ...target, timeout: 10 }).c;
    mem.pending = { tag: action.act.tag, pos: { ...target }, at: obs.observedAt, sequence: obs.sequence };
    return action;
  } catch {
    return fail(mem, 'invalid_observation: malformed patch parameters or observation');
  }
}
