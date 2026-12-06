import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { installEatFence, runNativeEat } from '../../client-adapter/survival-eat.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';

function fixture() {
  const kernel = {}, wire = new EventEmitter();
  let t = 0, allowed = true, bites = 0;
  const bot = { _client: wire, food: 10, foodSaturation: 0, health: 20,
    inventory: { slots: Array(46).fill(null), items() { return this.slots.filter(Boolean); } },
    registry: { items: { 1: { name: 'bread' } } },
    async equip(item) { bot.heldItem = item; }, async consume() { bites++; },
  };
  bot.inventory.slots[36] = { name: 'bread', count: 3, slot: 36 };
  installEatFence(bot, kernel);
  const port = { async run(id, op, args) {
    assert.equal(op, 'mc.eat'); assert.equal(args.item, 'bread');
    await bot.equip(bot.inventory.slots[36], 'hand'); await bot.consume();
    return { status: 'done', cleanup: 'released' };
  } };
  const ctx = { bot, kernel, port, id: 'eat', args: {}, options: { expiresAt: 100 }, now: () => t,
    validateEffect: () => allowed, poll: async () => { t += 20; } };
  return { bot, kernel, wire, port, ctx, get bites() { return bites; },
    set allowed(v) { allowed = v; }, set t(v) { t = v; },
    inventory(count = 2, windowId = 0) { wire.emit('set_slot', { windowId, slot: 36, item: { itemId: 1, itemCount: count } }); },
    health() { wire.emit('update_health', { food: 15, foodSaturation: 3, health: 20 }); },
    clean() { assert.equal(kernel.eatExecution, null); for (const n of ['set_slot', 'window_items', 'update_health', 'set_player_inventory']) assert.equal(wire.listenerCount(n), 0); },
  };
}

test('native eat needs inbound consumption AND physiology, not receipts or predictions', async () => {
  for (const evidence of ['none', 'local', 'inventory', 'health', 'both', 'window', 'foreign', 'early', 'excess']) {
    const f = fixture();
    if (evidence === 'early') { const run = f.port.run; f.port.run = async (...a) => { f.inventory(); f.health(); return run(...a); }; }
    let polls = 0;
    f.ctx.poll = async () => {
      if (++polls > 1) { f.t = 100; return; }
      f.t = 80;
      if (evidence === 'local') { f.bot.inventory.slots[36].count = 2; f.bot.food = 15; }
      if (['inventory', 'both'].includes(evidence)) f.inventory();
      if (['health', 'both', 'window', 'foreign', 'excess'].includes(evidence)) f.health();
      if (evidence === 'foreign') f.inventory(2, 1);
      if (evidence === 'excess') f.inventory(1);
      if (evidence === 'window') {
        const items = Array(46).fill(null); items[36] = { itemId: 1, itemCount: 2 };
        f.wire.emit('window_items', { windowId: 0, items });
      }
      f.ctx.poll = async () => { f.t = 100; };
    };
    if (['both', 'window'].includes(evidence)) assert.deepEqual((await runNativeEat(f.ctx)).evidence, { item: 'minecraft:bread', count: 1 });
    else if (evidence === 'excess') assert.equal((await runNativeEat(f.ctx)).receipt.status, 'failed');
    else await assert.rejects(runNativeEat(f.ctx), { code: 'deadline' });
    assert.equal(f.bites, 1); f.clean();
  }
});

test('post-equip policy, deadline, death, window and cancellation fence consume', async () => {
  for (const reason of ['policy', 'deadline', 'dead', 'window', 'interrupt']) {
    const f = fixture(), equip = f.bot.equip;
    f.bot.equip = async (...a) => { await equip(...a);
      if (reason === 'policy') f.allowed = false;
      if (reason === 'deadline') f.t = 100;
      if (reason === 'dead') f.bot.health = 0;
      if (reason === 'window') f.bot.currentWindow = {};
      if (reason === 'interrupt') f.bot.interrupt_code = true;
    };
    await assert.rejects(runNativeEat(f.ctx), { code: reason === 'policy' ? 'not_in_claim' : reason === 'deadline' ? 'deadline' : 'body_gone' });
    assert.equal(f.bites, 0); f.clean();
  }
});

test('eat false policy after deadline or Stop preserves terminal cause',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    const f=fixture();f.ctx.validateEffect=()=>{
      if(mode==='deadline')f.t=100;
      if(mode==='stop')f.bot.interrupt_code='stopped';
      return false;
    };
    await assert.rejects(runNativeEat(f.ctx),e=>e.code===({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.bites,0);f.clean();
  }
});
test('unsafe/absent food, full hunger and open windows refuse without input', async () => {
  for (const state of ['unsafe', 'absent', 'full', 'window']) {
    const f = fixture();
    if (state === 'unsafe') f.ctx.args.item = 'minecraft:pufferfish';
    if (state === 'absent') f.bot.inventory.slots[36] = null;
    if (state === 'full') f.bot.food = 20;
    if (state === 'window') f.bot.currentWindow = {};
    assert.equal((await runNativeEat(f.ctx)).receipt.status, 'rejected'); assert.equal(f.bites, 0);
  }
});

