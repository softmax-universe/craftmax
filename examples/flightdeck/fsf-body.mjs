// Trusted embedding boundary, not a runtime or planner. Never replay effects.
export function bindFsfBody({ connector, body }) {
  if (!connector?.routes || typeof connector.act !== 'function' || typeof body !== 'string' || !body) {
    throw Error('invalid body binding');
  }
  let closed = false, current;
  const leases = new WeakMap();
  const route = () => connector.routes.get(body);
  const live = state => !closed && current === state && route() === state.route;
  const owns = state => live(state) && state.phase === 'active';
  function acquire(loop) {
    if (!['fast', 'slow'].includes(loop)) throw Error('body loop must be fast or slow');
    const r = route();
    if (closed || !r) throw Error('body unavailable');
    if (current && current.route === r && current.phase !== 'paused') throw Error('body busy or unconfirmed');
    const token = Object.freeze({ loop });
    current = { route: r, phase: 'active', token };
    leases.set(token, current);
    return token;
  }
  function act(token, op, args = {}, { deadline_s = 10, admit = () => true } = {}) {
    const state = leases.get(token);
    if (!state || !owns(state)) throw Error('body lease revoked');
    // The final Connector fence runs after reentrant log/text hooks. Factory
    // receives no lease, and callers cannot override admission or safety flags.
    return connector.act(op, body, args, { deadline_s, admit: () => () => owns(state) && admit() === true });
  }
  function pause(token, stopArgs = {}) {
    const state = leases.get(token);
    if (state && live(state) && state.phase === 'pausing') return state.pending;
    if (!state || !owns(state)) throw Error('body lease revoked');
    state.phase = 'pausing'; // revoke BEFORE calling out, even synchronously
    // Publish pending before Connector callbacks can reenter pause().
    state.pending = Promise.resolve().then(async () => {
      try {
        const outcome = await connector.act('mc.stop', body, stopArgs, {
          deadline_s: 1, safetyStop: true,
          admit: () => () => live(state) && state.phase === 'pausing',
        });
        const confirmed = live(state) && state.phase === 'pausing' &&
          outcome.source === 'adapter' && outcome.result?.status === 'done' && outcome.result.code === 'stopped';
        state.phase = confirmed ? 'paused' : 'unconfirmed';
        return Object.freeze({ paused: confirmed, outcome });
      } catch (error) {
        state.phase = 'unconfirmed';
        throw error;
      }
    });
    return state.pending;
  }
  const notification = ({ server, message }) => {
    if (message.params?.body !== body || server !== current?.route.server) return;
    if (['body.gone', 'body.stopped'].includes(message.method)) current.phase = 'unconfirmed';
  };
  const disconnected = ({ server, generation }) => {
    if (current?.route.server === server && current.route.generation === generation) current.phase = 'unconfirmed';
  };
  connector.on('notification', notification);
  connector.on('transport-closed', disconnected);
  function close() {
    closed = true;
    connector.off('notification', notification);
    connector.off('transport-closed', disconnected);
  }
  return Object.freeze({ acquire, act, pause, close });
}
