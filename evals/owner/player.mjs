// Reuse slice 0's pinned Mineflayer and connection/observation client; no second bot implementation.
import {joinOwner} from 'craftmax-driver/src/owner.mjs';
import {once} from 'node:events';
import {HelperUI} from './helper-ui.mjs';
import {setTimeout as sleep} from 'node:timers/promises';
import {position, validate, checkSignal, inventoryView} from './contract.mjs';

export class PlayerOwner {
  constructor(connection, {helperUI} = {}) {
    this.connection = connection;
    this.helperUI = helperUI && !(helperUI.clickHelper || helperUI.chooseMenu) ? new HelperUI(helperUI) : helperUI;
    this.client = null; this.whispers = []; this.region = null;
  }
  get bot() { if (!this.client) throw new Error('owner offline'); return this.client.bot; }
  async logOn(a = {}, {signal} = {}) {
    validate('logOn', a); checkSignal(signal);
    if (this.client) return;
    if (this.connecting) return this.connecting;
    const pending = new AbortController(); this.pending = pending;
    const combined = signal ? AbortSignal.any([signal,pending.signal]) : pending.signal;
    this.connecting = joinOwner({...this.connection,signal:combined});
    let client;
    try { client = await this.connecting; }
    finally { this.connecting = null; this.pending = null; }
    if (combined.aborted) { client.quit(); checkSignal(combined); }
    this.client = client;
    client.bot.on('whisper', (from, message) => {
      this.whispers.push({from, text:message}); if (this.whispers.length > 1000) this.whispers.shift();
    });
    client.bot.once('end', () => { if (this.client === client) this.client = null; });
  }
  async logOff(a = {}) {
    validate('logOff', a);
    this.helperUI?.invalidate?.();
    this.pending?.abort(new Error('owner logged off during connection'));
    await this.connecting?.catch(()=>{});
    if (!this.client) return;
    const bot = this.bot; this.client = null;
    const ended = once(bot, 'end'); bot.quit(); await ended;
  }
  async say(a) { validate('say', a); this.bot.chat(a.text); }
  async whisper(a) { validate('whisper', a); this.bot.whisper(a.to, a.text); }
  vector(p) { const V = this.bot.entity.position.constructor; return new V(p.x,p.y,p.z); }
  async lookAt(a) { validate('lookAt', a); await this.bot.lookAt(this.vector(a), true); }
  async walkTo(a, {signal} = {}) {
    validate('walkTo', a);
    const bot = this.bot;
    if (bot.physicsEnabled === false) throw new Error('walkTo requires owner physics');
    // Deliberately bounded direct walking for cleared demo plots, not a new pathfinder.
    // Obstacles fail at the runner deadline; never teleport an owner to fake movement.
    try {
      while (true) {
        checkSignal(signal);
        const p = bot.entity.position;
        if (Math.hypot(p.x-a.x,p.z-a.z) <= 0.6 && Math.abs(p.y-a.y) <= 1) return;
        await bot.lookAt(this.vector({x:a.x,y:p.y+bot.entity.height,z:a.z}), true);
        checkSignal(signal);
        bot.setControlState('forward', true);
        await sleep(50, undefined, {signal});
      }
    } finally { bot.clearControlStates(); }
  }
  async markRegion(a, {signal} = {}) {
    validate('markRegion', a); const bot = this.bot;
    const stick = bot.inventory.items().find(i => i.name === 'stick');
    if (!stick) throw new Error('markRegion requires a stick (fixture must supply it)');
    await bot.equip(stick, 'hand');
    for (const corner of [a.from,a.to]) {
      checkSignal(signal);
      const block = bot.blockAt(this.vector(corner));
      if (!block || block.name === 'air') throw new Error('region corner must be a visible solid block');
      if (bot.entity.position.distanceTo(block.position) > 5) throw new Error('region corner out of reach');
      await bot.lookAt(block.position.offset(0.5,0.5,0.5), true);
      checkSignal(signal);
      await bot.activateBlock(block);
    }
    // Stand-in only: records two real stick interactions, NOT an adapter claim/region event.
    checkSignal(signal);
    this.region = {from:position(a.from),to:position(a.to)};
  }
  async stock(a, {signal} = {}) {
    validate('stock', a); checkSignal(signal);
    const bot = this.bot, block = bot.blockAt(this.vector(a.at));
    if (!block || bot.entity.position.distanceTo(block.position) > 5) throw new Error('container out of reach');
    const item = bot.registry.itemsByName[a.item];
    if (!item) throw new Error(`unknown item ${a.item}`);
    const container = await bot.openContainer(block);
    if (signal?.aborted) { container.close(); checkSignal(signal); }
    const close = () => container.close();
    signal?.addEventListener('abort', close, {once:true});
    try { checkSignal(signal); await container.deposit(item.id, null, a.count); }
    finally { signal?.removeEventListener('abort', close); container.close(); }
  }
  async clickHelper(a, options) {
    validate('clickHelper', a);
    if (!this.helperUI?.clickHelper) throw new Error('clickHelper requires explicit helperUI configuration');
    return this.helperUI.clickHelper(this, a, options);
  }
  async chooseMenu(a, options) {
    validate('chooseMenu', a);
    if (!this.helperUI?.chooseMenu) throw new Error('chooseMenu requires explicit helperUI configuration');
    return this.helperUI.chooseMenu(this, a, options);
  }
  async observe({blocks = []} = {}) {
    const bot = this.client?.bot;
    return {online:!!bot, position:bot ? position(bot.entity.position) : null, region:structuredClone(this.region),
      whispers:structuredClone(this.whispers), inventory:bot ? inventoryView(bot.inventory.items()) : [],
      blocks:Object.fromEntries(blocks.map(p => [Object.values(position(p)).join(','), bot ? this.client.blockAt(p.x,p.y,p.z) : null]))};
  }
}
