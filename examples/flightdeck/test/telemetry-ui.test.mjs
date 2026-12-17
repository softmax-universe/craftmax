import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { daemonHTML } from '../coglet-router.mjs';

function makeDomNode(tag = 'div') {
  const calls = [], handlers = {}, attrs = {};
  const context = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]), set: () => true });
  const children = [];
  let rawText = '';
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    value: '',
    width: 900,
    height: 420,
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    calls,
    handlers,
    children,
    get textContent() {
      return children.length ? children.map(c => c.textContent ?? '').join('') : rawText;
    },
    set textContent(v) {
      children.length = 0;
      rawText = String(v ?? '');
    },
    append(...items) {
      for (const it of items) {
        children.push(typeof it === 'string' ? { textContent: it } : it);
      }
    },
    replaceChildren(...items) {
      children.length = 0;
      rawText = '';
      el.append(...items);
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k]; },
    getContext: () => context,
    setPointerCapture() {},
    addEventListener(type, callback) { handlers[type] = callback; },
  };
  return el;
}

function browser({ withRaf = false } = {}) {
  const nodes = new Map(), spoken = [], requests = [], rafQueue = [];
  let nextRaf = 1;
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, makeDomNode('div'));
    return nodes.get(id);
  };
  let stream;
  class EventSource {
    constructor() { stream = this; this.listeners = {}; }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    emit(type, value) { this.listeners[type]?.({ data: JSON.stringify(value) }); }
    close() {}
  }
  const win = { EventSource, crypto: { randomUUID }, addEventListener() {} };
  if (withRaf) {
    win.requestAnimationFrame = fn => { const id = nextRaf++; rafQueue.push({ id, fn }); return id; };
    win.cancelAnimationFrame = id => { const i = rafQueue.findIndex(x => x.id === id); if (i >= 0) rafQueue.splice(i, 1); };
  }
  const doc = {
    getElementById: node,
    ...(withRaf ? {
      createElement: tag => makeDomNode(tag),
      createTextNode: txt => ({ textContent: String(txt ?? '') }),
    } : {}),
  };
  const html = daemonHTML(() => ({ start() {}, stop() {}, cancel() {}, reply(value) { spoken.push(value); } }));
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const deck = vm.runInNewContext(script, {
    spoken, window: win, document: doc,
    fetch: (...args) => { requests.push(args); throw Error('No telemetry requests allowed'); }
  });
  const flushRaf = () => {
    while (rafQueue.length) {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.fn();
    }
  };
  const event = (type, data, sequence) => stream.emit('event', { type, data, sequence });
  const snapshot = (sequence, panels = {}, pid = 10) => stream.emit('snapshot', {
    revision: 'fixture', pid, mode: 'resident', sequence,
    panels: { memory: [], 'build-plan': [], spend: [], chat: [], ...panels },
    retention: { per_panel: 128, scope: 'daemon_process' }
  });
  return { node, stream, event, snapshot, spoken, requests, deck, flushRaf };
}

test('served UI paints bounded spatial cubes, rotates and zooms without commands', () => {
  const ui = browser(), canvas = ui.node('build-canvas');
  const voxels = Array.from({ length: 4100 }, (_, index) => ({ x: index % 16, y: Math.floor(index / 256), z: Math.floor(index / 16) % 16, state: 'planned' }));
  ui.event('build-plan', { voxels }, 1);
  assert.match(ui.node('build-summary').textContent, /4096\/4100.*not world completion/);
  assert.equal(canvas.calls.filter(([name]) => name === 'fill').length, 4096 * 5);
  const first = canvas.calls.find(([name]) => name === 'moveTo');
  canvas.calls.length = 0;
  canvas.handlers.pointerdown({ clientX: 0, clientY: 0, pointerId: 1 });
  canvas.handlers.pointermove({ clientX: 45, clientY: 20 });
  assert.notDeepEqual(canvas.calls.find(([name]) => name === 'moveTo'), first);
  canvas.handlers.pointerup(); canvas.calls.length = 0;
  canvas.handlers.wheel({ deltaY: -1, preventDefault() {} });
  assert.notDeepEqual(canvas.calls.find(([name]) => name === 'moveTo'), first);
  ui.node('build-reset').handlers.click();
  assert.deepEqual(canvas.calls.filter(([name]) => name === 'moveTo').at(-4096 * 5), first);
  ui.event('build-plan', { voxels: [{ x: NaN, y: 0, z: 0 }, { x: 1, y: 1, z: 1, block: 'minecraft:air' }] }, 2);
  assert.match(ui.node('build-summary').textContent, /0\/2/);
  assert.equal(ui.requests.length, 0);
});

