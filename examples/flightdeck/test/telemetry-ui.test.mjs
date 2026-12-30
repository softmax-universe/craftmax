import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { daemonHTML } from '../coglet-router.mjs';

function browser({ dom = false, response, savedTab } = {}) {
  const nodes = new Map(), requests = [];
  const node = id => {
    if (!nodes.has(id)) {
      const calls = [], handlers = {};
      const context = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]), set: () => true });
      nodes.set(id, { ...(dom ? element() : plain()), textContent: '', value: '', width: 900, height: 420, calls, handlers,
        getContext: () => context, setPointerCapture() {},
        addEventListener(type, callback) { handlers[type] = callback; } });
    }
    const result = nodes.get(id);
    if (!Object.getOwnPropertyDescriptor(result, 'textContent').get) {
      Object.defineProperty(result, 'textContent', Object.getOwnPropertyDescriptor(dom ? element() : plain(), 'textContent'));
    }
    return result;
  };
  const plain = () => ({
    children: [], append(child) { this.children.push(child); },
    get textContent() { return this.text ?? ''; },
    set textContent(value) { this.text = value; this.children.length = 0; }
  });
  const element = () => ({
    children: [], style: { setProperty() {} }, attributes: {}, handlers: {},
    addEventListener(type, callback) { this.handlers[type] = callback; },
    setAttribute(key, value) { this.attributes[key] = value; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    set textContent(value) { this.children = []; this.text = String(value); },
    get textContent() { return (this.text ?? '') + this.children.map(c => c.textContent).join(''); }
  });
  let stream;
  class EventSource {
    constructor() { stream = this; this.listeners = {}; }
    addEventListener(type, callback) { this.listeners[type] = callback; }
    emit(type, value) { this.listeners[type]?.({ data: JSON.stringify(value) }); }
    close() {}
  }
  const html = daemonHTML();
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const deck = vm.runInNewContext(script, {
    window: { EventSource, crypto: { randomUUID }, addEventListener() {},
      localStorage: { getItem: key => key === 'craftmax.deck.tab' ? savedTab : null, setItem() {} } },
    document: { getElementById: node, ...(dom ? { createElement: element, createTextNode: text => ({ textContent: text }) } : { createElement: () => node(randomUUID()) }) }, fetch: (...args) => { requests.push(args); if (response) return response(...args); throw Error('No telemetry requests allowed'); }
  });
  const event = (type, data, sequence) => stream.emit('event', { type, data, sequence });
  const snapshot = (sequence, panels = {}, pid = 10) => stream.emit('snapshot', {
    revision: 'fixture', pid, mode: 'resident', sequence,
    panels: { memory: [], 'build-plan': [], spend: [], chat: [], ...panels },
    retention: { per_panel: 128, scope: 'daemon_process' }
  });
  return { node, stream, event, snapshot, requests, deck, html };
}

// behavior: flightdeck.cockpit-safety
test('Cockpit pins refusals with Ops off and clears placement evidence on reconnect', () => {
  const ui = browser({ dom: true });
  ui.node('filter-ops').handlers.click();
  ui.event('action', { capability: 'product.report', args: { status: 'refused', reason: 'not_in_claim' } }, 1);
  assert.match(ui.node('chat-feed').textContent, /not_in_claim/);
  assert.match(ui.node('safety-notice').textContent, /not_in_claim/);
  ui.event('fabric.receipt', { status: 'rejected', code: 'out_of_reach' }, 2);
  assert.match(ui.node('safety-notice').textContent, /rejected: out_of_reach/);
  ui.node('body').value = 'h_pip';
  ui.event('fabric.event', { method: 'mc.state', params: { body: 'h_pip', data: {
    name: 'Pip', evidence: { blocks_placed: 7, placed_blocks_present: 5 }
  } } }, 3);
  ui.node('body').handlers.input();
  assert.match(ui.node('stop-target').textContent, /h_pip.*observed helper/);
  assert.match(ui.node('placement-evidence').textContent, /placements: 7.*readable: 5/);
  ui.event('build-plan', { voxels: [{ x: 0, y: 0, z: 0, block: 'minecraft:stone', state: 'planned' }] }, 4);
  assert.match(ui.node('material-list').textContent, /stone ×1 projected/);
  assert.match(ui.node('placement-evidence').textContent, /placements: 7/);
  ui.stream.emit('error', {});
  assert.match(ui.node('connection').textContent, /incomplete/);
  assert.match(ui.node('stop-target').textContent, /unverified/);
  assert.match(ui.node('placement-evidence').textContent, /unknown/);
  assert.match(ui.node('safety-notice').textContent, /out_of_reach/);
  ui.stream.emit('open', {});
  assert.match(ui.node('connection').textContent, /incomplete/);
  assert.equal(ui.requests.length, 0);
});

