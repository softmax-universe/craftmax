// Host-side no-repeat admission, not an adapter receipt or a retry/watchdog.
// Only operations with an explicit physical/inventory mutation expectation.
const deltas = new Map([
  ...['mc.dig', 'mc.place', 'mc.collect', 'mc.clear_area', 'mc.fill_area',
    'mc.blueprint', 'mc.harvest', 'mc.interact', 'mc.seal_liquid'].map(op => [op, 'changed']),
  ...['mc.take', 'mc.store', 'mc.pickup', 'mc.craft', 'mc.smelt', 'mc.eat'].map(op => [op, 'count']),
  ...['mc.till_sow', 'mc.ignite', 'mc.attack', 'mc.sleep'].map(op => [op, null]),
  ['mc.dig_down', 'broken'], ['mc.to_surface', null], ['mc.escape_liquid', null], ['mc.flee', null],
  ['mc.torch', 'placed'], ['mc.trade', 'delta'], ['mc.give', 'given'],
]);
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value !== null && typeof value === 'object' ?
    Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

export class ExpectedDelta {
  #routes = new WeakMap();

  // args must be the validated JSON snapshot that will actually be sent.
  check(route, op, args) {
    if (!deltas.has(op) || (op === 'mc.trade' && args.mode !== 'buy')) return;
    const state = this.#routes.get(route);
    // Serialize expected mutations until their terminal receipt. In particular,
    // concurrent callers cannot pre-send a fourth attempt ahead of three failures.
    if (state?.pending) return { code: 'paced', evidence: {} };
    const key = JSON.stringify([op, canonical(args)]);
    if (state?.key === key && state.surprises >= 3) {
      return { code: 'stall_detected', evidence: { op, surprises: 3, limit: 3 } };
    }
  }

  begin(route, op, args) {
    if (!deltas.has(op) || (op === 'mc.trade' && args.mode !== 'buy')) return;
    // Called callback-free after check, immediately before send custody.
    const key = JSON.stringify([op, canonical(args)]);
    let state = this.#routes.get(route);
    if (state?.key !== key) {
      state = { key, surprises: 0, pending: null };
      this.#routes.set(route, state);
    }
    const ticket = { state, field: op === 'mc.torch' && args.force !== true ? null : deltas.get(op) };
    state.pending = ticket;
    return ticket;
  }

  finish(ticket, outcome) {
    if (!ticket || ticket.state.pending !== ticket) return;
    const { state, field } = ticket;
    state.pending = null;
    // Pre-send refusals never get tickets. Transport uncertainty is not a receipt;
    // route replacement also creates fresh state. Protocol errors are terminal.
    if (!['adapter', 'protocol'].includes(outcome.source)) return;
    const result = outcome.result;
    const delta = result?.evidence?.[field];
    const zero = Array.isArray(delta) ? delta.length === 0 : delta === 0 || delta === false;
    state.surprises = result?.status !== 'done' || zero ? Math.min(3, state.surprises + 1) : 0;
  }
}
