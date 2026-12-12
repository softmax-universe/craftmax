// CraftMax-owned ingress normalization, not a Coglet runtime/transport implementation.
import { randomBytes } from 'node:crypto';

const sourceId = /^(surface|coglet|hub):[0-9a-f]{64}$/;
const bodyId = /^h_[0-9A-Za-z_-]{1,70}$/;
const ownerId = /^p_[0-9A-Za-z_-]{1,70}$/;
const surpriseText = (value, cap) => typeof value === 'string' && value.trim().length > 0 &&
  Buffer.byteLength(value, 'utf8') <= cap && !/\p{Cc}/u.test(value);

export function validFsfSurprise(payload) {
  return payload !== null && typeof payload === 'object' && !Array.isArray(payload) &&
    Object.keys(payload).length === 2 && Object.hasOwn(payload, 'reason') && Object.hasOwn(payload, 'key') &&
    surpriseText(payload.reason, 64) && surpriseText(payload.key, 128);
}

/** Attach before starting Connector. Host configuration pins all identity; wire
 * data cannot choose an ingress source. `deliver` synchronously accepts one event
 * for the embedding (no queue/retry here). It must not dispatch world actions.
 * The embedding still owns native wake, action admission and lifecycle fencing.
 */
export function bindFsfEvents({ connector, server, body, owner, userSource, worldSource, deliver, initialAppearance }) {
  if (!connector?.on || !connector?.off || !connector?.routes?.get ||
      typeof server !== 'string' || !server.length || !bodyId.test(body) || !ownerId.test(owner) ||
      !sourceId.test(userSource) || !sourceId.test(worldSource) || userSource === worldSource ||
      typeof deliver !== 'function') throw Error('Invalid FSF ingress configuration');
  let closed = false, sequence = 0, generation = -1, wireSequence = 0, live = false;
  const close = () => {
    closed = true; live = false;
    connector.off('notification', notification);
    connector.off('transport-closed', disconnected);
  };
  const emit = (kind, payload) => {
    if (sequence === Number.MAX_SAFE_INTEGER) { close(); throw Error('FSF ingress sequence exhausted'); }
    const seq = ++sequence;
    // Local monotonic time, not adapter wall time. Both are uints in common.cddl.
    const event = { source: kind === 'user.request' ? userSource : worldSource,
      kind, seq, logical_time: seq, payload, correlation_id: randomBytes(16).toString('hex') };
    try { deliver(event); }
    catch (error) { close(); throw error; } // uncertain delivery is never replayed
  };
  const notification = ({ server: from, message }) => {
    if (closed || from !== server || message?.params?.body !== body) return;
    const route = connector.routes.get(body), p = message.params;
    // Connector removes body.gone before emitting it. Other events require its
    // current authenticated route, including the current connection generation.
    if (message.method !== 'body.gone' && (route?.server !== server ||
        !Number.isSafeInteger(route.generation) || route.generation < generation)) return;
    const nextGeneration = route?.generation ?? generation;
    if (nextGeneration !== generation) { generation = nextGeneration; wireSequence = 0; live = false; }
    if (!Number.isSafeInteger(p.seq) || p.seq <= wireSequence) return;
    wireSequence = p.seq;
    if (message.method === 'body.appeared') live = p.data?.owner?.player === owner;
    // State can authoritatively replace ownership without another appearance.
    // Revoke only; a matching state cannot reactivate an unannounced body.
    if (message.method === 'mc.state' && p.data?.owner && p.data.owner.player !== owner) live = false;
    if (!live) return;
    if (message.method === 'mc.heard') {
      if (p.data?.player !== owner || typeof p.data.text !== 'string' || !p.data.text.length) return;
      // Exact owner text, never a regex intent classifier or Factory command.
      emit('user.request', { intent: p.data.text });
    } else if (message.method === 'mc.stuck') {
      const payload = { reason: p.data?.reason, key: p.data?.task };
      if (validFsfSurprise(payload)) emit('world.surprise', payload);
    } else {
      if (message.method === 'body.gone') live = false;
      // Common CDDL excludes floats. Keep the original wire JSON as an opaque
      // string, not rounded coordinates or a pretend generic world-state schema.
      emit('world.observation', { state: { body, method: message.method,
        wire_seq: p.seq, wire_json: JSON.stringify(message) } });
    }
  };
  const disconnected = ({ server: from, generation: lost }) => {
    if (from === server && lost === generation) live = false;
  };
  connector.on('notification', notification);
  connector.on('transport-closed', disconnected);
  // Late helper selection may reuse only the exact authenticated route's
  // retained sequenced appearance, never synthesize authority from UI metadata.
  if (initialAppearance && initialAppearance.route === connector.routes.get(body)) notification(initialAppearance);
  return { close };
}