for (const status of ['rejected', 'failed', 'timed_out', 'cancelled']) {
  test(`Cockpit retains ${status} across same-process snapshots, not daemon replacement`, () => {
    const ui = browser({ dom: true });
    ui.snapshot(0);
    ui.node('filter-ops').handlers.click();
    const report = (sequence, reason) => ({ sequence, type: 'build-plan', data: {
      capability: 'product.report', args: { status: 'refused', reason }
    } });
    ui.event('fabric.receipt', { status, code: 'out_of_reach' }, 2);
    ui.stream.emit('error', {});
    ui.stream.emit('open', {});
    ui.snapshot(2);
    assert.equal(ui.node('safety-notice').hidden, false);
    assert.match(ui.node('safety-notice').textContent, /out_of_reach/);
    ui.snapshot(3, { 'build-plan': [report(1, 'older refusal')] });
    assert.equal(ui.node('safety-notice').hidden, false);
    assert.match(ui.node('safety-notice').textContent, new RegExp(`${status}: out_of_reach`));
    ui.snapshot(4, { 'build-plan': [report(4, 'newer refusal')] });
    assert.match(ui.node('safety-notice').textContent, /newer refusal/);
    ui.event('fabric.receipt', { status, code: 'newest outcome' }, 5);
    assert.match(ui.node('safety-notice').textContent, /newest outcome/);
    ui.snapshot(0, {}, 11);
    assert.equal(ui.node('safety-notice').hidden, true);
    assert.equal(ui.node('safety-notice').textContent, '');
    ui.snapshot(1, { 'build-plan': [report(1, 'new process refusal')] }, 11);
    assert.match(ui.node('safety-notice').textContent, /new process refusal/);
  });
}

test('late diagnostics cannot verify Stop after disconnect or stream gap', async () => {
  let resolveOverview;
  const ui = browser({ dom: true, response: path => {
    const data = path === '/api/overview' ? new Promise(resolve => { resolveOverview = resolve; }) : Promise.resolve({ entries: [] });
    return data.then(value => ({ ok: true, json: async () => value }));
  } });
  ui.node('body').value = 'h_pip';
  const fresh = sequence => ui.event('fabric.event', { method: 'mc.state', params: {
    body: 'h_pip', data: { name: 'Pip' }
  } }, sequence);
  fresh(1);
  assert.match(ui.node('stop-target').textContent, /observed helper/);
  const diagnostics = ui.node('load-diagnostics').handlers.click();
  ui.stream.emit('error', {});
  resolveOverview({ bodies: [{ body: 'h_pip', data: { name: 'Cached Pip' } }] });
  await diagnostics;
  assert.match(ui.node('helper-pill').textContent, /Cached Pip/);
  assert.match(ui.node('stop-target').textContent, /unverified/);
  fresh(2);
  assert.match(ui.node('stop-target').textContent, /observed helper/);
  const afterGap = ui.node('load-diagnostics').handlers.click();
  ui.stream.emit('stream.gap', {});
  resolveOverview({ bodies: [{ body: 'h_pip', data: { name: 'Cached Pip' } }] });
  await afterGap;
  assert.match(ui.node('stop-target').textContent, /unverified/);
  fresh(3);
  assert.match(ui.node('stop-target').textContent, /observed helper/);
});

// behavior: flightdeck.cockpit-safety
test('Stop target is verified only for the exact body ID that Pause and Stop send', async () => {
  const sent = [];
  const ui = browser({ dom: true, response: async (path, options) => {
    sent.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ ok: true }) };
  } });
  ui.event('fabric.event', { method: 'mc.state', params: { body: 'h_pip', data: { name: 'Pip' } } }, 1);
  for (const [value, verified] of [[' h_pip ', false], ['h_pip ', false], ['  ', false], ['h_pip', true]]) {
    ui.node('body').value = value;
    ui.node('body').handlers.input();
    const label = ui.node('stop-target').textContent;
    assert.equal(/· observed helper$/.test(label), verified, label);
    for (const op of ['pause', 'stop']) {
      await ui.node(op).handlers.click();
      assert.equal(sent.at(-1).op, op);
      assert.equal(sent.at(-1).body, value);
    }
  }
});

