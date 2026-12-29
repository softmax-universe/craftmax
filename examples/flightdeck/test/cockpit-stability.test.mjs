import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { daemonHTML } from '../coglet-router.mjs';

// An offline DOM with the browser rules this test is about: detaching a node (also to move
// it) drops focus inside it, a new <details> starts closed, and rows have a height.
function browser() {
  const nodes = new Map(), requests = [], frames = [];
  const document = { activeElement: null };
  const contains = (root, node) => { for (let n = node; n; n = n.parentNode) if (n === root) return true; return false; };
  const height = el => el.tag === 'details' && el.open ? 80 : 20;
  const context = new Proxy({}, { get: () => () => {}, set: () => true });
  function element(tag = 'div') {
    let text = '', scrollTop = 0;
    const el = {
      tag, parentNode: null, children: [], attributes: {}, handlers: {}, style: { setProperty() {} },
      value: '', open: false, clientHeight: 100,
      addEventListener(type, callback) { this.handlers[type] = callback; },
      setAttribute(key, value) { this.attributes[key] = value; },
      getContext: () => context,
      focus() { document.activeElement = this; },
      remove() {
        if (!this.parentNode) return;
        if (contains(this, document.activeElement)) document.activeElement = null;
        this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
        this.parentNode = null;
      },
      insertBefore(child, before) {
        child.remove();
        this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
        child.parentNode = this;
      },
      append(...items) { for (const item of items) this.insertBefore(item, null); },
      replaceChildren(...items) { for (const child of [...this.children]) child.remove(); this.append(...items); },
      set textContent(value) { this.replaceChildren(); text = String(value); },
      get textContent() { return text + this.children.map(c => c.textContent).join(''); },
      get scrollHeight() { return this.children.reduce((sum, c) => sum + height(c), 0); },
      get scrollTop() { return scrollTop; },
      set scrollTop(value) { scrollTop = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); },
      getBoundingClientRect() {
        const parent = this.parentNode;
        if (!parent) return { top: 0, bottom: this.clientHeight };
        const before = parent.children.slice(0, parent.children.indexOf(this));
        const top = before.reduce((sum, c) => sum + height(c), 0) - parent.scrollTop;
        return { top, bottom: top + height(this) };
      }
    };
    return el;
  }
  const node = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  Object.assign(document, { getElementById: node, createElement: element,
    createTextNode: text => { const n = element('#text'); n.textContent = text; return n; } });
  let stream;
  class EventSource {
    constructor() { stream = this; this.listeners = {}; }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    close() {}
  }
  vm.runInNewContext(/<script>([\s\S]*)<\/script>/.exec(daemonHTML())[1], { document,
    window: { EventSource, crypto: { randomUUID }, addEventListener() {},
      requestAnimationFrame: callback => frames.push(callback), cancelAnimationFrame() {} },
    fetch: async (path, options) => {
      requests.push([path, JSON.parse(options.body)]);
      return { ok: true, json: async () => ({ ok: true }) };
    }
  });
  const emit = (type, value) => stream.listeners[type]?.({ data: JSON.stringify(value) });
  const flush = () => { while (frames.length) frames.shift()(); };
  let sequence = 0;
  const event = (type, data) => emit('event', { type, data, sequence: ++sequence });
  const state = (body, name, x = 0) => event('fabric.event',
    { method: 'mc.state', params: { body, data: { name, pos: { x, y: 64, z: 0 }, hp: 20 } } });
  const snapshot = (panels = {}, pid = 10) => emit('snapshot', { pid, sequence,
    panels: { memory: [], 'build-plan': [], spend: [], chat: [], ...panels },
    retention: { per_panel: 128, scope: 'daemon_process' } });
  const feed = node('chat-feed'), roster = node('roster-chips');
  const row = text => feed.children.find(c => c.textContent.includes(text));
  const chip = name => roster.children.find(c => c.textContent.startsWith(name));
  return { node, feed, roster, row, chip, document, requests, emit, flush, event, state, snapshot };
}

const act = x => ({ capability: 'minecraft.act', args: { op: 'mc.place', x, y: 64, z: 0 } });
const say = text => ({ capability: 'face.say', args: { text } });
const same = (actual, expected) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((item, i) => assert.ok(item === expected[i], `node ${i} was replaced`));
};

function cockpit() {
  const ui = browser();
  ui.snapshot();
  ui.state('h_pip', 'Pip');
  ui.state('h_dot', 'Dot');
  ui.event('action', say('hello'));
  ui.event('action', act(1));
  ui.flush();
  return ui;
}

