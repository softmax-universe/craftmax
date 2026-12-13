// Flightdeck QA polish #2: structured errors, rounded durations, Settings dialog,
// native Slow Prompt projection and chat/memory hygiene. Pure Node DOM harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { harness, fixture, walk, wait } from './ui-harness.mjs';
import { nativeSidecarHTML } from '../ui.mjs';
import { Sidecar, observeController } from '../sidecar.mjs';
import { nativeDeck } from '../native-deck.mjs';

async function expandAll(root) {
  const visited = new Set();
  for (;;) {
    const node = walk(root).find(n => n.tagName === 'DETAILS' && !visited.has(n));
    if (!node) return;
    visited.add(node); node.open = true; await node.fire('toggle');
  }
}

const providerError = 'Provider call failed: {"error":{"code":"deadline_exceeded","message":"retryable upstream timeout"}}; usage={"input_tokens":12,"output_tokens":0}';

test('Errors dropdown shows structured fields and a Copy JSON pill, never raw embedded JSON', async () => {
  const copied = [], h = harness({ clipboard: { writeText: async v => copied.push(v) } });
  h.event('error', { message: providerError });
  await h.$('unread-errors').fire('click');
  const errors = h.$('errors');
  assert.match(errors.firstChild.firstChild.textContent, /^deadline_exceeded · Provider call failed/);
  await expandAll(errors);
  assert.doesNotMatch(errors.textContent, /[{}]|"error"|usage=/);
  assert.match(errors.textContent, /deadline exceeded|deadline_exceeded/);
  assert.match(errors.textContent, /input tokens/);
  assert.equal(walk(errors).some(n => n.tagName === 'PRE'), false);
  const pill = walk(errors).find(n => n.className === 'copy-json');
  assert.ok(pill);
  await pill.fire('click');
  assert.match(JSON.parse(copied.at(-1)).data.message, /deadline_exceeded/);
});

test('plain and object errors keep their message without embedded JSON handling', async () => {
  const h = harness();
  h.event('error', { message: '<b>literal</b>' });
  h.event('error', { message: { message: 'Bridge down', code: 'x' } });
  await h.$('unread-errors').fire('click');
  assert.match(h.$('errors').textContent, /<b>literal<\/b>/);
  assert.match(h.$('errors').textContent, /Bridge down/);
  assert.doesNotMatch(h.$('errors').textContent, /\[object Object\]/);
});

test('expanded Op/Tool drawers round every millisecond field like the pill header', async () => {
  const h = harness();
  h.event('action.result', { id: 'a', body: 'h_a', op: 'mc.query', latency_ms: 1.8286250000237487,
    duration_ms: 7.074708000000101,
    receipt: { source: 'adapter', result: { status: 'done', code: 'queried', duration_ms: 7.074708000000101, elapsed_ms: 0.4 } } });
  await h.$('filter-tools').fire('click');
  const chip = h.$('chat-list').firstChild;
  await expandAll(chip);
  assert.match(chip.textContent, /2ms/);
  assert.match(chip.textContent, /7ms/);
  assert.match(chip.textContent, /<1ms/);
  assert.doesNotMatch(chip.textContent, /\d\.\d{5,}/);
});

for (const [name, page] of [['AIDE', undefined], ['native', nativeSidecarHTML]]) {
  test(`Settings is a labelled dialog with an explicit Close button (${name})`, async () => {
    const h = harness({ page });
    const dialog = h.$('settings-popover');
    assert.equal(dialog.getAttribute('role'), 'dialog');
    assert.ok(dialog.getAttribute('aria-label'));
    await h.$('settings').fire('click');
    assert.equal(dialog.hidden, false);
    await h.$('settings-close').fire('click');
    assert.equal(dialog.hidden, true);
    assert.equal(h.document.activeElement, h.$('settings'));
    assert.equal(h.$('settings-close').getAttribute('aria-label'), 'Close settings');
  });
}

test('Slow Prompt pluralizes singular counts', async () => {
  const feed = { total: { estimate: { count: 1 } }, layers: [
    { id: 'L2', title: 'Registration', available: true, bodies: [{ body: 'h_a', play_profile: 'creative-sandbox' }],
      actuators: [{ name: 'mc.stop' }], sensors: [] },
    { id: 'L5', title: 'Inbox', available: true, counts: { queued: 0 }, recent: [] }] };
  const h = harness({ fetcher: r => r.path.includes('slow-loop') ? { ok: true, text: async () => JSON.stringify(feed) } : undefined });
  await wait();
  await h.$('slow-toggle').fire('click');
  const text = h.$('grounding').textContent;
  assert.match(text, /creative-sandbox · 1 capability(?!ies)/);
  assert.doesNotMatch(text, /\b1 items\b|\b1 fields\b|1 capabilities/);
});