// Offline daemon: it selects only when it acknowledges, and Chat/Steer reach its selection.
function selectionDeck() {
  const held = [], selects = [], commands = [];
  const daemon = { selected: 'h_pip' };
  const reply = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) });
  const ui = browser({ dom: true, response: (path, options) => new Promise((resolve, reject) => {
    const sent = JSON.parse(options.body);
    if (path === '/api/command') {
      commands.push({ ...sent, reached: daemon.selected });
      return resolve(reply(200, { ok: true }));
    }
    selects.push(sent.body);
    held.push({
      ok() { daemon.selected = sent.body; resolve(reply(200, { ok: true, body: sent.body })); },
      answer(status, error) { resolve(reply(status, { ok: false, error })); },
      lose() { reject(TypeError('fetch failed')); }
    });
  }) });
  ui.snapshot(0);
  for (const [body, name] of [['h_pip', 'Pip'], ['h_dot', 'Dot']])
    ui.event('fabric.event', { method: 'mc.state', params: { body, data: { name } } });
  ui.node('body').handlers.input();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const chip = name => ui.node('roster-chips').children.find(c => c.textContent.startsWith(name));
  return { ...ui, daemon, held, selects, commands, settle, chip,
    click: name => { chip(name).handlers.click(); },
    status: () => ui.node('selection-status').textContent,
    send: async (text, kind = 'chat') => {
      ui.node('input-kind').value = kind; ui.node('input').value = text;
      ui.node('chat-form').handlers.submit({ preventDefault() {} });
      await settle();
    } };
}

async function assertBlocked(ui) {
  for (const kind of ['chat', 'steer']) {
    await ui.send('for Dot', kind);
    assert.equal(ui.node('input').value, 'for Dot');
    assert.match(ui.node('admission').textContent, /^Not sent/);
  }
  assert.deepEqual(ui.commands, []);
  for (const name of ['Pip', 'Dot']) assert.equal(ui.chip(name).attributes['aria-pressed'], 'false', name);
}

// behavior: flightdeck.cockpit-selection
test('held helper selection is pending, blocks Chat and Steer, and leaves Stop explicit', async () => {
  const ui = selectionDeck();
  ui.click('Dot');
  assert.match(ui.status(), /Selection of Dot pending.*blocked/);
  assert.equal(ui.chip('Dot').textContent, 'Dot · pending');
  await assertBlocked(ui);
  await ui.node('stop').handlers.click();
  assert.deepEqual(ui.commands.map(c => [c.op, c.body]), [['stop', 'h_dot']]);
});

// behavior: flightdeck.cockpit-selection
test('refused helper selection stays unconfirmed until a later selection is acknowledged', async () => {
  const ui = selectionDeck();
  ui.click('Dot');
  ui.held[0].answer(409, 'helper is not in the connected roster');
  await ui.settle();
  assert.match(ui.status(), /refused to select Dot: helper is not in the connected roster.*blocked/);
  assert.equal(ui.chip('Dot').textContent, 'Dot · not selected');
  ui.snapshot(5);
  for (const body of ['h_pip', 'h_dot'])
    ui.event('fabric.event', { method: 'mc.state', params: { body, data: { name: body === 'h_pip' ? 'Pip' : 'Dot' } } }, body === 'h_pip' ? 6 : 7);
  ui.node('body').handlers.input();
  await assertBlocked(ui);
  ui.click('Pip'); ui.held[1].ok(); await ui.settle();
  assert.deepEqual(ui.commands, [], 'a blocked message is never sent by itself');
  await ui.send('for Pip');
  assert.deepEqual(ui.commands.map(c => c.reached), ['h_pip']);
});

// behavior: flightdeck.cockpit-selection
test('lost helper selection reports unknown and is never retried', async () => {
  for (const lose of [h => h.lose(), h => h.answer(502, 'Daemon unavailable')]) {
    const ui = selectionDeck();
    ui.click('Dot'); lose(ui.held[0]); await ui.settle();
    assert.match(ui.status(), /Selection of Dot unknown.*Not retried.*blocked/);
    assert.equal(ui.chip('Dot').textContent, 'Dot · unknown');
    await assertBlocked(ui);
    assert.deepEqual(ui.selects, ['h_dot']);
  }
});

// behavior: flightdeck.cockpit-selection
test('rapid helper clicks reach the daemon in order and only the newest result counts', async () => {
  for (const first of [h => h.ok(), h => h.answer(409, 'busy'), h => h.lose()]) {
    const ui = selectionDeck();
    ui.click('Pip'); ui.click('Dot');
    assert.deepEqual(ui.selects, ['h_pip'], 'no second request can overtake the first');
    first(ui.held[0]); await ui.settle();
    assert.match(ui.status(), /Selection of Dot pending/);
    assert.deepEqual(ui.selects, ['h_pip', 'h_dot']);
    ui.held[1].ok(); await ui.settle();
    assert.match(ui.status(), /confirmed selection of Dot/);
    assert.equal(ui.daemon.selected, 'h_dot');
  }
});

// behavior: flightdeck.cockpit-selection
test('acknowledged helper selection is pressed and receives Chat, Steer and Stop', async () => {
  const ui = selectionDeck();
  ui.click('Dot'); ui.held[0].ok(); await ui.settle();
  assert.match(ui.status(), /confirmed selection of Dot/);
  assert.equal(ui.chip('Dot').attributes['aria-pressed'], 'true');
  assert.equal(ui.chip('Dot').textContent, 'Dot');
  await ui.send('hello'); await ui.send('left', 'steer');
  await ui.node('stop').handlers.click();
  assert.deepEqual(ui.commands.map(c => [c.op, c.reached]), [['chat', 'h_dot'], ['steer', 'h_dot'], ['stop', 'h_dot']]);
  assert.equal(ui.commands[2].body, 'h_dot');
  ui.snapshot(0, {}, 11);
  assert.equal(ui.status(), '');
});