test('full snapshot recovers all panels, fences sequences, resets process scope and never replays speech', () => {
  const ui = browser();
  ui.event('memory', { fact: 'old' }, 1);
  ui.stream.emit('error');
  ui.stream.emit('snapshot', { pid: 10, sequence: 2 });
  assert.match(ui.node('connection').textContent, /incomplete.*metadata-only/);
  ui.snapshot(5, { memory: [{ type: 'memory', data: { fact: 'recovered' }, sequence: 3 }],
    'build-plan': [{ voxels: [{ x: 0, y: 0, z: 0 }] }], spend: [{ cost_usd: null }], chat: [{ text: '<b>retained</b>' }] });
  assert.match(ui.node('daemon').textContent, /"revision":"fixture"/);
  assert.doesNotMatch(ui.node('daemon').textContent, /"panels"\s*:/);
  assert.match(ui.node('connection').textContent, /recovered.*not durable history/);
  assert.doesNotMatch(ui.node('memory').textContent, /old/);
  assert.match(ui.node('memory-detail').textContent, /recovered/);
  assert.equal(ui.node('chat').textContent, '<b>retained</b>');
  assert.match(ui.node('spend-total').textContent, /unknown/);
  assert.equal(ui.spoken.length, 0);
  ui.event('memory', { fact: 'duplicate' }, 5);
  ui.event('memory', { fact: 'new' }, 6);
  ui.event('memory', { fact: 'duplicate' }, 6);
  assert.doesNotMatch(ui.node('memory').textContent, /duplicate/);
  assert.match(ui.node('memory').textContent, /new/);
  ui.snapshot(4, { memory: ['stale'] });
  assert.doesNotMatch(ui.node('memory').textContent, /stale/);
  ui.event('action', { capability: 'face.say', args: { text: 'once' } }, 7);
  ui.event('action', { capability: 'face.say', args: { text: 'once' } }, 7);
  assert.equal(ui.spoken.length, 1);
  ui.event('memory', { fact: 'gap' }, 9);
  assert.match(ui.node('connection').textContent, /incomplete/);
  ui.snapshot(9, { memory: ['repaired gap'] });
  assert.match(ui.node('connection').textContent, /recovered/);
  ui.snapshot(0, {}, 11);
  assert.match(ui.node('memory').textContent, /Unknown/);
  assert.match(ui.node('chat').textContent, /Unknown/);
  ui.event('memory', { fact: 'new process' }, 1);
  assert.match(ui.node('memory').textContent, /new process/);
  assert.equal(ui.requests.length, 0);
});

test('timeline zoom/pan changes retained window, recovery repaints and spend never infers prices', () => {
  const ui = browser();
  ui.snapshot(100, { memory: Array.from({ length: 128 }, (_, index) => ({ fact: `event-${index}` })) });
  const canvas = ui.node('memory-canvas');
  canvas.handlers.wheel({ deltaY: -1, preventDefault() {} });
  assert.match(ui.node('memory-window').textContent, /86\/128/);
  assert.doesNotMatch(ui.node('memory-detail').textContent, /"event-0"/);
  canvas.handlers.pointerdown({ clientX: 0, pointerId: 1 });
  canvas.handlers.pointermove({ clientX: 900 }); canvas.handlers.pointerup();
  assert.match(ui.node('memory-detail').textContent, /"event-0"/);
  assert.doesNotMatch(ui.node('memory-detail').textContent, /"event-127"/);
  ui.node('memory-reset').handlers.click();
  assert.match(ui.node('memory-window').textContent, /128\/128/);
  ui.event('spend', { usage: { input_tokens: 100000 } }, 101);
  assert.match(ui.node('spend-total').textContent, /unknown/);
  ui.event('spend', { cost_usd: 0 }, 102);
  assert.match(ui.node('spend-total').textContent, /\$0\.000000/);
  ui.event('spend', { cost_usd: '0' }, 103);
  assert.match(ui.node('spend-total').textContent, /unknown/);
  ui.snapshot(103);
  assert.match(ui.node('memory-detail').textContent, /Unknown/);
  assert.ok(canvas.calls.some(([name]) => name === 'fillRect'));
});

