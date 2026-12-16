import { createHmac, randomBytes } from 'node:crypto';
import { createBodyBridge } from './body-bridge.mjs';
import { createWireSession } from './session.mjs';
import { checkedSurvivalProfiles } from './survival-profiles.mjs';
import { createSurvivalObserver } from './survival-observer.mjs';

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

async function makePlayer({ connection, ownerUuid, upstream, events, authorize, reply, dataClass = 'minor', secondView = null, survivalOps = [], survivalProfiles = [], deathRecovery = null },
  { joinOwner = joinPlayer, createBridge = createBodyBridge, createSession = createWireSession } = {}, reset) {
  const linkedUuid = checkedUuid(ownerUuid);
  if (!Array.isArray(survivalOps) || survivalOps.some(op => !['mc.eat', 'mc.torch', 'mc.sleep', 'mc.explore', 'mc.attack', 'mc.harvest', 'mc.till_sow', 'mc.craft', 'mc.smelt','mc.trade', 'mc.feed', 'mc.breed', 'mc.interact', 'mc.ignite'].includes(op))) throw new Error('unknown survival operation');
  survivalOps = [...new Set(survivalOps)];
  survivalProfiles = checkedSurvivalProfiles(survivalProfiles, survivalOps);
  if (!['minor', 'adult'].includes(dataClass)) throw new Error('invalid owner data class');
  if (!events || typeof authorize !== 'function') throw new Error('events and authorize required');
  if(deathRecovery!==null && (typeof deathRecovery.capture!=='function'||!Number.isInteger(deathRecovery.timeoutMs)||deathRecovery.timeoutMs<1000||deathRecovery.timeoutMs>60000))throw new Error('bounded death capture required');
  const owner = Object.freeze({ player: identity('p', linkedUuid), data_class: dataClass });
  const actor = await joinOwner({ ...connection, createBot: upstream.createBot });
  const bot = actor.bot;
  let stopped = false, active = null, closing, fence, tail = Promise.resolve();
  let nativeBridge=null,lastLive=null,recovering=false,deathWait=null,generation=0;
  const superseded=new Error('player session superseded by death');
  const custodyPackets=['set_slot','window_items','set_player_inventory'];
  const observeSurvival=createSurvivalObserver(bot,()=>nativeBridge,lifecycleBody);
  function lifecycleBody(){return lifecycle.bodyId;}
  const sample=()=>{
    if(!deathRecovery||recovering||stopped||bot.health<=0||!nativeBridge)return;
    try {lastLive=observeSurvival([],{custodyOnly:true});} catch {
      // Preserve an unresolved capture even when the custody read itself fails.
      lastLive={...lastLive,inventory:lastLive?.inventory??[],custody:{...lastLive?.custody,confirmed:false}};
    }
  };
  const queue = fn => {
    const pending = tail.then(async () => {
      if (fence) throw fence;
      return fn();
    });
    tail = pending.catch(error => { if(error!==superseded)fence ??= error; });
    return pending;
  };
  const available = epoch => {
    if(epoch!==undefined&&(epoch!==generation||recovering))throw superseded;
    if (stopped || bot.health <= 0) throw new Error('player lifecycle closed');
  };
  const release = async () => {
    if (!active) return;
    const previous = active;
    await previous.close(); // A failed unwind permanently fences reuse.
    if (active === previous) active = null;
  };
  const ended = () => { lifecycle.close().catch(() => {}); };
  const died=()=>{
    if(!deathRecovery)return ended();
    if(recovering||stopped||!lastLive)return ended();
    recovering=true;generation++;
    const snapshot=structuredClone(lastLive);lastLive=null;
    snapshot.pos=Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(bot.entity.position[k])]));
    const dimension=bot.game?.dimension;
    snapshot.dimension={overworld:'minecraft:overworld',the_nether:'minecraft:the_nether'}[dimension]??dimension;
    // Install the native spawn barrier synchronously, before awaiting unwind.
    let spawned,failed;
    const spawn=new Promise(resolve=>{spawned=resolve;});
    const expiry=new Promise((_,reject)=>{failed=reject;});expiry.catch(()=>{});
    const timer=setTimeout(()=>failed(new Error('native respawn deadline')),deathRecovery.timeoutMs);
    const onSpawn=()=>{if(bot.health>0)spawned();};
    bot.on('spawn',onSpawn);
    deathWait=()=>failed(new Error('death recovery closed'));
    // Recording has no effect authority and must survive a failed native unwind
    // or an already-fenced session factory. Never queue custody behind cleanup.
    const captured=Promise.resolve().then(()=>deathRecovery.capture(snapshot));
    captured.catch(()=>{});
    const cancellation=active?.close();
    queue(async()=>{
      try {
        await Promise.race([Promise.all([captured,cancellation]).then(async()=>{
          await release();nativeBridge=null;await spawn;
        }),expiry]);
        if(stopped)throw new Error('player lifecycle closed');
        recovering=false;
      } catch(e){fence??=e;ended();throw e;}
      finally{clearTimeout(timer);bot.off('spawn',onSpawn);deathWait=null;}
    }).catch(()=>{});
  };
  const lifecycle = {
    owner,
    bodyId: null,
    get closed() { return stopped; },
    observeSurvival(cells){return observeSurvival(cells);},
    createSession() {
      const epoch=generation;
      return queue(async () => {
        available(epoch);
        await release();
        available(epoch);
        const bridge = await createBridge(bot, upstream, {
          events, controls: { guiOpen: true },
          isOwnerUuid: uuid => typeof uuid === 'string' && uuid.toLowerCase() === linkedUuid,
        }, { protection: 'cogent-guard', ...(secondView === null ? {} : { secondView }), survivalOps, survivalProfiles });
        let session;
        try {
          available(epoch);
          nativeBridge=bridge;
          session = createSession({ bridge, bodyId: lifecycle.bodyId, name: '[AI] Player', owner, authorize, reply });
          available(epoch);
          let disposal;
          active = { ...session, get closed() { return session.closed; }, close() {
            if (!disposal) {
              try { disposal = Promise.resolve(session.close()); }
              catch (error) { disposal = Promise.reject(error); }
            }
            return disposal;
          } };
          sample();
          return active;
        } catch (error) {
          await (session?session.close():bridge.close());
          if(nativeBridge===bridge)nativeBridge=null;
          throw error;
        }
      });
    },
    close() {
      stopped = true; // Revoke admission before any await, including bridge creation.
      deathWait?.();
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
            bot.off('end', ended); bot.off('death', died);bot.off('physicsTick',sample);
            bot.inventory?.off?.('updateSlot',sample);
            for(const event of custodyPackets)bot._client?.off?.(event,sample);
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
    bot.on('end', ended); bot.on('death', died);
    if(deathRecovery){
      bot.on('physicsTick',sample);
      // Native slot events and post-handler packet reads close the gap between
      // ticks, including window_items cursor assignment after its slot events.
      bot.inventory?.on?.('updateSlot',sample);
      for(const event of custodyPackets)bot._client?.on?.(event,sample);
    }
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