// behavior: flightdeck.cockpit-map
test('Cockpit switches a single map without commands', () => {
  const ui = browser({ dom: true });
  assert.equal(ui.node('map-3d-pane').hidden, false);
  assert.equal(ui.node('map-top-pane').hidden, true);
  ui.node('map-top').handlers.click();
  assert.equal(ui.node('map-3d-pane').hidden, true);
  assert.equal(ui.node('map-top-pane').hidden, false);
  assert.equal(ui.node('map-top').attributes['aria-pressed'], 'true');
  ui.node('floor-up').handlers.click();
  ui.node('map-3d').handlers.click();
  assert.equal(ui.node('map-top-pane').hidden, true);
  assert.equal(ui.requests.length, 0);
  assert.match(ui.html, /Resume permits new commands, not cancelled work/);
});

for (const type of ['action', 'build-plan']) {
  for (const reason of ['  skill blocked: <script>unsafe</script>  ', undefined, '', '   ', 42]) {
    test(`refused ${type} renders inline reason or default (${JSON.stringify(reason)})`, () => {
      const ui = browser({ dom: true });
      const args = { status: 'refused', intent: 'Build tower', reason };
      const expected = 'Plan refused by safety/skill validator' +
        (typeof reason === 'string' && reason.trim() ? `: ${reason.trim()}` : '');
      ui.event(type, { capability: 'product.report', args }, 1);
      assert.equal(ui.node('mission-phase').textContent, 'blocked');
      assert.equal(ui.node('mission-thought').textContent, expected);
      const row = ui.node('chat-feed').children[0];
      assert.equal(row.attributes['data-tone'], 'error');
      assert.equal(row.children[0].textContent, `◆ refused #1 · ${expected}`);
      assert.ok(row.children[1].textContent.includes(expected));
      assert.equal(ui.deck.projection.trouble.status, 'refused');
      assert.equal(ui.deck.projection.trouble.intent, 'Build tower');
      assert.equal(ui.deck.projection.trouble.reason, typeof reason === 'string' && reason.trim() || undefined);
      ui.event(type, { capability: 'product.report', args: { status: 'refused' } }, 2);
      assert.equal(ui.node('mission-thought').textContent, 'Plan refused by safety/skill validator');
      assert.equal(ui.deck.projection.trouble.reason, undefined);
      ui.snapshot(3);
      assert.equal(ui.node('mission-thought').textContent, '');
      assert.equal(ui.deck.projection.trouble, null);
      assert.equal(ui.requests.length, 0);
    });
  }
}

test('live action and retained plan report/thought rows have identical DOM', () => {
  const rows = (type, data) => { const ui = browser({ dom: true }); type === 'action' ? ui.event(type, data, 1) : ui.snapshot(1, { [type]: [{ type, data, sequence: 1 }] }); ui.node('filter-ops').handlers.click(); ui.node('filter-ops').handlers.click(); return JSON.stringify(ui.node('chat-feed').children); };
  for (const [capability, cases] of [['product.report', [undefined, {}, { text: '**Done**', phase: 'done' }, { status: 'working' }, { status: 'refused', intent_status: 'working' }]], ['product.thought', [{ text: '**Thinking**' }, { goal_title: 'Plan' }, { text: '', goal_title: 'Plan' }]]])
    for (const args of cases) assert.equal(rows('action', { capability, args }), rows('build-plan', { capability, args }), JSON.stringify({ capability, args }));
});
test('producer-style action progress advances Working On without report rows', () => {
  const ui = browser({ dom: true });
  ui.event('action', { capability: 'product.report', args: { intent: 'Build wall', status: 'planning', intent_status: 'working', progress: { done: 0, total: 1, unit: 'steps', phase: 'planning' } } }, 1);
  for (let index = 0; index < 3; index++) {
    ui.event('action', { capability: 'minecraft.act', args: { op: 'mc.place', args_json: '{}', progress: { done: index, total: Math.max(1, index), unit: 'steps', phase: 'acting' } } }, index + 2);
    assert.equal(ui.node('mission-phase').textContent, 'acting');
    assert.equal(ui.node('mission-progress').value, index);
  }
  ui.event('action', { capability: 'product.thought', args: { text: 'Inspecting the wall', progress: { done: 3, total: 3, unit: 'steps', phase: 'planning' } } }, 5);
  assert.equal(ui.node('mission-phase').textContent, 'planning');
  assert.equal(ui.node('mission-progress').value, 3);
  assert.equal(ui.node('mission-thought').textContent, 'Inspecting the wall');
  ui.node('filter-ops').handlers.click();
  ui.node('filter-ops').handlers.click();
  assert.ok(ui.node('chat-feed').children.every(row => !row.textContent.includes('report #')));
});