test('interaction bounds, retention limits and malformed snapshots fail visibly without false recovery', () => {
  const ui = browser();
  ui.event('build-plan', { voxels: [{ x: 0, y: 0, z: 0 }] }, 0);
  const canvas = ui.node('build-canvas'), timeline = ui.node('memory-canvas');
  for (let index = 0; index < 50; index++) {
    canvas.handlers.wheel({ deltaY: -1, preventDefault() {} });
    timeline.handlers.wheel({ deltaY: -1, preventDefault() {} });
  }
  assert.equal(ui.deck.projection.view.zoom, 6);
  assert.equal(ui.deck.projection.memoryView.zoom, 128);
  for (let index = 0; index < 100; index++) {
    canvas.handlers.wheel({ deltaY: 1, preventDefault() {} });
    timeline.handlers.wheel({ deltaY: 1, preventDefault() {} });
  }
  assert.equal(ui.deck.projection.view.zoom, 0.4);
  assert.equal(ui.deck.projection.memoryView.zoom, 1);
  canvas.handlers.pointerdown({ clientX: 0, clientY: 0 });
  canvas.handlers.pointermove({ clientX: 0, clientY: 100000 });
  assert.equal(ui.deck.projection.view.pitch, 1.4);
  canvas.handlers.pointercancel();
  for (let index = 1; index <= 150; index++) ui.event('memory', { fact: `bounded-${index}` }, index);
  assert.equal(ui.deck.panels.memory.length, 128);
  assert.doesNotMatch(ui.node('memory').textContent, /"bounded-1"/);
  ui.snapshot(151, { memory: Array.from({ length: 129 }, () => 'oversized') });
  assert.match(ui.node('connection').textContent, /incomplete/);
  assert.doesNotMatch(ui.node('memory').textContent, /oversized/);
  ui.stream.listeners.snapshot({ data: '{not json' });
  assert.match(ui.node('connection').textContent, /Invalid.*incomplete/);
  ui.snapshot(151);
  ui.event('stream.gap', {}, 152);
  assert.match(ui.node('connection').textContent, /gap.*incomplete/);
});

test('native action envelopes project spatial steps and preserve previews across prose reports', () => {
  const ui = browser(), canvas = ui.node('build-canvas');
  const place = { x: 4, y: 70, z: -2, block: 'minecraft:stone' };
  const check = (type, data, count, sequence) => {
    canvas.calls.length = 0;
    ui.event(type, data, sequence);
    assert.match(ui.node('build-summary').textContent, new RegExp(`${count}/${count}.*not world completion`));
    assert.equal(canvas.calls.filter(([name]) => name === 'fill').length, count * 5);
  };
  check('action', { capability: 'minecraft.act', args: { op: 'mc.place', args_json: JSON.stringify(place) } }, 1, 1);
  check('build-plan', { args: { build_plan: { placement_steps: [
    { skill: 'place', args_json: JSON.stringify(place) },
    { skill: 'fill_area', args_json: JSON.stringify({ ...place, x2: 5, y2: 70, z2: -2 }) }
  ] } } }, 3, 2);
  check('action', { capability: 'actor.assign_program', args: {
    op: 'actor.assign_program', args_json: JSON.stringify({ program: 'build_plan', params: { steps: [
      { op: 'mc.goto', args: place },
      { op: 'mc.fill_area', args: { ...place, x: 6, x2: 4, y2: 72, z2: 0, hollow: true } }
    ] } })
  } }, 26, 3);
  check('build-plan', { actions: [{ skill: 'place', args_json: JSON.stringify(place) },
    { op: 'mc.place', args: { ...place, x: 5 } }] }, 2, 4);
  const summary = ui.node('build-summary').textContent;
  canvas.calls.length = 0;
  for (const data of [
    { args: { build_plan: { kind: 'build_brief', dimensions: { width: 9, height: 8, depth: 11 } } } },
    { capability: 'product.report', args: { text: 'Done' } },
    { op: 'mc.place', args_json: '{broken' },
    { op: 'mc.fill_area', args: { ...place, x2: 1e100, y2: 70, z2: 0 } }
  ]) ui.event('build-plan', data);
  assert.equal(ui.node('build-summary').textContent, summary);
  assert.equal(canvas.calls.length, 0);
  assert.equal(ui.requests.length, 0);
});

