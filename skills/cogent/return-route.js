// Observed endpoints only: no path, edge, portal or traversal witness.
// phrases: return to worksite
import { policy as goTo } from './go-to.js';
import { contract, validate } from './schema.mjs';
import { routeContext, routeKey, insideClaim, MAX_ROUTE_AGE } from './worksites.mjs';
export function policy(obs, mem) {
  const error = routeContext(obs);
  if (error) return { failed: error };
  const name = obs.task.params.name ?? 'worksite';
  const route = obs.worksites?.[routeKey(obs, name)];
  if (!route) return { failed: 'unknown_route: mark this worksite first' };
  try { validate(route.pos, contract('defs.json').$defs.pos); } catch { return { failed: 'unsupported_route: invalid endpoint' }; }
  mem.route ??= structuredClone(route);
  if (JSON.stringify(mem.route) !== JSON.stringify(route)) return { failed: 'target_changed: worksite mark replaced during return' };
  if (route.owner !== obs.owner.player || route.world !== obs.world || route.body !== obs.body || route.app !== obs.app) return { failed: 'foreign_route: scope mismatch' };
  if (!Number.isSafeInteger(route.at) || obs.observedAt < route.at || obs.observedAt - route.at > MAX_ROUTE_AGE) return { failed: 'stale_route: mark this worksite again' };
  if (route.stop !== obs.owner.stop_epoch || route.presence !== obs.owner.presence_epoch) return { failed: 'custody_changed: mark again after Stop or presence loss' };
  if (!insideClaim(obs.claim, route.pos)) return { failed: 'not_in_claim: worksite outside current claim' };
  // Current observations override remembered cells. Unknown cells are left to
  // native goto admission, not promoted to observed air or a traversable path.
  if (obs.observedBlocks.some(b => b.pos.x === route.pos.x && b.pos.y === route.pos.y && b.pos.z === route.pos.z && b.name !== 'minecraft:air')) return { failed: 'target_changed: observed worksite is occupied' };
  mem.scope ??= { stop: obs.owner.stop_epoch, presence: obs.owner.presence_epoch, world: obs.world };
  if (mem.scope.stop !== obs.owner.stop_epoch || mem.scope.presence !== obs.owner.presence_epoch || mem.scope.world !== obs.world) return { failed: 'custody_changed: return cancelled' };
  const result = goTo({ ...obs, task: { ...obs.task, params: { ...route.pos, r: 1, timeout: 60 } } }, mem.nav ??= {});
  if (result.done && Math.hypot(...['x','y','z'].map(k => obs.own.pos[k] - route.pos[k])) > 1) return { failed: 'target_changed: fresh position does not confirm arrival' };
  return result;
}