for (const type of ['action', 'build-plan']) {
  test(`${type} multi-action progress stays out of Conversation but updates Working On`, () => {
    const ui = browser({ dom: true });
    const report = (args, seq) => {
      ui.event(type, { capability: 'product.report', args: { mission: 'mission-1', intent: 'Build tower', ...args } }, seq);
      // Action ingestion precedes the next scheduled feed paint; explicitly repaint.
      ui.node('filter-ops').handlers.click();
      ui.node('filter-ops').handlers.click();
    };
    report({ status: 'planning', intent_status: 'working', progress: { phase: 'planning' } }, 1);
    report({ status: 'working', intent_status: 'working', progress: { phase: 'acting' } }, 2);
    report({ status: 'working', intent_status: 'working', progress: { phase: 'acting' } }, 3);
    report({ status: 'planning', intent_status: 'working', progress: { phase: 'planning' } }, 4);
    assert.equal(ui.node('chat-feed').children.filter(row => row.attributes?.['data-tone']).length, 0);
    assert.match(ui.node('mission-phase').textContent, /planning/);
    // Older daemon reports have no intent_status, but must not flood history either.
    report({ status: 'working' }, 5);
    report({ status: 'planning' }, 6);
    assert.equal(ui.node('chat-feed').children.filter(row => row.attributes?.['data-tone']).length, 0);
    for (const [index, status] of ['needs_help', 'snag', 'done', 'cancelled', 'failed', 'bounded', 'refused'].entries()) {
      report({ status }, 7 + index);
      assert.equal(ui.node('chat-feed').children.length, index + 1, `${status} must remain visible`);
    }
    assert.equal(ui.requests.length, 0);
  });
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
  ui.event('memory', { fact: 'duplicate' }, 5);
  ui.event('memory', { fact: 'new' }, 6);
  ui.event('memory', { fact: 'duplicate' }, 6);
  assert.doesNotMatch(ui.node('memory').textContent, /duplicate/);
  assert.match(ui.node('memory').textContent, /new/);
  ui.snapshot(4, { memory: ['stale'] });
  assert.doesNotMatch(ui.node('memory').textContent, /stale/);
  ui.event('action', { capability: 'face.say', args: { text: 'once' } }, 7);
  ui.event('action', { capability: 'face.say', args: { text: 'once' } }, 7);
  assert.equal(ui.node('chat').textContent.split('once').length - 1, 1);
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

test('served UI is a voice-free observer with a read-only Face presence pill', () => {
  const ui = browser();
  assert.doesNotMatch(ui.html, /SpeechRecognition|speechSynthesis|voice-bar|id="ptt"|id="duplex"|voice-subtitle|\/api\/voice/);
  assert.equal(ui.node('presence-pill').textContent, '');
  ui.snapshot(1, {}, 10);
  assert.equal(ui.node('presence-pill').textContent, 'Face: absent');
  ui.stream.emit('snapshot', { revision: 'fixture', pid: 10, mode: 'resident', sequence: 2, presence: { face_present: true },
    panels: { memory: [], 'build-plan': [], spend: [], chat: [] }, retention: { per_panel: 128, scope: 'daemon_process' } });
  assert.equal(ui.node('presence-pill').textContent, 'Face: present');
  ui.stream.emit('presence.changed', { data: { face_present: false } });
  assert.equal(ui.node('presence-pill').textContent, 'Face: absent');
  assert.equal(ui.requests.length, 0);
});

test('presence.changed SSE telemetry updates the pill and voice.hud is passive telemetry only', () => {
  const ui = browser();
  ui.snapshot(1);
  ui.stream.emit('presence.changed', { type: 'presence.changed', data: { face_present: true } });
  assert.equal(ui.node('presence-pill').textContent, 'Face: present');
  ui.event('voice.hud', { text: 'Build a tower', state: 'partial', body: 'h_pip', scope: 'daemon_ui' }, 2);
  ui.event('action', { capability: 'face.say', args: { text: 'On it now.' } }, 3);
  assert.match(ui.node('chat').textContent, /On it now/);
  assert.equal(ui.requests.length, 0);
  ui.snapshot(0, {}, 11);
  assert.equal(ui.node('presence-pill').textContent, 'Face: absent');
  assert.equal(ui.requests.length, 0);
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
  assert.equal(ui.requests.length, 0);
});

test('Creative undo controls consume only daemon ledger snapshots and never infer authority', () => {
  const ui = browser(), box = ui.node('creative-undo');
  ui.snapshot(1);
  assert.equal(box.hidden, true);
  ui.stream.emit('snapshot', { pid: 10, sequence: 2, panels: {}, creative_undo: {
    cells: 2, limit: 4096, overflow: true, parts: [{ key: { job: 'j', task: 't', part: 'roof' }, terminal: true, cells: 2, unknown: 1, attempted: 0 }]
  }});
  assert.equal(box.hidden, false);
  assert.match(box.children[0].textContent, /unknown cells skipped.*cap reached/);
  const buttons = [...box.children[1].children, ...ui.node('undo-tasks').children[0].children];
  assert.deepEqual(buttons.map(b => b.textContent), ['Revert Part', 'Undo Task']);
  assert.ok(buttons.every(b => !b.disabled));
  assert.equal(ui.requests.length, 0);
  ui.snapshot(3);
  assert.equal(box.hidden, true);
});

test('overlapping parts can be blocked while the whole task remains restorable', () => {
  const ui = browser();
  const parts = ['A', 'B'].map(part => ({
    key: { job: 'j', task: 't', part }, terminal: true, cells: 1,
    restorable: 0, task_restorable: 1, unknown: 0, attempted: 0
  }));
  ui.snapshot(1);
  ui.event('creative.undo', { creative_undo: { body: 'h_pip', cells: 3, limit: 4096, parts } });
  const lines = ui.node('creative-undo').children;
  assert.equal(lines[1].children[0].disabled, true);
  assert.equal(lines[2].children[0].disabled, true);
  assert.equal(ui.node('undo-tasks').children[0].children[0].disabled, false);
});

test('live Creative work, part request, confirmed voxel patch, task eligibility and capability loss', async () => {
  const ui = browser({ response: () => ({ ok: true, json: async () => ({ ok: true, result: { restored: 1 } }) }) });
  const box = ui.node('creative-undo');
  const pos = { x: 1, y: 67, z: 3 };
  const parts = ['Roof', 'Walls'].map(part => ({
    key: { job: 'j', task: 't', part }, cells: 1, attempted: 0, unknown: 0, terminal: false
  }));
  const update = () => ui.event('creative.undo', { creative_undo: { body: 'h_pip', cells: 2, limit: 4096, parts } });
  ui.snapshot(1);
  ui.event('build-plan', { voxels: [pos, { ...pos, y: 65 }] });
  update();
  assert.equal(box.hidden, false);
  assert.deepEqual(box.children[1].children.map(b => b.textContent), ['Revert Part']);
  await box.children[1].children[0].handlers.click();
  assert.equal(ui.requests.length, 1);
  const [url, options] = ui.requests[0];
  assert.equal(url, '/api/command');
  const { turn, ...command } = JSON.parse(options.body);
  assert.match(turn, /^[a-f0-9]{32}$/);
  assert.deepEqual(command, { op: 'creative_restore', job_id: 'j', task_id: 't', part_id: 'Roof' });
  assert.equal(ui.node('input').value, 'Re-steer Roof…');
  assert.match(ui.node('build-summary').textContent, /2\/2/);
  const restore = { pos, from: 'minecraft:oak_planks', to: 'minecraft:air' };
  ui.event('build-plan', { source: 'actor', restore });
  assert.match(ui.node('build-summary').textContent, /2\/2/);
  ui.event('build-plan', { source: 'adapter', restore });
  assert.match(ui.node('build-summary').textContent, /confirmed restores.*1\/1/);
  ui.event('build-plan', { source: 'adapter', restore: { pos, to: 'minecraft:stone' } });
  assert.match(ui.node('build-summary').textContent, /confirmed restores.*2\/2/);
  parts.forEach(p => { p.terminal = true; });
  parts[0].attempted = 1;
  update();
  const tasks = ui.node('undo-tasks').children.flatMap(row => row.children).filter(b => b.textContent === 'Undo Task');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].disabled, false);
  await tasks[0].handlers.click();
  assert.equal(JSON.parse(ui.requests[1][1].body).part_id, null);
  ui.event('creative.undo', { creative_undo: null });
  assert.equal(box.hidden, true);
  update();
  ui.event('fabric.event', { method: 'body.appeared', params: { body: 'h_pip', data: { capabilities: {} } } });
  assert.equal(box.hidden, true);
  assert.equal(ui.node('undo-tasks').hidden, true);
  update();
  ui.event('fabric.disconnected', {});
  assert.equal(box.hidden, true);
  assert.equal(box.children.length, 0);
});