test('large native solid and hollow fills expand only a bounded spatial projection', () => {
  const ui = browser(), canvas = ui.node('build-canvas');
  for (const hollow of [false, true]) {
    canvas.calls.length = 0;
    ui.event('action', { capability: 'minecraft.act', args: { op: 'mc.fill_area', args_json: JSON.stringify({
      x: -100, y: 0, z: -100, x2: 100, y2: 200, z2: 100, hollow, block: 'minecraft:stone'
    }) } });
    const total = 201 ** 3 - (hollow ? 199 ** 3 : 0);
    assert.match(ui.node('build-summary').textContent, new RegExp(`4096/${total}.*cap 4096.*not world completion`));
    assert.equal(canvas.calls.filter(([name]) => name === 'fill').length, 4096 * 5);
    assert.ok(canvas.calls.filter(([name]) => name === 'moveTo').every(([, x, y]) => Number.isFinite(x) && Number.isFinite(y)));
  }
});

test('daemon voice HUD displays a scoped subtitle without speech or commands', () => {
  const ui = browser();
  ui.event('voice.hud', { text: 'Build a tower', state: 'partial', body: 'h_pip', scope: 'daemon_ui' }, 1);
  assert.equal(ui.node('voice-subtitle').textContent, 'Build a tower');
  ui.event('voice.hud', { text: 'Build a tall tower', state: 'final', body: 'h_pip', scope: 'daemon_ui' }, 2);
  assert.equal(ui.node('voice-subtitle').textContent, 'Build a tall tower');
  ui.event('voice.hud', { text: 'foreign', scope: 'other' }, 3);
  assert.equal(ui.node('voice-subtitle').textContent, 'Build a tall tower');
  assert.equal(ui.spoken.length, 0);
  assert.equal(ui.requests.length, 0);
  ui.snapshot(4);
  assert.equal(ui.node('voice-subtitle').textContent, '');
});

