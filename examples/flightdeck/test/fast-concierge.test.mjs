import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { buildFastPrompt, runConcierge, FAST_MAX_TURNS } from '../fast-concierge.mjs';
const tick = () => new Promise(setImmediate);
async function fixture(t, decide) {
  const directory = mkdtempSync(join(tmpdir(), 'concierge-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [], requests = [], calls = [], errors = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args) => {
    calls.push(op);
    return { source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: args.text } } };
  };
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner', body: 'h_pip',
    sidecar: { thread: 'fast', view: {}, snapshot: () => ({ chat: events.filter(([type]) => ['chat.message','shown'].includes(type)).map(([,data]) => data) }), shown(data) { events.push(['shown',data]); }, emit(type,data) { events.push([type,data]); }, projectPresence() {}, error(e) { errors.push(e); } },
    modelPort: { dispatch: async message => {
      assert.equal(message.payload.purpose, 'native-fast-concierge');
      assert.equal(message.payload.reasoningEffort, 'low');
      const text = JSON.parse(message.payload.prompt).owner_message;
      if (decide) return reply(decide(text, JSON.parse(message.payload.prompt)));
      return reply(/working on/.test(text) ? { face_reply: 'Building your house.' }
        : { face_reply: 'Got it!', route_slow: { mode: 'start', intent: text } });
    } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(guest, event) { if (event.kind === 'user.request' || event.kind === 'user.steer') { requests.push(event); await slow; } } }),
  });
  t.after(async () => { release(); await deck.close(); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', seq: 1, data: { name: 'Pip', owner: { player: 'p_owner', online: true } } } } });
  await tick();
  return { deck, calls, events, requests, release, errors };
}
test('active Slow build survives Fast status, with no new Slow request or Stop', async t => {
  const f = await fixture(t);
  await f.deck.controls.chat('Build a house'); await tick();
  const before = f.requests.length;
  assert.equal(before, 1);
  await f.deck.controls.chat('What are you working on?'); await tick();
  assert.equal(f.requests.length, before);
  assert.ok(!f.calls.includes('mc.stop'));
  assert.equal(f.calls.filter(op => op === 'mc.reply').length, 2);
  assert.ok(f.events.some(([type,data]) => type === 'bus' && data.event?.from === 'fast' && data.event?.to === 'face'));
});
test('build and edit acknowledgement precedes asynchronous Slow completion', async t => {
  const f = await fixture(t);
  for (const text of ['Build a house', 'Make the ceilings taller']) {
    const before = f.calls.length;
    const result = await f.deck.controls.chat(text);
    assert.equal(result.accepted, true);
    assert.equal(f.calls[before], 'mc.reply');
    await tick();
  }
  assert.ok(f.events.some(([type,data]) => type === 'bus' && data.event?.from === 'fast' && data.event?.to === 'slow'));
  assert.ok(JSON.stringify(f.requests).includes('[Fast concierge start] Build a house'));
  assert.ok(f.requests.every(e => e.payload.concierge_reply === 'Got it!'), 'delivered ack survives start and steering handoffs');
  f.release(); await tick();
  assert.deepEqual(f.errors, []);
});
test('clarification speaks once without Slow, then the owner answer routes resolved work', async t => {
  const intent = 'Dig the requested 5-by-5 hole, 20 tiles deep.';
  const f = await fixture(t, (text, prompt) => {
    assert.match(prompt.instruction, /waiting_on_user=true and route_slow=null/);
    if (text === '555-22') return { face_reply: 'How many blocks deep did you mean?', waiting_on_user: true,
      route_slow: { mode: 'start', intent: 'Dig a hole' } };
    assert.ok(prompt.recent_exchanges.some(h => h.text.includes('How many blocks deep')));
    return { face_reply: 'Got it, 20 deep.', waiting_on_user: false, route_slow: { mode: 'start', intent } };
  });
  await f.deck.controls.chat('555-22'); await tick();
  assert.equal(f.requests.length, 0);
  assert.equal(f.calls.filter(op => op === 'mc.reply').length, 1);
  assert.ok(!f.events.some(([type,data]) => type === 'bus' && data.event?.from === 'fast' && data.event?.to === 'slow'));
  await f.deck.controls.chat('Five by five, 20 tiles deep.'); await tick();
  assert.equal(f.requests.length, 1);
  assert.ok(JSON.stringify(f.requests).includes(intent));
});
test('waiting decision without prose cannot trigger the empty-decision Slow fallback', async () => {
  const result = await runConcierge({ text: 'garbled', dispatch: async () => reply({ waiting_on_user: true }) });
  assert.equal(result.decision.route_slow, null);
  assert.match(result.decision.face_reply, /clarify/);
});
const reply = decision => ({ kind: 'llm.reply', payload: { reply: decision } });
test('work acknowledgement prompt requires <=6 words without parroting phrasing or dimensions', () => {
  const { instruction, owner_message } = JSON.parse(buildFastPrompt({ text: 'Build a large house with a 50-by-50-block floor' }));
  assert.match(instruction, /2-6 words maximum \(never more than 6 words\)/);
  assert.match(instruction, /NEVER repeat the owner's phrasing or dimensions verbatim/);
  assert.match(instruction, /Preserve full task details in route_slow.intent/);
  for (const example of ['On it!', 'Building your house.', 'Got it — adding furniture.', 'Adding a rooftop unicorn.']) {
    assert.ok(instruction.includes(example));
    assert.ok(example.split(/\s+/).length <= 6);
  }
  assert.ok(!instruction.includes('50-by-50'));
  assert.ok(owner_message.includes('50-by-50'), 'task detail is retained as data');
});

test('tiny prompt excludes rich memory even with large world, timeline and catalog', () => {
  const context = { doing: { goal: 'Build a house' }, timeline: Array(50).fill('private timeline'), builds: Array(30).fill('private build'), skills: Array(40).fill('private skill'), history: Array(100).fill({ role: 'owner', text: '🙂'.repeat(5000) }) };
  const prompt = buildFastPrompt({ ...context, text: '🙂'.repeat(10000) });
  assert.ok(Buffer.byteLength(prompt) <= 10000);
  assert.ok(!prompt.includes('private'));
  assert.ok(JSON.parse(prompt).recent_exchanges.length <= 6);
});
test('at most two model turns and one read-only hop', async () => {
  let calls = 0, reads = 0;
  const result = await runConcierge({ text: 'remember?', dispatch: async () => { calls++; return reply({ load_context: { coglet: 'memory/world', query: 'house' } }); }, lookup: async () => { reads++; return 'house'; } });
  assert.equal(calls, FAST_MAX_TURNS); assert.equal(reads, 1); assert.equal(result.turns, 2);
});
test('status decision never requires Slow', async () => {
  const result = await runConcierge({ text: 'What are you working on?', context: { doing: { goal: 'house' } }, dispatch: async () => reply({ face_reply: 'Building your house.' }) });
  assert.equal(result.decision.route_slow, null);
  assert.equal(result.decision.face_reply, 'Building your house.');
});