test('Memory receipt observations collapse same-second duplicates', async () => {
  const h = harness({ boot: { ...fixture(), memory: { skills: { executions: [
    { op: 'mc.query', status: 'done', at: 1797000000100 },
    { op: 'mc.query', status: 'done', at: 1797000000900 },
    { op: 'mc.query', status: 'done', at: 1797000002000 },
    { op: 'mc.place', status: 'done', at: 1797000000100 }] } } } });
  await h.$('memory-toggle').fire('click');
  const rows = h.$('memory-skills').children.filter(row => /operation receipt observations/.test(row.firstChild.textContent));
  assert.equal(rows.filter(row => /mc\.query/.test(row.firstChild.textContent)).length,2);
  assert.equal(rows.filter(row => /mc\.place/.test(row.firstChild.textContent)).length,1);
});

test('Helper filter pill keeps its label when toggled', async () => {
  const h = harness();
  const label = h.$('filter-scope').textContent;
  await h.$('filter-scope').fire('click');
  assert.equal(h.$('filter-scope').textContent, label);
  assert.notEqual(h.$('filter-scope').textContent, 'All Fleet');
  assert.equal(h.$('filter-scope').getAttribute('aria-pressed'), 'true');
  await h.$('filter-scope').fire('click');
  assert.equal(h.$('filter-scope').textContent, label);
});

async function nativeFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'flightdeck-polish-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), sidecar = new Sidecar(), calls = [];
  sidecar.pinThread('polish');
  connector.routes = new Map([['h_a', { server: 'paper', generation: 1,
    capabilities: { ops: ['mc.goto', 'mc.query', 'mc.stop', 'mc.follow'] } }]]);
  connector.act = async (op, body) => { calls.push({ op, body }); return { source: 'adapter', result: { status: 'done', code: 'stopped' } }; };
  const emitted = [], emit = sidecar.emit.bind(sidecar);
  sidecar.emit = (type, data) => { emitted.push({ type, data }); return emit(type, data); };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: 'h_a', owner: 'p_owner', sidecar,
    modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => [], event: async () => {} }) });
  t.after(() => deck.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_a', seq: 1,
    data: { name: 'Pip', owner: { player: 'p_owner', online: true, data_class: 'adult' } } } } });
  await new Promise(setImmediate);
  return { deck, emitted, calls, sidecar };
}

test('native Slow Prompt advertises live capabilities and waits for the first planner request without v4 prose', async t => {
  const { deck } = await nativeFixture(t);
  const xray = await deck.controls.getSlowLoop();
  const layer = id => xray.layers.find(l => l.id === id);
  assert.equal(layer('L2').available, true);
  assert.deepEqual(layer('L2').actuators, ['mc.goto', 'mc.query', 'mc.stop', 'mc.follow']);
  assert.equal(layer('L1').policy.reason, 'Waiting for the first native planner request');
  assert.equal(layer('L5').available, false);
  assert.equal(layer('L3').available, false);
  assert.ok(!JSON.stringify(xray).match(/refs\/heads\/speaker|non-v4|speaker_sha|Speaker Inbox/));
});

test('native Slow Prompt receives the configured owner-pinned world memory', async t => {
  const {deck,sidecar}=await nativeFixture(t);
  sidecar.memoryContext.worldMemory={owner:'p_owner',blackboard:()=>({recentBuilds:[{id:'tower',name:'Remembered tower'}]})};
  const view=await deck.controls.getSlowLoop();
  assert.equal(view.layers.find(l=>l.id==='L4').blackboard.recentBuilds[0].name,'Remembered tower');
});

test('native admitted chat without planner input stays waiting and Stop never attaches to the historical user turn', async t => {
  const { deck, emitted } = await nativeFixture(t);
  const snapshot = { version: 1, pos: { x: 1, y: 64, z: 2 }, look: { x: 0, y: 0, z: 1 }, looking_at: { x: 1, y: 64, z: 3, block: 'minecraft:stone' } };
  const admitted = await deck.controls.chat('look here', {}).catch(e => e);
  const user = emitted.find(e => e.type === 'chat.message' && e.data.role === 'user');
  assert.ok(user, 'chat admitted: ' + admitted?.message);
  {
    const xray = await deck.controls.getSlowLoop();
    const l3 = xray.layers.find(l => l.id === 'L3');
    assert.equal(l3.available, false);
    assert.equal(l3.message_id, undefined);
    assert.equal(l3.owner_snapshot, null);
  }
  emitted.length = 0;
  assert.equal(deck.controls.action('mc.stop', {}, 'h_a').accepted, true);
  await new Promise(setImmediate);
  const start = emitted.find(e => e.type === 'action.start' && e.data.op === 'mc.stop');
  assert.ok(start);
  assert.equal(start.data.message_id, undefined);
  void snapshot;
});

test('AIDE bus mc.stop is not attributed to the last historical user message', () => {
  const s = new Sidecar(); s.pinThread('t');
  const observe = observeController(s);
  s.emit('chat.message', { id: 'old-user', role: 'user', text: 'build', thread: 't' });
  const act = (id, actuator) => observe({ kind: 'event', name: 'adapter', event: { type: 'act', id,
    params: { request_id: id, actuator, body: 'h_a', args: {} } } });
  act('place-1', 'mc_place');
  act('stop-1', 'mc_stop');
  const start = id => s.snapshot().recent_events.find(e => e.type === 'action.start' && e.data.id === id);
  assert.equal(start('place-1').data.message_id, 'old-user');
  assert.equal(start('stop-1').data.message_id, undefined);
});
