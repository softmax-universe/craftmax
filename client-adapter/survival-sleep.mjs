// Fence the pinned body's mc.bed; Mineflayer owns sleep and wake mechanics.
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
const pause = () => new Promise(resolve => setTimeout(resolve, 20));
const same = (a, b) => a && b && ['x', 'y', 'z'].every(k => a[k] === b[k]);
const fail = (code, message) => { throw new PortError(code, message); };

// Install once, after createBody's stale-owner guards, on the native actor.
export function installSleepFence(bot, kernel) {
  if (kernel.sleepFenceInstalled) return;
  if (typeof bot.sleep !== 'function' || typeof bot.wake !== 'function' || typeof bot._client?.write !== 'function') fail('unsupported', 'native bed plugin required');
  const sleep = bot.sleep, write = bot._client.write, activateBlock = bot.activateBlock;
  if (typeof activateBlock !== 'function') fail('unsupported', 'native block activation required');
  // The pinned Mineflayer bed plugin does not await activateBlock. Consume its
  // rejection here, cancel ownership, and let the native sleep wait unwind;
  // otherwise a denied post-look packet becomes an unhandled rejection.
  bot.activateBlock = function (...args) {
    const gate = kernel.sleepExecution;
    if (!gate) return activateBlock.apply(this, args);
    gate.pendingActivations = (gate.pendingActivations ?? 0) + 1;
    return Promise.resolve().then(() => activateBlock.apply(this, args))
      .catch(error => { gate.cancel(error.code ?? 'execution_failed'); })
      .finally(() => { gate.pendingActivations--; });
  };
  bot.sleep = function (bed) {
    try { kernel.sleepExecution?.enter(bed); }
    catch (error) { return Promise.reject(error); }
    return sleep.call(this, bed);
  };
  bot._client.write = function (name, packet) {
    const gate = kernel.sleepExecution;
    if (gate) {
      // The pinned Mineflayer bed plugin still sends legacy numeric action2.
      // 1.21.8's authoritative protocol mapper names wake `stop_sleeping` (0);
      // numeric2 is not that command. Keep the native wake primitive, adapt only
      // its legacy field while this executor owns/relinquishes the sleeping pose.
      const command = bot.registry?.protocol?.play?.toServer?.types?.packet_entity_action?.[1]?.find(f => f.name === 'actionId')?.type;
      if (name === 'entity_action' && packet.entityId === bot.entity.id && packet.actionId === 2 && command?.[0] === 'mapper' && command[1]?.mappings?.['0'] === 'stop_sleeping') packet = { ...packet, actionId: 'stop_sleeping' };
      if (name === 'block_place') gate.send(packet);
      // There is no inventory, mining, item-use or traversal primitive in bed.
      const release = name === 'block_dig' && packet.status === 5 && same(packet.location, {x:0,y:0,z:0});
      if (!release && ['block_dig', 'use_item', 'use_item_on', 'window_click'].includes(name)) gate.deny();
    }
    return write.call(this, name, packet);
  };
  // The pinned bed act contains a navigation leg. This conservative profile
  // admits an already-reached bed only; never let that leg acquire movement.
  if (bot.pathfinder) for (const key of ['goto', 'setGoal']) {
    const original = bot.pathfinder[key];
    if (typeof original !== 'function') continue;
    bot.pathfinder[key] = function(goal,...args) {
      if (kernel.sleepExecution && goal && !goal.isEnd?.(bot.entity.position.floored())) {
        const error = new PortError('out_of_reach','sleep cannot navigate');
        if (key === 'goto') return Promise.reject(error);
        throw error;
      }
      return original.call(this,goal,...args);
    };
  }
  const controls = bot.setControlState;
  if (typeof controls === 'function') bot.setControlState = function(key,value) {
    if (kernel.sleepExecution && value && ['forward','back','left','right','jump','sprint'].includes(key)) {
      kernel.sleepExecution.cancel('out_of_reach'); return;
    }
    return controls.call(this,key,value);
  };
  kernel.sleepFenceInstalled = true;
}

