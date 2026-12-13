// Timeline integration: Fast Loop feed -> Slow Loop prompt -> sidecar overview/SSE -> Flightdeck panel.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import vm from 'node:vm';
import { NativeProduct } from '../native-product.mjs';
import { EpisodicTimeline, TIMELINE_INSTRUCTION } from '../episodic-timeline.mjs';
import { Sidecar } from '../sidecar.mjs';
import { sidecarHTML, nativeSidecarHTML } from '../ui.mjs';

const corr = '1'.repeat(32), requestId = '2'.repeat(32);
const frame = (x, extra = {}) => ({ pos: { x: 10, y: 64, z: 10 }, owner: { player: 'p_owner', online: true, pos: { x, y: 64, z: 0 } },
  near: [], ...extra });

function fixture(t, timeline, reply = 'You walked east.', wrap = intent => 'PLANNER PROMPT: ' + intent) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done' } });
  const prompts = [];
  let emit;
  const host = { boot: async () => ({}), close() {}, trace: () => [],
    event: async (guest, event) => {
      if (guest === 'product' && event.kind === 'user.request') emit({ type: 'llm.complete', guest, request: {
        id: requestId, model: 'minecraft-planner', correlation_id: event.correlation_id, input: { prompt: wrap(event.payload.intent) } } });
      if (guest === 'product' && event.kind === 'model.result') emit({ type: 'face.say', guest, action: {
        id: '3'.repeat(32), correlation_id: event.correlation_id, args: { text: JSON.parse(event.payload.decision_json).reply } } });
      if (guest === 'face') emit({ type: 'speech.speak_chunk', guest, action: { id: '4'.repeat(32), correlation_id: event.correlation_id, args: event.payload } });
    } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', timeline,
    modelPort: { dispatch: async message => { prompts.push(message.payload.prompt);
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: { reply, action: null } } }; } },
    createHost: options => { emit = options.onOutput; return host; } });
  const notify = (method, data) => connector.emit('notification', { server: 'paper', message: { method, params: { body: 'h_pip', data } } });
  notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  t.after(() => product.close());
  return { product, notify, prompts };
}

test('Fast Loop ticks reach the timeline even while the Slow Loop is idle, and the planner prompt recalls them', async t => {
  const timeline = new EpisodicTimeline();
  const { product, notify, prompts } = fixture(t, timeline);
  notify('mc.state', frame(0));
  notify('mc.state', frame(12));
  await product.chat('What happened recently?', { correlation_id: corr });
  assert.equal(prompts.length, 1);
  const [prompt] = prompts;
  assert.ok(prompt.startsWith('PLANNER PROMPT: What happened recently?'), 'guest prompt is preserved verbatim');
  assert.match(prompt, /## Recent Timeline \(memory\/timeline\)/);
  assert.ok(prompt.includes(TIMELINE_INSTRUCTION));
  assert.match(prompt, /- \[0s ago\] You walked about 12 blocks east, from \(0, 64, 0\) to \(12, 64, 0\)\./);
  assert.doesNotMatch(prompt, /What happened recently\?”/, 'the in-flight question is not recalled as history');
  // Face drafts are not speech history until the adapter confirms shown text.
  assert.ok(!timeline.entries.some(e => e.data.role === 'self'));
  timeline.observeReply({ source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: 'Actual shown reply.' } } });
  await product.chat('And before that?', { correlation_id: '5'.repeat(32) });
  assert.match(prompts[1], /You told me: “What happened recently\?”/);
  assert.match(prompts[1], /I answered: “Actual shown reply\.”/);
  assert.doesNotMatch(prompts[1], /I answered: “You walked east\.”/);
});

test('a JSON planner prompt stays valid JSON and carries recent_timeline as a field', async t => {
  const timeline = new EpisodicTimeline();
  const { product, notify, prompts } = fixture(t, timeline, undefined, intent => JSON.stringify({ instruction: 'plan', owner_request: intent }));
  notify('mc.state', frame(0));
  notify('mc.state', frame(30));
  await product.chat('what was I doing?', { correlation_id: corr });
  const document = JSON.parse(prompts[0]);
  assert.equal(document.owner_request, 'what was I doing?');
  assert.equal(document.recent_timeline.memory, 'memory/timeline');
  assert.equal(document.recent_timeline.instruction, TIMELINE_INSTRUCTION);
  assert.deepEqual(document.recent_timeline.entries.map(e => e.category), ['move']);
  assert.match(document.recent_timeline.entries[0].text, /walked about 30 blocks east/);
  assert.equal(document.recent_timeline.entries.length, 1, 'the in-flight question is excluded');
});

