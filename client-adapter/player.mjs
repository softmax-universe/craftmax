import { createHmac, randomBytes } from 'node:crypto';
import { createBodyBridge } from './body-bridge.mjs';
import { createWireSession } from './session.mjs';
import { checkedSurvivalProfiles } from './survival-profiles.mjs';

// Process-local unlinkability, with stable identities across adapter sessions.
const salt = randomBytes(32);
const identity = (kind, uuid) => `${kind}_${createHmac('sha256', salt).update(`${kind}:${uuid}`).digest('hex')}`;
function checkedUuid(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('canonical player UUID required');
  }
  return value.toLowerCase();
}
const joinPlayer = async options => (await import('./native-owner.mjs')).joinNativeOwner(options);

/**
 * Own one spawned Minecraft actor; pass createSession directly to startEndpoint.
 * Connection is joinOwner's connection options. ownerUuid is an authenticated,
 * out-of-band link, never a username lookup. events is an upstream event log.
 * No Minecraft reconnect, replay, world reset, or default authorization policy.
 * The second argument is a narrow dependency seam for unit tests.
 */
export async function createPlayerLifecycle(options, dependencies = {}) {
  return makePlayer(options, dependencies);
}

async function makePlayer({ connection, ownerUuid, upstream, events, authorize, reply, dataClass = 'minor', survivalOps = [], survivalProfiles = [] },
  { joinOwner = joinPlayer, createBridge = createBodyBridge, createSession = createWireSession } = {}, reset) {
  const linkedUuid = checkedUuid(ownerUuid);
  if (!Array.isArray(survivalOps) || survivalOps.some(op => !['mc.eat', 'mc.torch', 'mc.sleep', 'mc.explore', 'mc.attack', 'mc.harvest', 'mc.till_sow', 'mc.craft', 'mc.smelt','mc.trade', 'mc.feed', 'mc.breed', 'mc.interact', 'mc.ignite'].includes(op))) throw new Error('unknown survival operation');
  survivalOps = [...new Set(survivalOps)];
  survivalProfiles = checkedSurvivalProfiles(survivalProfiles, survivalOps);
  if (!['minor', 'adult'].includes(dataClass)) throw new Error('invalid owner data class');
  if (!events || typeof authorize !== 'function') throw new Error('events and authorize required');
  const owner = Object.freeze({ player: identity('p', linkedUuid), data_class: dataClass });
  const actor = await joinOwner({ ...connection, createBot: upstream.createBot });
  const bot = actor.bot;
  let stopped = false, active = null, closing, fence, tail = Promise.resolve();
  const queue = fn => {
    const pending = tail.then(async () => {
      if (fence) throw fence;
      return fn();
    });
    tail = pending.catch(error => { fence ??= error; });
    return pending;
  };
  const available = () => {
    if (stopped || bot.health <= 0) throw new Error('player lifecycle closed');
  };
  const release = async () => {
    if (!active) return;
    const previous = active;
    await previous.close(); // A failed unwind permanently fences reuse.
    if (active === previous) active = null;
  };
  const ended = () => { lifecycle.close().catch(() => {}); };
  const lifecycle = {
    owner,
    bodyId: null,
    get closed() { return stopped; },
    createSession() {
      return queue(async () => {
        available();
        await release();
        available();
        const bridge = await createBridge(bot, upstream, {
          events, controls: { guiOpen: true },
          isOwnerUuid: uuid => typeof uuid === 'string' && uuid.toLowerCase() === linkedUuid,
        }, { protection: 'cogent-guard', survivalOps, survivalProfiles });
        try {
          available();
          const session = createSession({ bridge, bodyId: lifecycle.bodyId, name: '[AI] Player', owner, authorize, reply });
          let disposal;
          active = { ...session, get closed() { return session.closed; }, close() {
            if (!disposal) {
              try { disposal = Promise.resolve(session.close()); }
              catch (error) { disposal = Promise.reject(error); }
            }
            return disposal;
          } };
          return active;
        } catch (error) {
          await bridge.close();
          throw error;
        }
      });
    },
    close() {
      stopped = true; // Revoke admission before any await, including bridge creation.
      if (!closing) {
        // Cancel active work immediately, not behind a reset or factory callback.
        const cancellation = active?.close();
        closing = (async () => {
          try {
            const settled = await Promise.allSettled([tail, cancellation]);
            // release() can discover a session attached by the queued factory.
            // Neither earlier failure may bypass its full close/unwind.
            await release();
            const failed = settled.find(x => x.status === 'rejected');
            if (failed) throw failed.reason;
            if (fence) throw fence;
          } finally {
            bot.off('end', ended); bot.off('death', ended);
            actor.quit();
          }
        })();
      }
      return closing;
    },
  };
  try {
    lifecycle.bodyId = identity('h', checkedUuid(bot.player?.uuid));
    // Public metadata cannot be rewritten into raw identifiers by a caller.
    Object.defineProperty(lifecycle, 'bodyId', { value: lifecycle.bodyId, writable: false });
    Object.defineProperty(lifecycle, 'owner', { value: owner, writable: false });
    bot.on('end', ended); bot.on('death', ended);
    available();
    if (reset) lifecycle.reset = () => queue(async () => {
      available();
      await release();
      available();
      await reset(actor); // Disposable harness only; never a production capability.
      available();
    });
    return lifecycle;
  } catch (error) {
    await lifecycle.close();
    throw error;
  }
}

/** Explicit opt-in fixture hook; reset runs only after session input is released. */
export async function createDisposablePlayerFixture({ disposable, reset, ...options }, dependencies = {}) {
  if (disposable !== true || typeof reset !== 'function') throw new Error('explicit disposable fixture and reset hook required');
  return makePlayer(options, dependencies, reset);
}
