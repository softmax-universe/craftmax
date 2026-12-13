export function nativeBodyConnector(product) {
  const { connector, body } = product;
  // Recheck product custody and recovery at FSF’s final dispatch callback.
  return {
    routes: connector.routes,
    on: connector.on.bind(connector), off: connector.off.bind(connector),
    act: (op, target, args, options) => {
      const epoch = product.epoch, goal = product.activeGoal;
      let superseded = false, effect;
      return connector.act(op, target, args, { ...options, waitForPacing: !options.safetyStop,
        dispatchSignal: product.dispatchAbort.signal, admit: () => {
        const final = options.admit();
        return () => {
          if (!options.safetyStop && goal !== product.activeGoal) { superseded = true; return false; }
          const allowed = final() === true && (options.safetyStop === true && product.stopFence ? product.stopFence() === true : product.current(epoch) && (options.safetyStop || !product.needsRecovery));
          if (!allowed) return false;
          if (!options.safetyStop) {
            effect = product.parcels?.admitEffect(body, op, args);
            if (product.parcels && !effect) return false;
            product.onAction('turn.dispatch', { id: product.parcels?.correlation(body) ?? product.turnCorrelation, op });
          }
          return true;
        };
      } }).then(outcome => {
        if (connector.definitelyNotSent?.(outcome) ||
          (outcome?.source === 'adapter' && outcome.result?.status !== 'timed_out')) effect?.release?.();
        if (superseded && outcome?.source === 'local') {
          const error = Error('steering suppressed undispatched action');
          error.steeringNotDispatched = true; throw error;
        }
        return outcome;
      }).catch(error => {
        if (superseded) error.steeringNotDispatched = true;
        throw error;
      });
    },
  };
}
