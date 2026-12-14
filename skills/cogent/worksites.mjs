// Host-owned, endpoint-only memory. No model-supplied coordinates or path proof.
export const MAX_ROUTE_AGE = 300_000;
export const routeKey = (obs, name) => JSON.stringify([obs.app, obs.body, obs.owner.player, obs.world, name]);
export const insideClaim = (claim, pos) => !!pos && ['x','y','z'].every(k => Number.isSafeInteger(pos[k])) && (claim === null || !!claim && ['x','y','z'].every(k => claim.min[k] <= claim.max[k] && pos[k] >= claim.min[k] && pos[k] <= claim.max[k]));
export function routeContext(obs) {
  if (!obs.world || typeof obs.world !== 'string') return 'unsupported_route: authoritative world observation unavailable';
  if (!obs.owner.player || obs.owner.player !== obs.expectedOwner || !obs.owner.online || !obs.owner.stop_epoch || !obs.owner.presence_epoch) return 'custody_changed: current owner/presence/Stop observation required';
  if (!Number.isSafeInteger(obs.observedAt) || Math.abs(obs.now - obs.observedAt) > 5000) return 'stale_observation: fresh state required';
  if (!insideClaim(obs.claim, obs.own.pos)) return 'not_in_claim: current enforced claim observation required';
  return null;
}
