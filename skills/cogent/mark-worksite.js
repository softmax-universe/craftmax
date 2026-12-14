// phrases: mark worksite | remember worksite | mark a return route
import { routeContext, routeKey } from './worksites.mjs';
export function policy(obs) {
  const error = routeContext(obs);
  if (error) return { failed: error };
  return { done: true, worksite: { key: routeKey(obs, obs.task.params.name ?? 'worksite'), value: {
    app: obs.app, body: obs.body, owner: obs.owner.player, world: obs.world,
    at: obs.observedAt, pos: { ...obs.own.pos }, stop: obs.owner.stop_epoch, presence: obs.owner.presence_epoch,
  } } };
}