// behavior: flightdeck.cockpit-stability
test('unrelated telemetry keeps the open receipt, the focused chip and unchanged chat nodes', async () => {
  const ui = cockpit();
  const rows = [...ui.feed.children], chips = [...ui.roster.children];
  const receipt = ui.row('(1,64,0)'), dot = ui.chip('Dot');
  receipt.open = true;
  dot.focus();
  for (let x = 1; x <= 5; x++) { ui.state('h_pip', 'Pip', x); ui.state('h_dot', 'Dot', x); ui.flush(); }
  ui.event('spend', { cost_usd: 0.25 });
  ui.flush();
  same(ui.feed.children, rows);
  same(ui.roster.children, chips);
  assert.equal(receipt.open, true);
  assert.ok(ui.document.activeElement === dot, 'focus stays on the chip');
  assert.match(dot.title, /\(5,64,0\)/);
  await dot.handlers.click();
  ui.flush();
  assert.deepEqual(ui.requests, [['/api/helper', { body: 'h_dot' }]]);
  assert.ok(ui.document.activeElement === dot);
  assert.equal(dot.attributes['aria-pressed'], 'true');
});

// behavior: flightdeck.cockpit-stability
test('new entries, filters and helper removal still update around retained nodes', () => {
  const ui = cockpit();
  const rows = [...ui.feed.children], receipt = ui.row('(1,64,0)'), dot = ui.chip('Dot');
  receipt.open = true;
  dot.focus();
  ui.event('action', say('second reply'));
  ui.event('action', act(2));
  ui.flush();
  same(ui.feed.children.slice(0, rows.length), rows);
  assert.equal(ui.feed.children.length, rows.length + 2);
  assert.ok(ui.row('second reply') && ui.row('(2,64,0)'));
  ui.node('filter-tools').handlers.click();
  ui.flush();
  assert.equal(ui.row('(1,64,0)'), undefined);
  assert.equal(ui.row('(2,64,0)'), undefined);
  assert.ok(ui.row('hello') === rows[0]);
  ui.node('filter-tools').handlers.click();
  ui.flush();
  assert.ok(ui.row('(1,64,0)') === receipt);
  assert.equal(receipt.open, true);
  ui.event('fabric.event', { method: 'body.gone', params: { body: 'h_pip' } });
  ui.flush();
  same(ui.roster.children, [dot]);
  assert.ok(ui.document.activeElement === dot);
  assert.deepEqual(ui.node('body-list').children.map(o => o.value), ['h_dot']);
});

// behavior: flightdeck.cockpit-stability
test('same-process snapshot keeps matching receipts and drops stale helpers and history', () => {
  const ui = browser();
  ui.snapshot();
  ui.state('h_pip', 'Pip');
  ui.event('build-plan', act(1));
  ui.event('action', say('not retained'));
  ui.flush();
  const receipt = ui.row('(1,64,0)');
  receipt.open = true;
  const panels = { 'build-plan': [{ type: 'build-plan', sequence: 2, data: act(1) }] };
  ui.snapshot(panels);
  ui.flush();
  same(ui.feed.children, [receipt]);
  assert.equal(receipt.open, true);
  same(ui.roster.children, []);
  assert.deepEqual(ui.node('body-list').children, []);
  // A replacement daemon may reuse sequence numbers: nothing carries over.
  ui.snapshot(panels, 11);
  ui.flush();
  assert.ok(ui.row('(1,64,0)') !== receipt);
  assert.equal(ui.row('(1,64,0)').open, false);
  ui.snapshot({}, 12);
  ui.flush();
  assert.match(ui.feed.textContent, /No formatted messages yet/);
});

// behavior: flightdeck.cockpit-stability
test('a reader above the bottom stays on the same entry while bounded history moves', () => {
  const ui = browser();
  ui.snapshot();
  for (let i = 1; i <= 80; i++) ui.event('action', say(`line ${i}.`));
  ui.flush();
  assert.equal(ui.feed.scrollTop, ui.feed.scrollHeight - ui.feed.clientHeight, 'follows the newest entry');
  ui.feed.scrollTop = 405;
  const reading = ui.row('line 21.'), top = reading.getBoundingClientRect().top;
  ui.event('action', say('line 81.'));
  ui.event('action', say('line 82.'));
  ui.flush();
  assert.equal(ui.feed.children.length, 80);
  assert.equal(ui.row('line 2.'), undefined);
  assert.ok(ui.row('line 82.'));
  assert.equal(reading.getBoundingClientRect().top, top);
  ui.feed.scrollTop = ui.feed.scrollHeight;
  ui.event('action', say('line 83.'));
  ui.flush();
  assert.equal(ui.feed.scrollTop, ui.feed.scrollHeight - ui.feed.clientHeight);
});
