// Native evidence and effect-boundary policy for the pinned body's eat act.
// This module never consumes food itself and never treats a receipt as an effect.
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
import { supportedComponents } from './components.mjs';

export const SAFE_FOOD = new Set(['apple', 'bread', 'baked_potato', 'carrot', 'golden_carrot',
  'beetroot', 'melon_slice', 'sweet_berries', 'glow_berries', 'dried_kelp', 'cookie',
  'cooked_beef', 'cooked_chicken', 'cooked_mutton', 'cooked_porkchop', 'cooked_rabbit',
  'cooked_cod', 'cooked_salmon', 'pumpkin_pie']);

// Install once per native actor, after createBody installs its stale-owner guards.
// Keeping the gate in the actor kernel avoids stale wrappers on wire reconnect.
export function installEatFence(bot, kernel) {
  for (const key of ['equip', 'consume']) {
    const original = bot[key];
    if (typeof original !== 'function') throw new Error(`native ${key} required`);
    bot[key] = function (...args) {
      const gate = kernel.eatExecution;
      if (gate) {
        try { if (key === 'equip') args[0] = gate.food(); gate.check(key, args); }
        catch (error) { return Promise.reject(error); }
      }
      return original.apply(this, args);
    };
  }
}

export async function runNativeEat({ bot, kernel, port, id, args, options, validateEffect,
  now = () => performance.now(), poll = () => new Promise(resolve => setTimeout(resolve, 20)) }) {
  if (!Number.isFinite(options.expiresAt)) throw new PortError('invalid_request', 'finite eat deadline required');
  if (kernel.eatExecution) throw new PortError('busy', 'survival executor still owns input');
  if (typeof validateEffect !== 'function') throw new PortError('unsupported', 'native policy required');
  const hotbar = () => bot.inventory.slots.slice(36, 45);
  const safe = s => s && SAFE_FOOD.has(s.name) && supportedComponents(s);
  const item = args.item?.replace(/^minecraft:/, '') ?? hotbar().find(safe)?.name;
  const foodStack = () => hotbar().find(s => safe(s) && s.name === item && s.slot >= 36 && s.slot < 45 && bot.inventory.slots[s.slot] === s);
  if (!SAFE_FOOD.has(item)) return { receipt: { status: 'rejected', code: 'no_item', cleanup: 'released' } };
  if (bot.currentWindow) return { receipt: { status: 'rejected', code: 'unsupported', cleanup: 'released' } };
  // Native equip from main inventory performs delayed lexical clicks that the
  // pinned body's bot.clickWindow fence cannot guard. Admit hotbar selection
  // only; never hide inventory transfer authority inside eating.
  if (!foodStack()) return { receipt: { status: 'rejected', code: 'unsupported', cleanup: 'released' } };
  const before = bot.inventory.slots.slice(9, 45).map(s => s ? { name: s.name, count: s.count } : null);
  const count = slots => slots.reduce((n, s) => n + (s?.name === item ? s.count : 0), 0);
  const initialCount = count(before);
  let consumeCount, consumeSlot, food = bot.food, saturation = bot.foodSaturation;
  if (!initialCount) return { receipt: { status: 'rejected', code: 'no_item', cleanup: 'released' } };
  if (!Number.isFinite(food) || food >= 20) return { receipt: { status: 'rejected', code: 'already_satisfied', cleanup: 'released' } };
  const slots = structuredClone(before);
  let nativeInventory = false, physiology = false, consumed = false;
  const check = (key, a) => {
    if (now() >= options.expiresAt) throw new PortError('deadline', 'eat deadline expired');
    const permitted = validateEffect();
    // Policy is re-entrant: check liveness/deadline again after it returns.
    if (now() >= options.expiresAt) throw new PortError('deadline', 'eat deadline expired');
    if (bot.health <= 0 || bot.currentWindow || bot.interrupt_code) throw new PortError('body_gone', 'eat actor unavailable');
    if (permitted !== true) throw new PortError('not_in_claim', 'eat policy revoked');
    if (consumed && bot.usingHeldItem && (!safe(bot.heldItem) || bot.heldItem.name !== item)) throw new PortError('unsupported', 'held food changed during consumption');
    if (key === 'equip' && (!a[0] || a[0] !== foodStack() || a[1] !== 'hand')) throw new PortError('unsupported', 'unexpected eat equipment');
    if (key === 'consume') {
      if (consumed || bot.heldItem?.name !== item || !safe(bot.heldItem) || !hotbar().includes(bot.heldItem)) throw new PortError('unsupported', 'unexpected eat input');
      // Hotbar-only equip makes no optimistic inventory clicks. Read the live
      // selected stack after native trailing-window/player-inventory corrections.
      consumeSlot = bot.heldItem.slot; consumeCount = bot.heldItem.count;
      slots[consumeSlot - 9] = { name: item, count: consumeCount };
      nativeInventory = false; physiology = false;
      food = bot.food; saturation = bot.foodSaturation;
      consumed = true;
    }
  };
  const nativeStack = s => s?.itemCount > 0 ? { name: bot.registry.items[s.itemId]?.name, count: s.itemCount } : null;
  const inventory = p => {
    if (p.windowId !== 0) return;
    if (Array.isArray(p.items)) { for (let i = 9; i < 45; i++) slots[i - 9] = nativeStack(p.items[i]); nativeInventory ||= consumed; }
    else if (Number.isInteger(p.slot) && p.slot >= 9 && p.slot < 45) { slots[p.slot - 9] = nativeStack(p.item); nativeInventory ||= consumed && p.slot === consumeSlot; }
  };
  const health = p => {
    if (consumed && (p.food > food || (Number.isFinite(saturation) && p.foodSaturation > saturation))) physiology = true;
  };
  const playerInventory = p => {
    // Vanilla Inventory indices0..8 are hotbar; this is an inbound native packet.
    if (consumed && p.slotId >= 0 && p.slotId <= 8) inventory({ windowId: 0, slot: p.slotId + 36, item: p.contents });
  };
  kernel.eatExecution = { check, food: foodStack };
  bot._client.on('set_slot', inventory); bot._client.on('window_items', inventory); bot._client.on('update_health', health); bot._client.on('set_player_inventory', playerInventory);
  try {
    check();
    const receipt = await port.run(id, 'mc.eat', { item }, options);
    if (receipt.status !== 'done' || receipt.cleanup !== 'released') return { receipt };
    for (;;) {
      check();
      const selected = slots[consumeSlot - 9];
      const delta = consumeCount - (selected?.name === item ? selected.count : 0);
      if (selected && selected.name !== item) return { receipt: { status: 'failed', code: 'interrupted', cleanup: 'released' } };
      if (nativeInventory && physiology && consumed && delta === 1) return { receipt, evidence: { item: `minecraft:${item}`, count: 1 } };
      // More than one bite, unrelated slot changes, and local predictions cannot
      // establish this operation's effect. Never retry an uncertain consumption.
      if (delta > 1) return { receipt: { status: 'failed', code: 'interrupted', cleanup: 'released' } };
      await poll();
    }
  } finally {
    kernel.eatExecution = null;
    bot._client.off('set_slot', inventory); bot._client.off('window_items', inventory); bot._client.off('update_health', health); bot._client.off('set_player_inventory', playerInventory);
  }
}