test('foreign-owner ticks are not recorded and an empty timeline adds nothing to the prompt', async t => {
  const timeline = new EpisodicTimeline();
  const foreign = fixture(t, timeline);
  foreign.notify('mc.state', { ...frame(0), owner: { player: 'p_other', online: true, pos: { x: 0, y: 64, z: 0 } } });
  foreign.notify('mc.state', { ...frame(0), owner: { player: 'p_other', online: true, pos: { x: 50, y: 64, z: 0 } } });
  assert.equal(timeline.entries.length, 0);
  const { product, notify, prompts } = fixture(t, new EpisodicTimeline());
  notify('mc.state', frame(0));
  await product.chat('what happened?', { correlation_id: corr });
  assert.equal(prompts[0], 'PLANNER PROMPT: what happened?');
});

test('revoked actions do not permanently suppress future observations', async t => {
  const timeline = new EpisodicTimeline();
  const {product} = fixture(t,timeline);
  timeline.observeAction('action.start',{id:'pending',op:'mc.dig'});
  product.revoke();
  assert.equal(timeline.active.size,0);
  assert.equal(timeline.prev.size,0);
});

test('a throwing timeline never breaks custody or the planner turn', async t => {
  const broken = { observeState() { throw Error('boom'); }, observeChat() { throw Error('boom'); },
    observeAction() { throw Error('boom'); }, recall() { return []; }, close() {} };
  const { product, notify, prompts } = fixture(t, broken);
  notify('mc.state', frame(0));
  await product.chat('hello', { correlation_id: corr });
  assert.equal(prompts[0], 'PLANNER PROMPT: hello');
});

test('sidecar exposes memory/timeline in /api/overview snapshots and SSE without polluting recent events', () => {
  const sidecar = new Sidecar(), timeline = new EpisodicTimeline();
  timeline.observeChat('owner', 'dig here');
  const frames = [];
  sidecar.clients.add({ writableEnded: false, destroyed: false, write: value => { frames.push(value); return true; }, on() {}, once() {} });
  sidecar.emit('memory.timeline', { body: 'h_pip', ...timeline.snapshot() });
  sidecar.emit('coglet.status', {name:'memory/timeline',health:'running'});
  sidecar.emit('memory.update', {world:{available:true}});
  sidecar.emit('state.update', {status:{body:'h_pip'},state:{bodies:[]}});
  const view = sidecar.snapshot();
  assert.ok(view.coglets.some(c => c.name === 'memory/timeline' && c.title === 'Recent Timeline'));
  assert.equal(view.memory['memory/timeline'].h_pip.entries[0].text, 'You told me: “dig here”');
  assert.equal(view.recent_events.some(e => e.type === 'memory.timeline'), false);
  assert.ok(frames.some(f => f.includes('event: memory.timeline')));
});

test('aggregate Flightdeck timelines stay bounded across many helpers', () => {
  const sidecar=new Sidecar(), timeline=new EpisodicTimeline({limit:1000});
  for(let i=0;i<1000;i++) timeline.observeChat('owner','x'.repeat(140));
  for(let i=0;i<12;i++) sidecar.emit('memory.timeline',{body:'h_'+i,...timeline.snapshot()});
  const projected=sidecar.snapshot().memory['memory/timeline'];
  assert.equal(Object.keys(projected).length,8);
  assert.ok(Object.values(projected).every(s=>s.entries.length===100));
  assert.ok(Buffer.byteLength(JSON.stringify(sidecar.snapshot()))<1024*1024);
});

