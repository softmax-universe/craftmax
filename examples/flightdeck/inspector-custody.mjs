export function differentOwners(a, b) {
  return ['uuid', 'player'].some(key => a?.[key] != null && b?.[key] != null && a[key] !== b[key]);
}

export function mergeObservedOwner(roster, reading) {
  return differentOwners(roster, reading) ? reading : {...roster, ...reading};
}

// Roster updates can arrive without a new reading. Drop readings that identify a different owner.
export function reconcileRosterReadings(state, bodies, selected) {
  if (!state || !Array.isArray(bodies)) return state;
  const compatible = reading => {
    const owner = bodies.find(row => row.body === (reading.body ?? selected))?.owner;
    const observed = (reading.data ?? reading).owner;
    return !differentOwners(owner, observed);
  };
  if (!Array.isArray(state.bodies)) return compatible(state) ? state : null;
  const readings = state.bodies.filter(compatible);
  return readings.length === state.bodies.length ? state : {...state, bodies: readings};
}
