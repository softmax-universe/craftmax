// Fixture-only Minecraft observation projection. No runtime/action/model ports.
import {DecisionPrinciples} from '../../../minds/strategy/principles.js';

const id = v => typeof v === 'string' && /^[A-Za-z0-9_:-]{1,96}$/.test(v);
const count = v => Number.isSafeInteger(v) && v >= 0 && v <= 1e9;
const exact = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const scopeKeys = ['owner', 'world', 'body'];
const snapshotKeys = [...scopeKeys, 'job', 'principle', 'actor', 'delegationEpoch',
  'trusted', 'milestone', 'day', 'resources', 'goal'];
const scopeOK = v => exact(v, scopeKeys) && scopeKeys.every(k => id(v[k]));

function measured(s) {
  if (!exact(s, snapshotKeys) || s.trusted !== true
    || ![...scopeKeys, 'job', 'principle', 'actor'].every(k => id(s[k]))
    || !(s.delegationEpoch === null || id(s.delegationEpoch))
    || !count(s.milestone) || !count(s.day)
    || !exact(s.goal, ['id', 'count']) || !id(s.goal.id) || !count(s.goal.count)
    || !Array.isArray(s.resources) || !s.resources.length || s.resources.length > 64) return null;
  const resources = new Map();
  let total = 0;
  for (const r of s.resources) {
    if (!exact(r, ['kind', 'container', 'item', 'count'])
      || !['inventory', 'stall'].includes(r.kind) || !id(r.container) || !id(r.item)
      || !count(r.count)) return null;
    const key = JSON.stringify([r.kind, r.container, r.item]);
    if (resources.has(key)) return null;
    resources.set(key, r.count);
    total += r.count;
    if (!count(total)) return null;
  }
  return {resources, total};
}

function authorized(scope, c) {
  return c?.enabled === true && c.owner === scope.owner && c.world === scope.world
    && c.body === scope.body && c.ownerOnline === true && c.stopped === false
    && (c.actor === scope.owner || id(c.actor) && c.delegation?.enabled === true
      && id(c.delegation.epoch) && c.delegation.epoch === c.delegationEpoch
      && (c.delegation.dataClass === 'adult' || c.delegation.allowMinors === true)
      && Array.isArray(c.delegation.delegates) && c.delegation.delegates.includes(c.actor));
}

// Pure projection is also usable for explicit seed evidence via store.add().
// The caller supplies trusted current context; trusted:true is not authentication.
export function milestoneEpisode(scope, before, after, context) {
  if (!scopeOK(scope) || !authorized(scope, context)) return {status:'refused'};
  const a = measured(before), b = measured(after);
  if (!a || !b) return {status:'unknown'};
  const fields = [...scopeKeys, 'job', 'principle', 'actor', 'delegationEpoch'];
  if (!fields.every(k => before[k] === after[k])
    || !scopeKeys.every(k => after[k] === scope[k])
    || after.actor !== context.actor
    || after.delegationEpoch !== (context.actor === scope.owner ? null : context.delegationEpoch)
    || after.job !== context.job || after.principle !== context.principle
    || after.milestone !== context.milestone) return {status:'refused'};
  if (after.milestone !== before.milestone + 1 || after.day < before.day) return {status:'unknown'};
  if (before.goal.id !== after.goal.id || a.resources.size !== b.resources.size
    || [...a.resources.keys()].some(k => !b.resources.has(k))) return {status:'unknown'};
  return {status:'known', episode:{id:`milestone:${after.milestone}`, cycle:after.milestone,
    day:after.day, principle:after.principle, job:after.job,
    resourceDelta:b.total - a.total, goalDelta:after.goal.count - before.goal.count}};
}

// One body per bridge, including across reopen. DecisionPrinciples stays unchanged.
// Explicit paired snapshots avoid implicit zeroes or hidden observation buffers.
export class TrustedMilestones {
  #scope;
  #store;
  #baseline;
  constructor(scope, store, baseline) {
    if (!scopeOK(scope) || !(store instanceof DecisionPrinciples)) throw new TypeError('Invalid bridge');
    const s = store.snapshot();
    if (s.scope.owner !== scope.owner || s.scope.world !== scope.world) throw new TypeError('Foreign store');
    // Integer stock/counters: even +1 is measured healthy progress. The generic
    // store's default tolerance of +1 stock is inappropriate for this fixture.
    if (s.config.resourceFloor !== 0 || s.config.goalFloor !== 0) throw new TypeError('Use zero progress floors');
    if (!measured(baseline) || !scopeKeys.every(k => baseline[k] === scope[k])
      || baseline.milestone !== s.lastCycle || baseline.day !== s.lastDay
      || !s.principles.some(p => p.id === baseline.principle && p.job === baseline.job)) throw new TypeError('Invalid baseline');
    this.#scope = structuredClone(scope);
    this.#baseline = structuredClone(baseline);
    // Own a copy so callers cannot mix another body's observations into this store.
    this.#store = DecisionPrinciples.restore(s, s.scope);
  }
  snapshot() { return {version:1, scope:structuredClone(this.#scope),
    baseline:structuredClone(this.#baseline), store:this.#store.snapshot()}; }
  static restore(checkpoint, scope) {
    if (!scopeOK(scope) || !exact(checkpoint, ['version', 'scope', 'baseline', 'store'])
      || checkpoint.version !== 1 || !scopeOK(checkpoint.scope)
      || !scopeKeys.every(k => checkpoint.scope[k] === scope[k])) throw new TypeError('Foreign bridge checkpoint');
    return new TrustedMilestones(scope, DecisionPrinciples.restore(checkpoint.store,
      {owner:scope.owner, world:scope.world}), checkpoint.baseline);
  }
  observe(before, after, context) {
    const result = milestoneEpisode(this.#scope, before, after, context);
    if (result.status !== 'known') return result;
    const state = this.#store.snapshot();
    if (after.milestone <= state.lastCycle || before.day < state.lastDay) return {status:'stale'};
    // A missing interval is unknown, not a zero-progress observation.
    if (before.milestone !== state.lastCycle) return {status:'unknown'};
    // Compare semantic resource maps, not caller ordering. No rewritten baseline.
    const baseline = this.#baseline, a = measured(baseline), b = measured(before);
    if (!snapshotKeys.filter(k => k !== 'resources' && k !== 'goal').every(k => baseline[k] === before[k])
      || baseline.goal.id !== before.goal.id || baseline.goal.count !== before.goal.count
      || a.resources.size !== b.resources.size
      || [...a.resources].some(([k, n]) => b.resources.get(k) !== n)) return {status:'unknown'};
    const outcome = this.#store.observe(result.episode, context);
    // Measured positive progress must not support a later stasis window. Keep
    // its exact evidence/cursor, but start the next window after this interval.
    if (outcome.status === 'observed'
      && (result.episode.resourceDelta > 0 || result.episode.goalDelta > 0)) {
      const healthy = this.#store.snapshot();
      healthy.window = [];
      this.#store = DecisionPrinciples.restore(healthy, healthy.scope);
    }
    if (['observed', 'revised', 'retired'].includes(outcome.status)) this.#baseline = structuredClone(after);
    return {...outcome, episode:result.episode};
  }
  recommend(context) {
    return authorized(this.#scope, context) ? this.#store.recommend(context) : null;
  }
}
