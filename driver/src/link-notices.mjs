// @ts-check
// Private, pure owner-chat projection. No transport, authentication or world effects.
const COGENT = new Set(['ready', 'starting', 'paused', 'gone', 'away', 'connecting']);
const TEXT = Object.freeze({
  starting: '[Softmax] Your helper is waking up.',
  paused: '[Softmax] Your helper is paused.',
  gone: '[Softmax] Your helper is no longer available.',
  away: '[Softmax] Your helper is disconnected.',
  ready: '[Softmax] Your helper is back.',
  undelivered: "[Softmax] Your helper didn't take that.",
});

/** @param {unknown} value @returns {value is Record<string, any>} */
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const counter = value => Number.isSafeInteger(value) && value >= 0;
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const sameBinding = (a, b) => a?.player === b.player && a?.server === b.server && a?.session === b.session;

/** @typedef {{binding: {player: string, server: string, session: string}, version: number|null, cogent: string|null, undelivered: number|null}} NoticeState */

/**
 * Project validated local snapshots; see link-notices.README.md for the input contract.
 * Pass only the previous returned state (or null), never a gateway response as state.
 * All returned state is fresh/frozen and contains only binding and projection fields.
 * @param {NoticeState|null} previous
 * @param {unknown} snapshot
 * @returns {{state: NoticeState|null, notices: string[]}}
 */
export function projectLinkNotices(previous, snapshot) {
  const quiet = state => ({ state, notices: [] });
  // An absent/invalid binding revokes all retained custody rather than carrying notices.
  if (!record(snapshot) || !record(snapshot.binding)) return quiet(null);
  const { player, server, session } = snapshot.binding;
  if (![player, server, session].every(identity)) return quiet(null);
  const binding = Object.freeze({ player, server, session });
  const prior = sameBinding(previous?.binding, binding) ? previous : null;
  // Unknown/unreachable observations break presence continuity but retain the version
  // fence in this binding. A later ready must not manufacture a reconnection notice.
  const interrupted = () => quiet(Object.freeze({
    binding, version: prior?.version ?? null, cogent: null, undelivered: null,
  }));
  if (snapshot.gateway !== 'reachable' || !record(snapshot.status)) return interrupted();
  const { version, linked, helper, cogent, undelivered } = snapshot.status;
  if (!counter(version) || typeof linked !== 'boolean' || typeof helper !== 'boolean'
      || !COGENT.has(cogent) || !counter(undelivered)) return interrupted();
  // A repeated/conflicting version and an older response cannot rewrite the baseline.
  if (prior?.version !== null && prior?.version !== undefined && version <= prior.version) return quiet(prior);
  const active = linked && helper;
  const state = Object.freeze({ binding, version,
    cogent: active ? cogent : null, undelivered: active ? undelivered : null });
  const notices = [];
  if (active && prior?.cogent !== null && prior?.cogent !== undefined) {
    if (cogent !== prior.cogent && TEXT[cogent]) notices.push(TEXT[cogent]);
    if (prior.undelivered !== null && undelivered > prior.undelivered) notices.push(TEXT.undelivered);
  }
  return { state, notices };
}
