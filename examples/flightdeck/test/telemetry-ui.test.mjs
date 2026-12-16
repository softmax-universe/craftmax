import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { daemonHTML } from '../coglet-router.mjs';

function browser() {
  const nodes = new Map(), spoken = [], requests = [];
  const node = id => {
    if (!nodes.has(id)) {
      const calls = [], handlers = {};
      const context = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]), set: () => true });
      nodes.set(id, { textContent: '', value: '', width: 900, height: 420, calls, handlers,
        getContext: () => context, setPointerCapture() {},
        addEventListener(type, callback) { handlers[type] = callback; } });
    }
    return nodes.get(id);
  };
  let stream;
  class EventSource {
    constructor() { stream = this; this.listeners = {}; }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    emit(type, value) { this.listeners[type]?.({ data: JSON.stringify(value) }); }
    close() {}
  }
  const html = daemonHTML(() => ({ start() {}, stop() {}, cancel() {}, reply(value) { spoken.push(value); } }));
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const deck = vm.runInNewContext(script, {
    spoken, window: { EventSource, crypto: { randomUUID }, addEventListener() {} },
    document: { getElementById: node }, fetch: (...args) => { requests.push(args); throw Error('No telemetry requests allowed'); }
  });
  const event = (type, data, sequence) => stream.emit('event', { type, data, sequence });
  const snapshot = (sequence, panels = {}, pid = 10) => stream.emit('snapshot', {
    revision: 'fixture', pid, mode: 'resident', sequence,
    panels: { memory: [], 'build-plan': [], spend: [], chat: [], ...panels },
    retention: { per_panel: 128, scope: 'daemon_process' }
  });
  return { node, stream, event, snapshot, spoken, requests, deck };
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