const settingsEnvelope = () => ({
  ok: true,
  active: { planner_model: 'planner-default', realtime_stt_model: 'realtime-custom', wav_stt_model: 'wav-default' },
  defaults: { planner_model: 'planner-default', realtime_stt_model: 'realtime-default', wav_stt_model: 'wav-default' },
  overrides: { planner_model: null, realtime_stt_model: 'realtime-custom', wav_stt_model: null },
  providers: { openai: true, deepgram: false },
  presets: { planner_model: [{ id: 'planner-default', available: true }, { id: 'unavailable', available: false }],
    realtime_stt_model: [], wav_stt_model: [] }
});

test('settings loads only on explicit tab selection, renders presets and saves/resets all fields', async () => {
  const envelope = settingsEnvelope();
  const ui = browser({ dom: true, savedTab: 'settings', response: async () => ({ ok: true, status: 200,
    text: async () => JSON.stringify(envelope) }) });
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.node('tab-build').attributes['aria-selected'], 'true');
  assert.equal(ui.node('settings-save').disabled, true);
  await ui.node('tab-settings').handlers.click();
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests[0][0], '/api/settings');
  assert.equal(ui.node('panel-settings').hidden, false);
  assert.match(ui.node('settings-providers').textContent, /openai: available.*deepgram: unavailable/);
  assert.equal(ui.node('setting-planner-model-badge').textContent, 'Default');
  assert.match(ui.node('setting-planner-model-badge').title, /Active: planner-default/);
  assert.equal(ui.node('setting-realtime-stt-model-badge').textContent, 'Override');
  assert.match(ui.node('setting-realtime-stt-model-badge').title, /Active: realtime-custom/);
  assert.equal(ui.node('setting-planner-model').value, '');
  assert.equal(ui.node('setting-planner-model').hidden, true);
  // Persisted unknown STT override is synthesized into the select so unrelated saves never wipe it.
  const rtSelect = ui.node('setting-realtime-stt-model-preset');
  assert.equal(rtSelect.value, 'realtime-custom');
  assert.ok(rtSelect.children.some(o => o.value === 'realtime-custom' && /current/.test(o.textContent)));
  const select = ui.node('setting-planner-model-preset');
  assert.equal(select.children.find(option => option.value === 'unavailable').disabled, true);
  select.value = 'planner-default'; select.handlers.change();
  assert.equal(ui.node('setting-planner-model').value, 'planner-default');
  assert.equal(ui.node('setting-planner-model').hidden, true);
  select.value = '__custom__'; select.handlers.change();
  assert.equal(ui.node('setting-planner-model').hidden, false);
  // Clearing custom input mid-edit keeps custom mode visible until another preset is chosen.
  ui.node('setting-planner-model').value = '';
  ui.node('setting-planner-model').handlers.input();
  assert.equal(select.value, '__custom__');
  assert.equal(ui.node('setting-planner-model').hidden, false);
  ui.node('setting-planner-model').value = ' custom-planner ';
  ui.node('setting-planner-model').handlers.input();
  assert.equal(select.value, '__custom__');
  rtSelect.value = '';
  ui.node('setting-wav-stt-model-preset').value = 'whisper-1';
  await ui.node('settings-form').handlers.submit({ preventDefault() {} });
  assert.equal(ui.requests[1][1].method, 'POST');
  assert.equal(ui.requests[1][1].headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(ui.requests[1][1].body), {
    planner_model: 'custom-planner', realtime_stt_model: null, wav_stt_model: 'whisper-1'
  });
  assert.equal(ui.node('settings-status').textContent, 'Settings saved');
  await ui.node('settings-reset').handlers.click();
  assert.deepEqual(JSON.parse(ui.requests[2][1].body), {
    planner_model: null, realtime_stt_model: null, wav_stt_model: null
  });
  assert.equal(ui.node('settings-status').textContent, 'Defaults restored');
  await ui.node('tab-build').handlers.click(); await ui.node('tab-settings').handlers.click();
  assert.equal(ui.requests.length, 3, 'cached settings never add startup or repeated fetches');
});

