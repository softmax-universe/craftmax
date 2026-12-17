// @ts-check
// The owner client: a Mineflayer player that joins as a helper's owner and records what a player sees.
// Slice 0 needs it to join and to watch the allay; later slices add /helper commands, clicks and chat.
import mineflayer from 'mineflayer';
import {attachAuthMe} from './owner-authme.mjs';

export const MC_VERSION = '1.21.8';

/**
 * Join the server and resolve once spawned (and, with the opt-in `authme`, once AuthMe has
 * registered or logged the owner in; see owner-authme.mjs for the trusted-server contract).
 * @param {{host?: string, port: number, username?: string, signal?: AbortSignal, spawnTimeoutMs?: number, physicsEnabled?: boolean, viewDistance?: import('mineflayer').ViewDistance, endClientTicks?: boolean, authme?: boolean | {stateDir?: string, timeoutMs?: number}}} o
 */
export async function joinOwner({ host = '127.0.0.1', port, username = 'Owner', signal, spawnTimeoutMs = 60_000, physicsEnabled = true, viewDistance = 'far', endClientTicks = true, authme = false }) {
  signal?.throwIfAborted();
  const bot = mineflayer.createBot({ host, port, username, version: MC_VERSION, auth: 'offline', hideErrors: false, physicsEnabled, viewDistance });
  if (endClientTicks) {
    // Mineflayer 4.39 speaks 1.21.8 but omits its tick_end packet. ViaProxy
    // preserves that omission; 26.x servers (Paper and Fabric) reject a second position in the same
    // unfinished client tick. Frame actual movement (including teleport ACK
    // positions), never suppress physics or fabricate world observations.
    const write = bot._client.write.bind(bot._client);
    bot._client.write = (name, params) => {
      // 26.1 removed generic INTERACT. ViaBackwards deliberately drops mouse=0
      // (vanilla clients also send INTERACT_AT); Mineflayer sends only generic.
      // Supply the corresponding native point-use for a currently tracked target.
      // This changes input encoding only; server reach/protection still decide.
      if (name === 'use_entity' && params.mouse === 0) {
        const target = bot.entities?.[params.target];
        if (target && Number.isFinite(target.height)) {
          const hit = params.location ?? {x:0,y:target.height / 2,z:0};
          if ([hit.x,hit.y,hit.z].every(Number.isFinite))
            params = {...params,mouse:2,x:hit.x,y:hit.y,z:hit.z};
        }
      }
      const result = write(name, params);
      if (['position', 'position_look', 'look', 'flying'].includes(name)) write('tick_end', {});
      return result;
    };
  }
  // Retain errors after a disconnect too: protocol teardown can emit one after a failed spawn.
  const owner = new Owner(bot);
  const auth = authme ? attachAuthMe(bot, {host, port, username, signal, timeoutMs: spawnTimeoutMs, ...(authme === true ? {} : authme)}) : null;
  await new Promise(/** @param {(value?: void) => void} resolve */ (resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      settled = true; auth?.dispose();
      clearTimeout(t); signal?.removeEventListener('abort', aborted);
      bot.removeListener('spawn', spawned); bot.removeListener('kicked', kicked);
      bot.removeListener('error', failed); bot.removeListener('end', ended);
    };
    const failed = (error) => {
      cleanup();
      // Before login Mineflayer has not injected bot.quit yet. End the protocol client
      // and destroy the socket rather than waiting for its graceful-close deadline.
      // end() arms a graceful-close timer. After the protocol already emitted
      // end, no later end event remains to clear that timer.
      if (!bot._client.ended) bot.end('owner join failed');
      if (bot._client.socket) bot._client.socket.destroy();
      else /** @type {import('node:events').EventEmitter} */ (bot._client).once('connect', () => bot._client.socket?.destroy());
      reject(error);
    };
    // With AuthMe the join is only complete once authenticated; the auth handler owns end/kick from here.
    const spawned = () => {
      if (!auth) { cleanup(); resolve(); return; }
      auth.ready.then(() => { cleanup(); resolve(); }, () => {});
    };
    const kicked = (reason) => failed(new Error(`${username} kicked: ${JSON.stringify(reason)}`));
    const ended = () => failed(new Error(`${username} disconnected before spawn`));
    const aborted = () => failed(signal.reason);
    const t = setTimeout(() => failed(new Error(`${username} did not spawn within ${spawnTimeoutMs} ms`)), spawnTimeoutMs);
    bot.once('spawn', spawned); bot.once('kicked', kicked);
    bot.once('error', failed); bot.once('end', ended);
    auth?.ready.catch((error) => { if (!settled) failed(error); });
    signal?.addEventListener('abort', aborted, {once:true});
    if (signal?.aborted) aborted();
  });
  return owner;
}

export class Owner {
  constructor(bot) { this.bot = bot; this.lastError = null; bot.on('error', e => { this.lastError = e; }); }

  /** Entities of a kind the client knows about, e.g. 'allay' or 'item'. */
  entities(name) { return Object.values(this.bot.entities).filter((e) => e.name === name); }

  /** The client's view of an entity by server UUID, or null when it isn't tracked. */
  entityByUuid(uuid) { return Object.values(this.bot.entities).find((e) => e.uuid === uuid) ?? null; }

  /** The custom name the client was sent for an entity, as plain text, or null. */
  customName(entity) {
    try { return entity?.getCustomName?.()?.toString() ?? null; } catch { return null; }
  }

  /** The block name the client sees at integer coordinates. */
  blockAt(x, y, z) {
    const V = this.bot.entity.position.constructor; // mineflayer's Vec3
    return this.bot.blockAt(new V(x, y, z))?.name ?? null;
  }

  quit() { try { this.bot.quit(); } catch { /* already gone */ } }
}
