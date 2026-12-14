import { bindFsfBody } from './fsf-body.mjs';

// An epoch-scoped watchdog barrier cannot consume the owner's bare Stop.
// Preserve producer retirement custody, but dispatch the emergency barrier
// independently so a revoked scoped request cannot swallow owner intent.
export function ownerEmergencyPause(product, authority) {
  if (product.ownerPausing) return product.ownerPausing;
  const route = authority?.route ?? product.route;
  const permitted = authority?.admit ?? (() => product.live && product.route === route);
  const { connector, body } = product;
  if (!route || connector.routes.get(body) !== route || !permitted()) throw Error('native Stop custody revoked');
  const binding = bindFsfBody({ body, connector: {
    routes: connector.routes, on: connector.on.bind(connector), off: connector.off.bind(connector),
    act: (op, target, args, options) => connector.act(op, target, args, { ...options,
      admit: () => { const fence = options.admit(); return () => fence() && permitted() && connector.routes.get(target) === route; } }),
  } });
  const pending = product.pausing;
  const emergency = binding.pause(binding.acquire('slow'));
  product.ownerPausing = Promise.all([pending, emergency]).then(([retired, stopped]) => ({
    ...retired, paused: retired.paused === true && stopped.paused === true,
  })).finally(() => { binding.close(); product.ownerPausing = undefined; product.pausing = undefined; product.stopFence = undefined; });
  product.pausing = product.ownerPausing;
  return product.ownerPausing;
}