test('snapshot batches 128 build-plan and memory items into one flush and compacts noisy SSE events', () => {
  const ui = browser(), buildCanvas = ui.node('build-canvas'), memCanvas = ui.node('memory-canvas');
  buildCanvas.calls.length = 0; memCanvas.calls.length = 0;
  const memBatch = Array.from({ length: 128 }, (_, i) => ({ fact: `batch-${i}` }));
  const planBatch = Array.from({ length: 127 }, (_, i) => ({ voxels: [{ x: i, y: 64, z: 0 }] }));
  planBatch.push({ capability: 'product.report', args: { intent: 'Build bench', intent_status: 'running', progress: { done: 2, total: 5, unit: 'steps', phase: 'framing' } } });
  ui.snapshot(20, { memory: memBatch, 'build-plan': planBatch });
  assert.equal(buildCanvas.calls.filter(([n]) => n === 'clearRect').length, 1);
  assert.equal(buildCanvas.calls.filter(([n]) => n === 'fill').length, 5);
  assert.equal(memCanvas.calls.filter(([n]) => n === 'clearRect').length, 1);
  assert.equal(memCanvas.calls.filter(([n]) => n === 'fillRect').length, 128);
  assert.equal(ui.node('mission-intent').textContent, 'Build bench');
  assert.match(ui.node('mission-phase').textContent, /framing \(running\)/);
  assert.equal(ui.node('mission-step-label').textContent, '2/5 steps');

  ui.event('fabric.event', {
    method: 'mc.state',
    params: { body: 'h_pip', at: 100, data: { pos: { x: 10, y: 64, z: -3 }, hp: 20, scan: Array.from({ length: 400 }, () => ({ block: 'minecraft:grass_block' })), near: [{ block: 'minecraft:oak_log' }] } }
  }, 21);
  ui.event('event', {
    guest: 'product',
    committed: { journal: { status: 'committed', events: [{ kind: 'world.observation' }], actions: [{ capability: 'mc.goto' }], output_files: { '/data/minecraft-product.json': 'deadbeef'.repeat(1000) } } }
  }, 22);
  assert.match(ui.node('helper-pill').textContent, /h_pip.*10,64,-3.*hp 20/);
  assert.match(ui.node('connection').textContent, /retained panels recovered/);
  assert.doesNotMatch(ui.node('events').textContent, /deadbeef|grass_block|oak_log/);
  assert.match(ui.node('events').textContent, /"scan_count":400/);
  assert.match(ui.node('events').textContent, /"type":"event"/);
  ui.event('coglet.state', {
    coglets: [{ name: 'product', health: 'healthy', available: true, errors: 0, detail: { goal: 'Build cabin' } }],
    deck: { paused: true, pip_state: { busy: false, paused: true, goal: 'Build cabin' }, intentions: [{ goal: 'Build cabin', status: 'paused' }], errors: [{ title: 'Test notice', detail: 'check' }] },
  }, 23);
  assert.doesNotMatch(ui.node('events').textContent, /Build cabin/);
  assert.match(ui.node('events').textContent, /"type":"coglet\.state"/);
  assert.equal(ui.node('hud-phase').textContent, 'paused');
  assert.equal(ui.node('badge-intentions').textContent, '1');
  assert.equal(ui.node('badge-errors').textContent, '1');
  assert.equal(ui.requests.length, 0);
});

test('queued rAF live build-plan settles voxels before views flush and sanitizes S8 tokens in transcript', () => {
  const ui = browser({ withRaf: true });
  const corr = 'a'.repeat(32);
  ui.snapshot(0);
  ui.event('build-plan', {
    capability: 'product.thought',
    correlation_id: corr,
    args: {
      goal_title: 'Check unknown roof support',
      text: 'Querying not observed cells (available: false, 14.7 ms).',
      preview: { voxels: [{ x: 1, y: 70, z: 1, block: 'minecraft:oak_planks' }, { x: 2, y: 70, z: 1, block: 'minecraft:oak_planks' }, { x: 3, y: 70, z: 1, block: 'minecraft:lantern' }] },
    },
  }, 1);
  ui.event('build-plan', {
    capability: 'minecraft.act',
    correlation_id: corr,
    args: { op: 'mc.fill_area', args_json: '{"from":{"x":1,"y":70,"z":1},"to":{"x":3,"y":70,"z":1},"block":"minecraft:oak_planks"}' },
  }, 2);
  ui.event('action', {
    capability: 'face.say',
    correlation_id: corr,
    args: { text: 'Support was unknown and not observed (12.4 ms), now placed.' },
  }, 3);
  ui.event('coglet.state', {
    coglets: [{ name: 'product', health: 'healthy', available: true, errors: 0, detail: { commits: 4, goal: 'Build roof' } }],
    deck: { paused: false, pip_state: { busy: true, active_correlation: corr, goal: 'Build roof', status: 'working' }, intentions: [], errors: [] },
  }, 4);
  ui.flushRaf();

  assert.equal(ui.node('coglet-sub-product').textContent, '4 commits · 3 voxels');
  assert.match(ui.node('material-list').textContent, /oak_planks ×2/);
  assert.match(ui.node('chat-feed').textContent, /Inspect 3D Blueprint \(3 voxels\)/);
  assert.doesNotMatch(ui.node('chat-feed').textContent, /\bunknown\b|\bnot observed\b|\bavailable\s*:\s*false\b|\b\d+\.\d+\s*ms\b/i);
  assert.match(ui.node('chat').textContent, /unknown/, 'raw diagnostic <pre id="chat"> remains exact');
});