test('only an opted-in executable bridge advertises eat; absent gating does not observe', async () => {
  for (const enabled of [false, true]) {
    let calls = 0, seq = 0;
    const bridge = { survivalOps: enabled ? ['mc.eat'] : [], port: { quarantined: false },
      observe: () => ({ connected: true, sessionId: 's', sequence: ++seq,
        own: { pos: { x: 0, y: 64, z: 0 }, hp: 20 }, gui: { type: 'player_inventory' }, inventory: [], near: [], view: [], entities: [] }),
      async runEat(id, args, opts) { calls++; assert.equal(opts.validateEffect(), true); return { receipt: { status: 'done', cleanup: 'released' }, evidence: { item: 'minecraft:bread', count: 1 } }; },
      async close() {},
    };
    const s = createWireSession({ bridge, bodyId: 'h_eat', name: '[AI] Eat', owner: { player: 'p_owner', data_class: 'minor' }, authorize: () => true });
    const events = []; s.announce((m, p) => events.push(p));
    assert.equal(events[0].data.capabilities.ops.includes('mc.eat'), enabled);
    const r = await s.act({ jsonrpc: '2.0', id: 'eat', method: 'mc.eat', params: { body: 'h_eat', args: {}, deadline_s: 1 } });
    assert.equal(r.code, enabled ? 'eaten' : 'unsupported'); assert.equal(calls, enabled ? 1 : 0);
    await s.close();
  }
});

test('component-modified food and main-inventory-only food never acquire input', async () => {
  for (const where of ['main', 'components', 'removed', 'nbt']) {
    const f = fixture();
    if (where === 'main') { f.bot.inventory.slots[9] = { name: 'bread', count: 3, slot: 9 }; f.bot.inventory.slots[36] = null; }
    if (where === 'components') f.bot.inventory.slots[36].components = [{ type: 'consumable', data: { effects: ['poison'] } }];
    if (where === 'removed') f.bot.inventory.slots[36].removedComponents = ['food'];
    if (where === 'nbt') f.bot.inventory.slots[36].nbt = { poison: true };
    f.ctx.args.item = 'minecraft:bread';
    assert.equal((await runNativeEat(f.ctx)).receipt.code, 'unsupported');
    assert.equal(f.bites, 0); assert.equal(f.kernel.eatExecution, undefined);
  }
});

test('same-name main inventory source is replaced by safe hotbar selection; no transfer', async () => {
  const f = fixture();
  f.bot.inventory.slots[9] = { name: 'bread', count: 3, slot: 9 };
  f.port.run = async () => {
    await f.bot.equip(f.bot.inventory.slots[9], 'hand');
    assert.equal(f.bot.heldItem, f.bot.inventory.slots[36]);
    await f.bot.consume(); f.inventory(); f.health();
    return { status: 'done', cleanup: 'released' };
  };
  assert.equal((await runNativeEat(f.ctx)).evidence.count, 1); f.clean();
});

test('held components swapped during equip are revalidated before consume', async () => {
  const f = fixture(), equip = f.bot.equip;
  f.bot.equip = async (...a) => { await equip(...a); f.bot.heldItem.components = [{ type: 'consumable', data: {} }]; };
  await assert.rejects(runNativeEat(f.ctx), { code: 'unsupported' });
  assert.equal(f.bites, 0); f.clean();
});

test('inventory corrections before consume update the baseline without becoming consumption evidence', async () => {
  const f = fixture(), equip = f.bot.equip;
  f.bot.equip = async (...a) => { await equip(...a); f.bot.inventory.slots[36].count = 2; f.inventory(2); };
  f.port.run = async () => {
    await f.bot.equip(f.bot.inventory.slots[36], 'hand'); await f.bot.consume();
    f.inventory(1); f.health();
    return { status: 'done', cleanup: 'released' };
  };
  assert.equal((await runNativeEat(f.ctx)).evidence.count, 1); f.clean();
});

test('unrelated same-name stack loss plus healing cannot prove the selected food was eaten', async () => {
  const f = fixture(); f.bot.inventory.slots[9] = { name: 'bread', count: 1, slot: 9 };
  f.port.run = async () => {
    await f.bot.equip(f.bot.inventory.slots[36], 'hand'); await f.bot.consume();
    f.wire.emit('set_slot', { windowId: 0, slot: 9, item: null });
    f.wire.emit('update_health', { food: 10, foodSaturation: 0, health: 21 });
    return { status: 'done', cleanup: 'released' };
  };
  await assert.rejects(runNativeEat(f.ctx), { code: 'deadline' }); f.clean();
});

test('selected-slot player-inventory packets prove a bite after native pre-consume corrections', async () => {
  const f = fixture(), equip = f.bot.equip;
  f.bot.equip = async (...a) => { await equip(...a); f.bot.inventory.slots[36].count = 2; };
  f.port.run = async () => {
    await f.bot.equip(f.bot.inventory.slots[36], 'hand'); await f.bot.consume();
    f.wire.emit('set_player_inventory', { slotId: 0, contents: { itemId: 1, itemCount: 1 } }); f.health();
    return { status: 'done', cleanup: 'released' };
  };
  assert.equal((await runNativeEat(f.ctx)).evidence.count, 1); f.clean();
});
