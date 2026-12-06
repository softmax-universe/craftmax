// Compose one pinned place act; authority and evidence stay at native boundaries.
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
import { supportedComponents } from './components.mjs';
const same = (a, b) => a && b && ['x', 'y', 'z'].every(k => a[k] === b[k]);
const air = n => ['air', 'cave_air', 'void_air'].includes(n);
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

export function installTorchFence(bot, kernel) {
  const equip = bot.equip;
  bot.equip = function (item, destination) {
    const gate = kernel.torchExecution;
    if (gate) {
      try { gate.check(); item = gate.stack(); if (!item || destination !== 'hand') throw new PortError('unsupported', 'torch requires hotbar hand'); }
      catch (error) { return Promise.reject(error); }
    }
    return equip.call(this, item, destination);
  };
  const dig = bot.dig;
  bot.dig = function (...args) {
    if (kernel.torchExecution) return Promise.reject(new PortError('unsupported', 'torch cannot clear blocks'));
    return dig.apply(this, args);
  };
  const write = bot._client.write;
  bot._client.write = function (name, packet) {
    // Mineflayer's place path awaits lookAt before writing. Guard the actual
    // send, not merely placeBlock entry, including re-entrant policy callbacks.
    if (name === 'block_place' && kernel.torchExecution) kernel.torchExecution.send(packet);
    if (name === 'window_click' && kernel.torchExecution) {
      kernel.torchExecution.check();
      throw new PortError('unsupported', 'torch has no inventory-click authority');
    }
    return write.call(this, name, packet);
  };
}