// args = one already-perceived bed cell {x,y,z}; inspect is the bridge's
// synchronous inspectBlock. No search, pathfinding, placement or broken-bed repair.
// cancel(reason) is exposed on kernel.sleepExecution for lifecycle Stop/close;
// callers must await this run as well as port.stop before releasing actor ownership.
export async function runNativeSleep({ bot, kernel, port, id, args, options, inspect, mayBreak,
  now = () => performance.now(), poll = pause, cleanupMs = 2000 }) {
  if (!kernel.sleepFenceInstalled || !Number.isFinite(options?.expiresAt) || typeof options.validateEffect !== 'function' || typeof inspect !== 'function' || typeof mayBreak !== 'function' || !(cleanupMs > 0 && Number.isFinite(cleanupMs))) fail('unsupported', 'sleep fence, finite budgets and native policy required');
  if (kernel.fenced || kernel.sleepExecution || kernel.eatExecution || kernel.torchExecution) fail('busy', 'native actor is owned or fenced');
  if (!args || !['x', 'y', 'z'].every(k => Number.isSafeInteger(args[k]))) fail('invalid_request', 'one integer bed position required');
  const target = { x: args.x, y: args.y, z: args.z };
  const anchor = bot.entity.position.clone(), entity = bot.entity;
  let cancelled, submitted = false, entered = false, slept = false, woke = false;
  let started = false, settled = false, receipt, portError, partner, states, cleaning = false, disconnected = false;
  const live = () => {
    if (cancelled) fail(cancelled, 'sleep cancelled');
    if (now() >= options.expiresAt) fail('deadline', 'sleep deadline expired');
    if (kernel.fenced || disconnected || bot.entity !== entity || bot.health <= 0 || bot.interrupt_code || bot.currentWindow) fail('body_gone', 'sleep actor unavailable');
    if (!['overworld', 'minecraft:overworld'].includes(bot.game?.dimension)) fail('unsupported', 'beds only in overworld');
    if (!submitted && (bot.isSleeping || !entity.onGround || entity.position.distanceTo(anchor) > .05 || bot.heldItem || bot.getControlState?.('sneak'))) fail('unsupported', `sleep requires stationary awake actor with empty hand (sleep=${!!bot.isSleeping},ground=${!!entity.onGround},moved=${entity.position.distanceTo(anchor)>.05},held=${!!bot.heldItem},sneak=${!!bot.getControlState?.('sneak')})`);
  };
  const allowed = p => {
    live();
    const result = options.validateEffect({ ...p });
    if (result && typeof result.then === 'function') Promise.resolve(result).catch(() => {});
    live(); // Authorization may re-enter Stop, kill, or spend the deadline.
    if (result !== true) fail('not_in_claim', 'bed policy revoked');
  };
  const vector = p => new anchor.constructor(p.x, p.y, p.z);
  const perceived = p => {
    const v = inspect({ ...p });
    live();
    if (!v?.visible || !Number.isFinite(v.distance) || v.distance > (same(p,target) ? 2 : 3) || !Number.isFinite(v.eyeDistance) || v.eyeDistance > 4 || !/_bed$/.test(v.block)) fail('out_of_reach', 'both bed halves must be perceived within native reach');
  };
  const read = p => {
    const b = bot.blockAt(vector(p));
    if (!b || !/_bed$/.test(b.name) || !Number.isInteger(b.stateId) || typeof b.getProperties !== 'function') fail('target_changed', 'modern bed state required');
    const prop = b.getProperties();
    if (!['head', 'foot'].includes(prop.part) || !['north', 'south', 'east', 'west'].includes(prop.facing) || prop.occupied !== false) fail('target_changed', 'bed occupied or malformed');
    return { b, prop };
  };
  let checking = false;
  const check = () => {
    if (checking) fail('unsupported', 'reentrant bed interaction');
    checking = true;
    try {
    allowed(target); allowed(partner);
    perceived(target); perceived(partner);
    // Observation callbacks may revoke policy. Reauthorize both, then read only
    // synchronous native state before the actual outbound interaction.
    allowed(target); allowed(partner);
    const a = read(target), b = read(partner);
    if (a.b.stateId !== states[0] || b.b.stateId !== states[1] || a.b.name !== b.b.name || a.prop.facing !== b.prop.facing || a.prop.part === b.prop.part) fail('target_changed', 'bed pair changed');
    // The pinned placement ledger records the explicitly placed half, not the
    // vanilla-created partner. Recheck the same selected-bed custody rail as the
    // pinned bed act after all callbacks; both halves still need policy/integrity.
    if (mayBreak(bot, a.b) !== true) fail('target_changed', 'bed no-grief custody changed');
    // No caller callbacks after this point: authorization/custody hooks can
    // introduce an occluder without changing either bed half.
    if (typeof bot.world?.raycast !== 'function') fail('unsupported', 'native bed LOS required');
    for (const p of [target, partner]) {
      const eye = entity.position.offset(0, 1.62, 0), center = vector(p).offset(.5, .5, .5);
      const dx=center.x-eye.x, dy=center.y-eye.y, dz=center.z-eye.z, d=Math.hypot(dx,dy,dz);
      const hit=d>0?bot.world.raycast(eye,new anchor.constructor(dx/d,dy/d,dz/d),d):null;
      if (!bot.blockAt(eye) || entity.position.distanceTo(vector(p)) > (same(p,target)?2:3) || d>4 || (hit && !same(hit.position,p))) fail('out_of_reach', 'bed occluded after authorization');
    }
    live();
    } finally { checking = false; }
  };
  const deny = () => fail('cleanup_failed', 'sleep executor remains fenced');
  const gate = {
    cancel(reason = 'stopped') { cancelled ||= reason; },
    deny: () => fail('unsupported', 'sleep cannot modify blocks or inventory'),
    enter(bed) { check(); if (entered || !same(bed?.position, target)) fail('unsupported', 'unexpected bed invocation'); entered = true; },
    send(packet) {
      if (cleaning) fail('stopped', 'sleep is unwinding');
      check();
      if (!entered || submitted || !same(packet.location, target) || packet.direction !== 1 || packet.hand !== 0) fail('unsupported', 'unexpected bed interaction');
      submitted = true;
    }
  };
  // entitySleep/entityWake are the native entities plugin handlers, not body's
  // receipt or the generic locally-emittable sleep/wake convenience events.
  const onSleep = e => { if (submitted && e === entity) { slept = true; woke = false; } };
  const onWake = e => { if (slept && e === entity) woke = true; };
  const onMetadata = packet => {
    if (!submitted || !slept || packet.entityId !== entity.id) return;
    const keys = bot.registry?.entitiesByName?.player?.metadataKeys;
    const pose = packet.metadata?.find(m => keys?.[m.key] === 'pose');
    if (pose?.value === 0) {
      // Vanilla does not echo the manual wake animation to its own actor.
      // Mineflayer's animation-only wake projection can therefore stay stale.
      // Reconcile it only from an actual inbound own standing-pose update.
      woke = true; bot.isSleeping = false;
    }
  };
  const onEnd = () => { disconnected = true; cancelled ||= 'body_gone'; };
  let error;
  kernel.sleepExecution = gate;
  bot._client.on('entity_metadata',onMetadata);
  bot.on('entitySleep', onSleep); bot.on('entityWake', onWake); bot.on('end', onEnd);
  try {
    allowed(target); perceived(target);
    const first = read(target), offsets = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
    const [dx, dz] = offsets[first.prop.facing], sign = first.prop.part === 'foot' ? 1 : -1;
    partner = { x: target.x + sign * dx, y: target.y, z: target.z + sign * dz };
    allowed(partner); perceived(partner);
    states = [first.b.stateId, read(partner).b.stateId];
    check();
    Promise.resolve().then(() => { if (cleaning) fail('stopped', 'sleep cancelled before submission'); live(); started = true; return port.run(id, 'mc.bed', target, options); }).then(r => { receipt = r; settled = true; }, e => { portError = e; settled = true; });
    for (;;) {
      allowed(target); allowed(partner);
      if (settled) {
        if (portError) throw portError;
        if (receipt.status !== 'done' || receipt.cleanup !== 'released') break;
        if (submitted && slept && woke && !bot.isSleeping) break;
      }
      await poll();
    }
  } catch (e) { error = e; }
  finally {
    cleaning = true; // Every late lookAt continuation is denied from here on.
    const end = now() + cleanupMs;
    let stopSettled = !started || settled, stopError, wakeSent = false;
    if (started && !settled) {
      Promise.resolve().then(() => port.stop(cancelled === 'disconnected' ? 'disconnected' : 'stopped')).then(() => { stopSettled = true; }, e => { stopError = e; stopSettled = true; });
    }
    try {
      for (;;) {
        if (submitted && slept && !woke && bot.isSleeping && !wakeSent) {
          wakeSent = true;
          // Native wake is intentionally permitted after authority/deadline loss:
          // releasing our sleeping pose must not require renewed bed authority.
          Promise.resolve().then(() => bot.wake()).catch(e => { stopError = e; });
        }
        const released = !started || (settled && receipt?.cleanup === 'released' && !port.quarantined);
        const awake = !submitted || (slept && woke && !bot.isSleeping);
        if (released && stopSettled && !stopError && awake && !gate.pendingActivations) break;
        if (now() >= end) fail('cleanup_failed', `native wake or body unwind unconfirmed (released=${released},stopped=${stopSettled},stopError=${!!stopError},submitted=${submitted},slept=${slept},woke=${woke},sleeping=${!!bot.isSleeping},activation=${gate.pendingActivations??0})`);
        await poll();
      }
      kernel.sleepExecution = null;
    } catch (e) {
      kernel.fenced = true;
      kernel.sleepExecution = { enter: deny, send: deny, deny, cancel() {} };
      error = new PortError('cleanup_failed', e.message);
    } finally {
      bot._client.off('entity_metadata',onMetadata);
      bot.off('entitySleep', onSleep); bot.off('entityWake', onWake); bot.off('end', onEnd);
    }
  }
  if (error) throw error;
  if (receipt.status !== 'done') return { receipt };
  return { receipt, evidence: { slept: true, woke: true, bed: target } };
}
