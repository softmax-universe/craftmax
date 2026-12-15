// Scripted player inputs only. The fixture/runtime supplies the exact menu.open
// descriptor; Minecraft does not expose the server's job IDs in item metadata.
import {checkSignal, validate} from './contract.mjs';

const text = value => typeof value === 'string' ? value : value?.value;
export class HelperUI {
  constructor({helper, entityUuid, menu, timeoutMs = 5000}) {
    if (!helper || !entityUuid || !menu || typeof menu.title !== 'string' || !Array.isArray(menu.items))
      throw new Error('explicit helper, entityUuid and menu descriptor required');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error('timeoutMs must be 1..30000');
    const slots = new Set();
    for (const item of menu.items) {
      if (!Number.isInteger(item.slot) || item.slot < 0 || item.slot > 25 || slots.has(item.slot)
          || typeof item.job !== 'string' || !item.job || typeof item.label !== 'string'
          || !/^minecraft:[a-z0-9_]+$/.test(item.icon)) throw new Error('invalid menu descriptor');
      slots.add(item.slot);
    }
    this.helper = helper; this.entityUuid = entityUuid;
    this.menu = structuredClone(menu); this.timeoutMs = timeoutMs;
    this.bound = null; this.busy = false;
  }
  invalidate() {
    this.release?.(); this.release = null; this.bound = null;
  }
  bind(bot, entity, window) {
    this.bound = {bot, entity, window, expiresAt: performance.now() + this.timeoutMs};
    const gone = e => { if (e === entity) this.invalidate(); };
    const changed = () => this.invalidate();
    const timer = setTimeout(changed, this.timeoutMs);
    for (const event of ['windowOpen','windowClose','end']) bot.on(event, changed);
    bot.on('entityGone', gone);
    this.release = () => {
      clearTimeout(timer);
      for (const event of ['windowOpen','windowClose','end']) bot.off(event, changed);
      bot.off('entityGone', gone);
    };
  }
  entity(owner) {
    const bot = owner.bot, e = owner.client.entityByUuid(this.entityUuid);
    if (!e || bot.entities[e.id] !== e || e.uuid !== this.entityUuid) throw new Error('helper entity absent or replaced');
    if (bot.entity.position.distanceTo(e.position) > 4) throw new Error('helper out of reach');
    return e;
  }
  matches(w) {
    if (!w || w.inventoryStart !== 27 || text(w.title) !== this.menu.title) return false;
    const expected = new Map(this.menu.items.map(i => [i.slot,i]));
    for (let slot = 0; slot < 27; slot++) {
      const item = w.slots[slot];
      if (slot === 26) { if (item?.name !== 'barrier' || text(item.customName) !== 'Stop') return false; }
      else if (expected.has(slot)) {
        const i = expected.get(slot);
        if (item?.name !== i.icon.slice(10) || text(item.customName) !== i.label) return false;
      } else if (item) return false;
    }
    return true;
  }
  async clickHelper(owner, a, {signal} = {}) {
    validate('clickHelper', a); checkSignal(signal);
    if (a.helper !== this.helper) throw new Error('foreign helper');
    if (this.busy) throw new Error('helper UI busy');
    this.invalidate();
    const bot = owner.bot, entity = this.entity(owner);
    if (bot.currentWindow) throw new Error('existing window must be closed');
    this.busy = true;
    try {
      return await this.wait(bot, signal, (done, fail, listen) => {
        let opened = null;
        const inspect = () => {
          if (opened && bot.currentWindow !== opened) return fail(new Error('menu replaced or closed'));
          if (opened && this.matches(opened)) {
            try { if (this.entity(owner) !== entity) throw new Error('helper replaced'); }
            catch (e) { fail(e); return; }
            if (done()) this.bind(bot, entity, opened);
          }
        };
        listen(bot, 'windowOpen', w => {
          if (opened) return fail(new Error('menu replaced'));
          opened = w; listen(w, 'updateSlot', inspect); inspect();
        });
        listen(bot, 'windowClose', () => fail(new Error('menu closed')));
        listen(bot, 'entityGone', e => { if (e === entity) fail(new Error('helper gone')); });
        Promise.resolve(bot.activateEntity(entity)).catch(fail);
      });
    } finally { this.busy = false; }
  }
  async chooseMenu(owner, a, {signal} = {}) {
    validate('chooseMenu', a); checkSignal(signal);
    if (this.busy) throw new Error('helper UI busy');
    const bound = this.bound; this.invalidate(); // single-use, including uncertain clicks
    const bot = owner.bot;
    if (!bound || performance.now() >= bound.expiresAt || bound.bot !== bot || bound.window !== bot.currentWindow
        || bound.entity !== this.entity(owner) || !this.matches(bound.window)) throw new Error('absent, stale or replaced menu');
    const choices = this.menu.items.filter(i => i.job === a.job);
    if (choices.length !== 1) throw new Error('menu job absent or ambiguous');
    this.busy = true;
    try {
      await this.wait(bot, signal, (done, fail) => {
        checkSignal(signal);
        Promise.resolve(bot.clickWindow(choices[0].slot, 0, 0)).then(done, fail);
      });
    } finally { this.busy = false; }
  }
  wait(bot, signal, start) {
    return new Promise((resolve, reject) => {
      const listeners = []; let settled = false;
      const expiresAt = performance.now() + this.timeoutMs;
      const listen = (emitter, event, fn) => {
        const guarded = (...args) => {
          if (settled) return;
          if (performance.now() >= expiresAt) { finish(new Error('helper UI timeout')); return; }
          fn(...args);
        };
        emitter.on(event, guarded); listeners.push([emitter,event,guarded]);
      };
      const finish = error => {
        if (settled) return false;
        if (!error && performance.now() >= expiresAt) error = new Error('helper UI timeout');
        settled = true;
        clearTimeout(timer); signal?.removeEventListener('abort', abort);
        for (const [e,n,f] of listeners) e.off(n,f);
        if (error) { this.invalidate(); reject(error); } else resolve();
        return !error;
      };
      const abort = () => finish(signal.reason ?? new Error('aborted'));
      const timer = setTimeout(() => finish(new Error('helper UI timeout')), this.timeoutMs);
      listen(bot, 'end', () => finish(new Error('owner disconnected')));
      listen(bot, 'error', finish);
      signal?.addEventListener('abort', abort, {once:true});
      if (signal?.aborted) { abort(); return; }
      try { start(() => finish(), finish, listen); } catch (error) { finish(error); }
    });
  }
}
