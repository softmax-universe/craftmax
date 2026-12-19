/**
 * Standalone offline ops policy, NOT connected to live metrics, wire events or
 * adapters. Live event integration remains unshipped. No world-action authority.
 *
 * Call createTickHealth with an explicit trusted server scope, then reduce with
 * {now, observation?: {server, trusted:true, at, tps, mspt}}. All times are
 * non-negative safe-integer milliseconds on the same caller-provided clock.
 * `trusted` is an assertion by the host, not authentication of arbitrary input.
 *
 * A sample is fresh only while now-at < staleAfterMs. Consecutive high samples
 * must be less than staleAfterMs apart; missing time is never extrapolated into
 * two minutes of lag. Clock-only steps expire evidence but cannot raise lag.
 * A valid MSPT <=50 recovers immediately. Invalid/untrusted/unknown samples for
 * a scoped server clear its evidence; duplicate/out-of-order samples are ignored
 * (but cannot refresh evidence). TPS is validated/context only, not a lag proxy.
 *
 * State is JSON-serializable and immutable by convention; reducers never mutate
 * input. One constant-size record per configured server, no observation history.
 */
export const LAG_AFTER_MS = 120_000;
export const MAX_SERVERS = 256;
const time = n => Number.isSafeInteger(n) && n >= 0;
const empty = server => ({server, lastAt: null, tps: null, mspt: null,
  highSince: null, status: 'unknown'});

export function createTickHealth(servers, {staleAfterMs = 15_000} = {}) {
  if (!Array.isArray(servers) || servers.length > MAX_SERVERS ||
      servers.some(s => typeof s !== 'string' || !s.trim() || s.length > 128) ||
      new Set(servers).size !== servers.length) {
    throw new TypeError(`Supply at most ${MAX_SERVERS} unique server IDs (1..128 chars)`);
  }
  if (!time(staleAfterMs) || staleAfterMs === 0 || staleAfterMs > LAG_AFTER_MS) {
    throw new TypeError('staleAfterMs must be 1..120000 integer milliseconds');
  }
  return {now: null, staleAfterMs, servers: servers.map(empty)};
}

export function reduceTickHealth(state, {now, observation} = {}) {
  if (!time(now) || (state.now !== null && now < state.now)) {
    throw new RangeError('now must be a monotonic non-negative integer millisecond clock');
  }
  const servers = state.servers.map(previous => {
    // lastAt is an ordering barrier, not necessarily a valid measurement.
    // Retain it through expiry; invalidation advances it so delayed samples
    // cannot resurrect pre-gap evidence. Retention is still constant-size.
    let current = previous;
    const clear = (lastAt = previous.lastAt) => ({...empty(previous.server), lastAt});
    if (previous.lastAt !== null && now - previous.lastAt >= state.staleAfterMs) {
      current = clear();
    }
    if (!observation || observation.server !== previous.server) return current;
    const {at, tps, mspt, trusted} = observation;
    if (time(at) && previous.lastAt !== null && at <= previous.lastAt) return current;
    if (trusted !== true || !time(at) || at > now || now - at >= state.staleAfterMs ||
        typeof tps !== 'number' || !Number.isFinite(tps) || tps < 0 || tps > 20 ||
        typeof mspt !== 'number' || !Number.isFinite(mspt) || mspt < 0) {
      // An invalid reading establishes a gap at receipt time; neither an old
      // timestamp nor an untrusted/future timestamp may move that gap backwards
      // or poison it forwards. A subsequent sample must be strictly newer.
      return clear(now);
    }
    const highSince = mspt > 50 ? (current.highSince ?? at) : null;
    return {server: previous.server, lastAt: at, tps, mspt, highSince,
      status: mspt <= 50 ? 'healthy' : at - highSince >= LAG_AFTER_MS ? 'lagging' : 'pending'};
  });
  return {...state, now, servers};
}

/** Unknown/unregistered never suppresses helper-slow; healthy requires evidence. */
export function tickHealthFor(state, server) {
  const record = state.servers.find(s => s.server === server);
  const status = record?.status ?? 'unknown';
  return {status, serverLagging: status === 'lagging', suppressHelperSlow: status === 'lagging'};
}