test('settings groups OpenAI and OpenRouter planner presets and formats daemon provider pills', async () => {
  const envelope = {
    ok: true,
    active: { planner_model: 'gpt-6.3-astra', realtime_stt_model: 'gpt-4o-transcribe', wav_stt_model: 'whisper-1' },
    defaults: { planner_model: 'gpt-5.4', realtime_stt_model: 'gpt-4o-transcribe', wav_stt_model: 'whisper-1' },
    overrides: { planner_model: 'gpt-6.3-astra', realtime_stt_model: null, wav_stt_model: null },
    providers: {
      custom_endpoint: false, has_any_key: true,
      openai_configured: true, openrouter_configured: false,
      realtime_stt_configured: true, wav_stt_configured: true
    },
    presets: {
      planner_model: [
        { id: 'gpt-6.3-astra', available: true },
        { id: 'gpt-5.4', available: true },
        { id: 'openai/gpt-6.3-astra', available: false },
      ],
      realtime_stt_model: [{ id: 'gpt-4o-transcribe', available: true }],
      wav_stt_model: [{ id: 'whisper-1', available: true }],
    }
  };
  const ui = browser({ dom: true, response: async () => ({ ok: true, status: 200, text: async () => JSON.stringify(envelope) }) });
  await ui.node('tab-settings').handlers.click();
  const providerChips = ui.node('settings-providers').children.map(c => c.textContent);
  assert.deepEqual(providerChips, ['OpenAI', 'OpenRouter', 'Realtime STT', 'Recorded STT']);
  const groups = ui.node('setting-planner-model-preset').children.filter(c => c.label);
  assert.deepEqual(groups.map(g => g.label), ['OpenAI', 'OpenRouter']);
  assert.equal(ui.node('setting-planner-model-preset').value, 'gpt-6.3-astra');
  assert.equal(ui.node('setting-planner-model').hidden, true);
});