export async function runNativeTorch({ bot, kernel, port, id, args, options, inspect,
  now = () => performance.now(), poll = pause }) {
  if (!Number.isFinite(options.expiresAt) || typeof options.validateEffect !== 'function') throw new PortError('unsupported', 'finite deadline and native policy required');
  if (kernel.torchExecution || kernel.eatExecution) throw new PortError('busy', 'survival executor owns input');
  const rejected = code => ({ receipt: { status: 'rejected', code, cleanup: 'released' } });
  const anchor = bot.entity.position.clone();
  const stack = () => bot.inventory.slots.slice(36, 45).find(s => s?.name === 'torch' && supportedComponents(s) && s.slot >= 36 && s.slot < 45 && bot.inventory.slots[s.slot] === s);
  const live = () => {
    if (now() >= options.expiresAt) throw new PortError('deadline', 'torch deadline expired');
    if (bot.health <= 0 || bot.interrupt_code || bot.currentWindow || !bot.entity.onGround || bot.entity.position.distanceTo(anchor) > .05) throw new PortError('body_gone', 'torch actor unavailable or moved');
  };
  const allowed = p => {
    live();
    const permitted = options.validateEffect({ ...p });
    live(); // Policy can spend the deadline or re-enter Stop, including on false.
    if (permitted !== true) throw new PortError('not_in_claim', 'torch policy revoked');
  };
  if (bot.currentWindow || bot.inventory.slots.slice(1, 5).some(Boolean)) return rejected('unsupported');
  if (!stack()) return rejected('unsupported'); // No uncancellable main-inventory clicks.
  if (!args.force && options.existing) {
    allowed(options.existing);
    const seen = inspect(options.existing);
    if (seen?.visible && ['torch', 'wall_torch'].includes(seen.block) && seen.distance <= 5) return { receipt: { status: 'done', cleanup: 'released' }, evidence: { placed: false } };
  }
  const f = anchor.floored();
  let target, floorStateId;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const p = { x: f.x + dx, y: f.y, z: f.z + dz };
    // Claim both the candidate and its supporting floor BEFORE inspecting them.
    allowed(p); allowed({ ...p, y: p.y - 1 });
    const v = inspect(p);
    if (v?.visible && air(v.block) && v.overlaps === false && v.grounded && v.supportFace === 'top' && v.distance <= 4 && v.eyeDistance <= 4.5) { target = p; floorStateId = v.floorStateId; break; }
  }
  if (!target) return rejected('blocked');
  let submitted = false, slot, count, nativeCount, nativeBlock = false, returned = false;
  const initial = bot.inventory.slots.map(s => s ? { name: s.name, count: s.count } : null);
  const shadow = structuredClone(initial);
  const check = () => {
    allowed(target); allowed({ ...target, y: target.y - 1 });
    if (!submitted) {
      const v = inspect(target);
      if (!v?.visible || !air(v.block) || v.overlaps !== false || v.supportFace !== 'top' || v.distance > 4 || v.eyeDistance > 4.5 || v.floorStateId !== floorStateId) throw new PortError('target_changed', 'torch target changed');
    }
    // inspect() runs an observation callback; it may re-enter cancellation.
    // Revalidate after it, then use synchronous native reads after policy returns.
    allowed(target); allowed({ ...target, y: target.y - 1 });
    const p = new anchor.constructor(target.x, target.y, target.z);
    if (bot.blockAt(p.offset(0, -1, 0))?.stateId !== floorStateId || (!submitted && !air(bot.blockAt(p)?.name))) throw new PortError('target_changed', 'torch floor or cell changed');
    if (!submitted) {
      if (typeof bot.world?.raycast !== 'function' || !bot.entities) throw new PortError('unsupported', 'native torch LOS and entity state required');
      const eye=bot.entity.position.offset(0,1.62,0), center=p.offset(.5,.5,.5), delta=center.minus(eye), d=delta.norm();
      const hit=d>0?bot.world.raycast(eye,delta.scaled(1/d),d):null;
      if (!bot.blockAt(eye) || d>4.5 || (hit && !same(hit.position,p))) throw new PortError('target_changed', 'torch target occluded');
      const overlaps=e=>{
        if (!e?.position || ['item','experience_orb'].includes(e.name)) return false;
        const q=e.position, half=(e.width??.6)/2, height=e.height??1.8;
        if (!['x','y','z'].every(k=>Number.isFinite(q[k])) || !Number.isFinite(half) || !Number.isFinite(height) || half<=0 || height<=0) return true;
        return q.x+half>p.x && q.x-half<p.x+1 && q.y+height>p.y && q.y<p.y+1 && q.z+half>p.z && q.z-half<p.z+1;
      };
      if (overlaps(bot.entity) || Object.values(bot.entities).some(overlaps)) throw new PortError('target_changed', 'torch target occupied');
    }
    live();
  };
  const inventory = p => {
    if (!submitted || p.windowId !== 0) return;
    const native = s => s?.itemCount > 0 ? { name: bot.registry.items[s.itemId]?.name, count: s.itemCount } : null;
    if (Array.isArray(p.items)) p.items.forEach((s, i) => { shadow[i] = native(s); });
    else if (Number.isInteger(p.slot)) shadow[p.slot] = native(p.item);
    const s = Array.isArray(p.items) ? p.items[slot] : p.slot === slot ? p.item : undefined;
    if (s === undefined) return;
    nativeCount = s?.itemCount > 0 ? (bot.registry.items[s.itemId]?.name === 'torch' ? s.itemCount : NaN) : 0;
  };
  const playerInventory = p => {
    if (p.slotId >= 0 && p.slotId <= 8) inventory({ windowId: 0, slot: p.slotId + 36, item: p.contents });
  };
  const change = p => {
    if (submitted && same(p.location, target)) nativeBlock = bot.registry.blocksByStateId[p.type]?.name === 'torch';
  };
  kernel.torchExecution = { check, stack, send(packet) {
    check();
    if (submitted || !same(packet.location, { ...target, y: target.y - 1 }) || packet.direction !== 1 || packet.hand !== 0 || bot.heldItem !== stack()) throw new PortError('unsupported', 'unexpected torch placement');
    slot = bot.heldItem.slot; count = bot.heldItem.count; submitted = true;
  } };
  bot._client.on('block_change', change); bot._client.on('set_slot', inventory);
  bot._client.on('window_items', inventory); bot._client.on('set_player_inventory', playerInventory);
  try {
    const receipt = await port.run(id, 'mc.place', { ...target, block: 'torch' }, options);
    returned = receipt.cleanup === 'released';
    if (receipt.status !== 'done' || !returned) return { receipt };
    for (;;) {
      check();
      if (submitted && nativeBlock && nativeCount === count - 1 && initial.every((s,i) => i === slot || JSON.stringify(s) === JSON.stringify(shadow[i]))) {
        const post = inspect(target);
        if (post?.visible && post.block === 'torch') return { receipt, evidence: { placed: true, pos: target } };
      }
      await poll();
    }
  } finally {
    if (port.quarantined || !returned || bot.currentWindow) {
      kernel.fenced = true;
      const deny = () => { throw new PortError('cleanup_failed', 'unreconciled torch executor'); };
      kernel.torchExecution = { check: deny, send: deny, stack: () => null };
    } else kernel.torchExecution = null;
    bot._client.off('block_change', change); bot._client.off('set_slot', inventory);
    bot._client.off('window_items', inventory); bot._client.off('set_player_inventory', playerInventory);
  }
}