function panelHarness(page, overview) {
  const nodes = new Map(), copied = [];
  class Node {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.events = new Map();
      this.value = ''; this.style = { setProperty() {} }; this._text = ''; this.className = ''; this.hidden = false; }
    set id(v) { this._id = v; nodes.set(v, this); } get id() { return this._id; }
    setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k]; }
    addEventListener(type, fn) { this.events.set(type, [...(this.events.get(type) ?? []), fn]); }
    insertBefore(node, before) {
      node.remove(); this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node); node.parent = this;
    }
    append(...items) { for (const n of items) this.insertBefore(n, null); }
    remove() { if (!this.parent) return; this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    get firstChild() { return this.children[0] ?? null; }
    get nextSibling() { const s = this.parent?.children ?? []; return s[s.indexOf(this) + 1] ?? null; }
    replaceChildren(...items) { for (const c of [...this.children]) c.remove(); this._text = ''; this.append(...items); }
    set textContent(v) { for (const c of [...this.children]) c.remove(); this._text = String(v); }
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
    querySelectorAll() { return []; } focus() {} blur() {}
    fire(type) { return Promise.all((this.events.get(type) ?? []).map(fn => fn({ preventDefault() {} }))); }
  }
  for (const match of page.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Node(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(attr[1], attr[2]);
    node.hidden = /(?:^|\s)hidden(?:\s|$)/.test(match[2]);
    nodes.set(match[3], node);
  }
  nodes.get('memory-timeline').append(nodes.get('timeline-list'));
  nodes.get('voice-mode').value = 'off';
  const boot = new Node('script'); boot.textContent = JSON.stringify(overview); nodes.set('cm-boot-snapshot', boot);
  class EventSource { static CLOSED = 2; constructor() { this.readyState = 0; } addEventListener() {} close() {} }
  const context = { document: { activeElement: null, getElementById: id => nodes.get(id) ?? null, createElement: tag => new Node(tag),
      createElementNS: (_, tag) => new Node(tag), createTextNode: v => { const n = new Node('#text'); n.textContent = v; return n; }, addEventListener() {} },
    EventSource, AbortSignal, navigator: { clipboard: { writeText: async v => copied.push(v) } },
    window: { addEventListener() {}, AbortController, RTCPeerConnection: class {}, AudioContext: class {},
      navigator: { mediaDevices: { getUserMedia: () => new Promise(() => {}) } }, localStorage: { getItem: () => undefined, setItem() {} } },
    setTimeout: () => 1, clearTimeout() {}, setInterval() {}, fetch: async () => ({ ok: false, text: async () => '{}' }) };
  vm.runInNewContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], context, { timeout: 1000 });
  return { $: id => nodes.get(id), copied };
}

test('Flightdeck Memory panel renders narrative rows with zero raw JSON and copies JSON via the pill', async () => {
  const timeline = new EpisodicTimeline();
  timeline.observeChat('owner', 'come over to the clearing');
  timeline.observeAction('action.result', { id: 'a', op: 'mc.goto', args: { x: 1, y: 64, z: 2 }, receipt: { source: 'adapter', result: { status: 'done' } } });
  const snapshot = timeline.snapshot();
  const overview = { status: { body: 'h_pip', connected: true, mode: 'coglet' }, bodies: [{ body: 'h_pip', name: 'Pip' }], state: { bodies: [] },
    chat: [], recent_events: [], goals: [], tasks: [], coglets: [], memory: { 'memory/timeline': { h_pip: snapshot } } };
  for (const page of [sidecarHTML, nativeSidecarHTML]) {
    const h = panelHarness(page, overview);
    assert.match(h.$('memory-toggle').textContent, /^Memory ·/);
    assert.equal((page.match(/id="memory-toggle"/g) ?? []).length, 1);
    await h.$('memory-toggle').fire('click');
    assert.equal(h.$('memory-body').hidden, false);
    const rows = h.$('timeline-list').children;
    assert.equal(rows.length, 2);
    assert.match(rows[0].textContent, /I walked to \(1, 64, 2\)\./, 'newest first');
    assert.match(rows[1].textContent, /💬.*You told me: “come over to the clearing”/);
    assert.equal(h.$('timeline-list').textContent.includes('{'), false, 'no raw JSON on screen');
    assert.equal(h.$('timeline-list').textContent.includes('"'), false);
    await h.$('timeline-copy').fire('click');
    assert.deepEqual(JSON.parse(h.copied[0]).entries.map(e => e.category), ['chat', 'action']);
    assert.equal(h.$('timeline-status').textContent, 'Timeline JSON copied');
  }
});

test('Memory panel is empty-safe and appears in the rack toggles', async () => {
  const h = panelHarness(sidecarHTML, { status: { body: 'h_pip' }, bodies: [{ body: 'h_pip' }], state: { bodies: [] }, chat: [], recent_events: [], coglets: [] });
  await h.$('memory-toggle').fire('click');
  assert.equal(h.$('memory-body').hidden, false);
  assert.match(h.$('timeline-list').textContent, /Nothing observed yet/);
  assert.match(h.$('memory-toggle').textContent, /^Memory · 0 landmarks/);
});