for (const text of ['', 'Not Found', '<html>Not Found</html>']) {
  test(`older daemon settings 404 renders cleanly (${JSON.stringify(text)})`, async () => {
    const ui = browser({ response: async () => ({ ok: false, status: 404, text: async () => text,
      json: async () => { throw new SyntaxError('not JSON'); } }) });
    assert.equal(ui.requests.length, 0);
    await ui.node('tab-diagnostics').handlers.keydown({ key: 'ArrowRight', preventDefault() {} });
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.node('settings-status').textContent, 'Settings unavailable on this daemon version');
    assert.equal(ui.node('settings-save').disabled, true);
    assert.equal(ui.node('settings-reset').disabled, true);
  });
}

test('settings query supports json-only mocks and surfaces daemon validation errors without losing drafts', async () => {
  const ui = browser({ response: async (_path, opts) => opts.method === 'GET'
    ? { ok: true, status: 200, json: async () => settingsEnvelope() }
    : { ok: false, status: 400, text: async () => JSON.stringify({ error: 'model unavailable' }) } });
  await ui.node('tab-build').handlers.keydown({ key: 'End', preventDefault() {} });
  ui.node('setting-planner-model').value = 'draft';
  await ui.node('settings-form').handlers.submit({ preventDefault() {} });
  assert.equal(ui.node('setting-planner-model').value, 'draft');
  assert.equal(ui.node('settings-status').textContent, 'Settings error: model unavailable');
  assert.equal(ui.node('settings-save').disabled, false);
});
test('daemon replacement invalidates cached settings and fences late settings responses', async () => {
  let resolveOld;
  const ui = browser({ response: () => new Promise(resolve => { resolveOld = resolve; }) });
  ui.snapshot(1, {}, 10);
  const oldLoad = ui.node('tab-settings').handlers.click();
  ui.snapshot(1, {}, 11);
  resolveOld({ ok: true, text: async () => JSON.stringify(settingsEnvelope()) });
  await oldLoad;
  assert.equal(ui.node('settings-save').disabled, true);
  assert.match(ui.node('settings-status').textContent, /Daemon changed/);
  const reload = ui.node('tab-settings').handlers.click();
  resolveOld({ ok: true, text: async () => JSON.stringify(settingsEnvelope()) });
  await reload;
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.node('settings-save').disabled, false);
  const oldSave = ui.node('settings-form').handlers.submit({ preventDefault() {} });
  ui.snapshot(1, {}, 12);
  resolveOld({ ok: true, text: async () => JSON.stringify(settingsEnvelope()) });
  await oldSave;
  assert.equal(ui.node('settings-save').disabled, true);
  assert.match(ui.node('settings-status').textContent, /Daemon changed/);
  await ui.node('settings-form').handlers.submit({ preventDefault() {} });
  assert.equal(ui.requests.length, 3, 'stale form cannot write without a fresh explicit load');
});

test('successful malformed JSON remains an error instead of looking like empty diagnostics', async () => {
  const ui = browser({ response: async () => ({ ok: true, status: 200, text: async () => 'not-json' }) });
  await ui.node('load-diagnostics').handlers.click();
  assert.match(ui.node('trace-summary').textContent, /error|Unexpected|JSON/i);
  assert.doesNotMatch(ui.node('trace-summary').textContent, /No trace entries returned/);
});

// behavior: product.non-retained-plan-progress
test('host parcel progress without capability or sequence advances mission without conversation rows', () => {
  const ui = browser({ dom: true });
  for (const done of [0, 1, 2]) {
    ui.event('build-plan', { source: 'actor', body: 'h', action_id: 'a', args: {
      mission: 'm', progress: { phase: 'building', done, total: 3, unit: 'parcels', completed_cells: done * 96 },
    } });
    assert.equal(ui.node('mission-progress').value, done);
    assert.equal(ui.node('mission-step-label').textContent, `${done}/3 parcels`);
  }
  ui.node('filter-ops').handlers.click();
  ui.node('filter-ops').handlers.click();
  assert.ok(ui.node('chat-feed').children.every(row => !row.textContent.includes('building')));
});
