import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { createSidecarHandler } from '../sidecar.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runConcierge } from '../fast-concierge.mjs';
import { nativeDeck } from '../native-deck.mjs';
import {until} from '../../../connector/test/endpoint.mjs';
import { FlightPrimitives } from '../flight-primitives.mjs';
import { nativeModels } from '../native-models.mjs';
import { createUsageLogger } from '../../../minds/model-port/usage.js';

const movementCommands = ['Do a little dance', 'Jump', 'Bounce', 'Orbit me', 'Spin'];
const commands = ['Destroy this tree.', 'Collect a hundred units of wood.', 'Build a cottage here.', 'Follow me.', 'Stop', ...movementCommands];
const turn = n => n.toString(16).padStart(32, '0');
test('offline: dispatched Fast prompt grounds Minecraft action-first routing', async t => {
  const primitives = new FlightPrimitives();
  t.after(() => primitives.close());
  let dispatched = 0;
  await runConcierge({ primitives, context: { addressed_body: 'pip' }, text: commands[0], correlation_id: turn(100),
    dispatch: async message => {
      dispatched++;
      assertMinecraftGrounding(message.payload.systemPrompt);
      return reply({ face_reply: { kind: 'ack', text: 'On it!' }, route_slow: { mode: 'start', intent: commands[0], context_hint: '' } });
    } });
  assert.equal(dispatched, 1);
});

test('live: Minecraft actions and playful movement route_slow without clarification', {
  skip: !process.env.OPENAI_API_KEY && !process.env.OPENROUTER_API_KEY ? 'No live provider key' : false,
  timeout: 5000,
}, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'concierge-live-'));
  const primitives = new FlightPrimitives();
  t.after(async () => { await primitives.close(); rmSync(directory, { recursive: true, force: true }); });
  // Same role selection and provider transport as the real Deck, no scripted backend.
  const usageLogger = createUsageLogger({ timers: false, log() {} });
  const port = await nativeModels({ env: process.env, directory, usageLogger });
  const started = performance.now();
  await Promise.all(commands.map(async (text, n) => {
    let calls = 0;
    const result = await runConcierge({ primitives, context: { addressed_body: `pip-${n}` }, text,
      correlation_id: turn(200 + n), timeoutMs: 3000,
      dispatch: async (message, options) => {
        calls++;
        assertMinecraftGrounding(message.payload.systemPrompt);
        const response = await port.dispatch(message, options);
        const decision = response.payload?.reply;
        assert.ok(decision?.route_slow, `${text}: ${JSON.stringify(decision)}`);
        assert.equal(decision.face_reply?.kind, 'ack', `${text}: no clarify/refusal`);
        return response;
      } });
    assert.equal(calls, 1, `${text}: no context/clarification loop`);
    assert.ok(result.decision.route_slow, `${text}: core must admit the route`);
    assert.equal(result.decision.route_slow.mode, text === 'Stop' ? 'cancel' : 'start', `${text}: routing mode`);
    assert.equal(result.decision.route_slow.intent, text, `${text}: preserve the owner's command and quantity`);
    assert.doesNotMatch(result.decision.face_reply ?? '', /couldn't assess|clarif/i);
  }));
  const elapsed = performance.now() - started, usage = usageLogger.snapshot();
  t.diagnostic(`${commands.length} real Fast routes in ${Math.round(elapsed)}ms; estimated USD=${usage.unknown_cost_calls ? 'unknown' : usage.estimated_usd}`);
  assert.ok(elapsed < 3000, `routing canary exceeded 3s: ${elapsed}ms`);
  if (!usage.unknown_cost_calls) assert.ok(usage.estimated_usd < 0.001, `routing canary exceeded $0.001: ${usage.estimated_usd}`);
});

// Inspect the actual system message emitted by the pinned core, not a copied
// test prompt or a mocked route_slow decision. Missing domain policy is fatal.
function assertMinecraftGrounding(system) {
  assert.match(system, /Minecraft/i, 'Fast must know this is Minecraft, not real-world destruction');
  assert.match(system, /Pip's fast concierge in Minecraft/i, 'Fast must know its named Minecraft helper role');
  assert.match(system, /route_slow/, 'clear commands must be handed to Slow');
  assert.match(system, /action.first/i, 'Fast must prefer action over clarification for clear commands');
  for (const command of movementCommands) assert.ok(system.includes(`"${command}"`), `${command}: explicit action example`);
  assert.match(system, /MUST route_slow for execution, not receive a refusal or a Factory capability-gap request/);
  assert.match(system, /mc\.goto waypoints grounded in the helper's live position/);
  assert.match(system, /Slow checks the addressed body's capabilities and adapter safety constraints/);
}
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
  const admissions = [], sidecar = { thread: 'fast', view: {}, snapshot: () => ({ chat: events.filter(([type]) => ['chat.message','shown'].includes(type)).map(([,data]) => data) }), shown(data) { events.push(['shown',data]); }, emit(type,data) { events.push([type,data]); }, projectPresence() {}, error(e) { errors.push(e); } };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner', body: 'h_pip',
    sidecar, createHud: () => ({ admitTurn: (turn,text) => admissions.push({turn,text}), syncHud() {}, voiceHud() {}, invalidate() {}, close() {} }),
    modelPort: { dispatch: async message => {
      assert.equal(message.payload.purpose, 'native-fast-concierge');
      assert.equal(message.payload.reasoningEffort, 'low');
      assertMinecraftGrounding(message.payload.systemPrompt);
      const text = JSON.parse(message.payload.prompt).request.intent;
      if (decide) return reply(decide(text, JSON.parse(message.payload.prompt), message.payload.systemPrompt));
      return reply(/working on/.test(text) ? { face_reply: {kind:'status',text:'Building your house.'} }
        : { face_reply: {kind:'ack',text:'Got it!'}, route_slow: { mode: 'start', intent: text, context_hint:'' } });
    } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(guest, event) { if (event.kind === 'user.request' || event.kind === 'user.steer') { requests.push(event); await slow; } } }),
  });
  t.after(async () => { release(); await deck.close(); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', seq: 1, data: { name: 'Pip', owner: { player: 'p_owner', online: true } } } } });
  await tick();
  return { deck, connector, calls, events, requests, release, errors, admissions, sidecar };
}
// Exercise the real HTTP and PCM admission paths, with only model/guest execution injected.
for (const source of ['web', 'voice']) for (const fallback of [false, true])
test(`${source}: live owner.snapshot grounds Fast and ${fallback ? 'fallback' : 'route_slow'} Slow`, { timeout: 3000 }, async t => {
  const prompts = [];
  const f = await fixture(t, (text, prompt) => {
    prompts.push(prompt);
    if (fallback) throw Error('provider unavailable');
    // An observation arriving during inference must not change this turn's grounding.
    observe({ ...snapshot, looking_at: { x: 999, y: 76, z: 14 } });
    return { face_reply:{kind:'ack',text:'On it!'}, route_slow: { mode: 'start', intent: text,context_hint:'' } };
  });
  const snapshot = { version: 1, captured_at: 123, pos: { x: 78, y: 76, z: 14 },
    looking_at: { x: 80, y: 76, z: 14 }, yaw: 0, pitch: 0,
    look: { x: 1, y: 0, z: 0 }, entity: null, under_feet: null };
  let seq = 1;
  const observe = value => f.connector.emit('notification', { server: 'paper', message: {
    method: 'mc.state', params: { body: 'h_pip', seq: ++seq,
      data: { owner: { player: 'p_owner', online: true, snapshot: value } } } } });
  observe(snapshot);
  const sidecar = { thread: 'fast', view: {} };
  let handler;
  const server = createServer((req, res) => handler(req, res));
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const text = 'Build a furnished cottage here';
  handler = createSidecarHandler(sidecar, { origin, ...f.deck.controls,
    voice: { transcribe: async () => text } });
  const response = await fetch(origin + (source === 'voice' ? '/api/voice/pcm' : '/api/chat'), {
    method: 'POST', signal: t.signal, headers: { origin,
      'content-type': source === 'voice' ? 'application/x-ndjson' : 'application/json',
      ...(source === 'voice' ? { 'x-craftmax-voice-turn': 'v1' } : {}) },
    body: source === 'voice' ? JSON.stringify({ type: 'pcm', audio: 'AAA=' }) + '\n' +
      JSON.stringify({ type: 'commit' }) + '\n' : JSON.stringify({ text }),
  });
  assert.equal(response.status, 200);
  const result = source === 'voice' ? (await response.text()).trim().split('\n').map(JSON.parse).at(-1) : await response.json();
  assert.equal(result.accepted, true, JSON.stringify(result));
  await tick();
  assert.equal(prompts.length, 1);
  assert.deepEqual(JSON.parse(prompts[0].owner_state).position, snapshot.pos);
  assert.deepEqual(JSON.parse(prompts[0].owner_state).gaze, snapshot.looking_at);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(JSON.parse(f.requests[0].payload.owner_snapshot_json), snapshot);
});
test('captured in-game snapshot takes precedence over the live state snapshot', async t => {
  const captured = { pos: { x: 1, y: 70, z: 2 }, looking_at: { x: 3, y: 70, z: 2 } };
  const f = await fixture(t, (text, prompt) => {
    assert.deepEqual(JSON.parse(prompt.owner_state).position, captured.pos);
    assert.deepEqual(JSON.parse(prompt.owner_state).gaze, captured.looking_at);
    return { face_reply:{kind:'ack',text:'On it!'}, route_slow: { mode: 'start', intent: text,context_hint:'' } };
  });
  f.connector.emit('notification', { server: 'paper', message: { method: 'mc.state', params: {
    body: 'h_pip', seq: 2, data: { owner: { player: 'p_owner', online: true,
      snapshot: { pos: { x: 999, y: 76, z: 14 } } } } } } });
  f.connector.emit('notification', { server: 'paper', message: { method: 'mc.heard', params: {
    body: 'h_pip', seq: 3, data: { player: 'p_owner', text: 'Build here', owner_snapshot: captured } } } });
  await until(()=>f.requests.length===1);
  assert.equal(f.requests.length, 1);
  assert.deepEqual(JSON.parse(f.requests[0].payload.owner_snapshot_json), captured);
});
for (const text of movementCommands) test(`offline: ${text} reaches Slow with original intent`, async t => {
  const f = await fixture(t, intent => ({ face_reply: { kind: 'ack', text: 'On it!' },
    route_slow: { mode: 'start', intent, context_hint: 'Compose grounded mc.goto waypoints.' } }));
  await f.deck.controls.chat(text);
  await until(() => f.requests.length === 1);
  assert.equal(f.requests[0].payload.intent, text);
  assert.ok(!f.calls.includes('mc.goto'), 'Fast only hands off; Slow owns movement');
  assert.equal(f.errors.length, 0);
});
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
    await tick();
    assert.equal(f.calls[before], 'mc.reply');
  }
  assert.ok(f.events.some(([type,data]) => type === 'bus' && data.event?.from === 'fast' && data.event?.to === 'slow'));
  assert.equal(f.requests[0].payload.intent, 'Build a house');
  assert.ok(!JSON.stringify(f.requests).includes('[Fast concierge'));
  assert.ok(f.requests.every(e => e.payload.concierge_reply === 'Got it!'), 'delivered ack survives start and steering handoffs');
  f.release(); await tick();
  // The injected host returns no completion receipt; acknowledgements alone
  // must not fabricate successful work when Slow settles without progress.
  assert.equal(f.errors.length, 1);
  assert.equal(f.errors[0].terminal.reason, 'no_progress');
});
test('clarification speaks once without Slow, then the owner answer routes resolved work', async t => {
  const intent = 'Dig the requested 5-by-5 hole, 20 tiles deep.';
  const f = await fixture(t, (text, prompt) => {
    if (text === '555-22') return { face_reply: {kind:'clarify',text:'How many blocks deep did you mean?'},
      route_slow: { mode: 'start', intent: 'Dig a hole' } };
    assert.ok(JSON.stringify(prompt).includes('How many blocks deep'));
    return { face_reply: {kind:'ack',text:'Got it, 20 deep.'}, route_slow: { mode: 'start', intent,context_hint:'' } };
  });
  await f.deck.controls.chat('555-22'); await tick();
  assert.equal(f.requests.length, 0);
  assert.equal(f.calls.filter(op => op === 'mc.reply').length, 1);
  assert.ok(!f.events.some(([type,data]) => type === 'bus' && data.event?.from === 'fast' && data.event?.to === 'slow'));
  await f.deck.controls.chat('Five by five, 20 tiles deep.'); await tick();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].payload.intent, 'Five by five, 20 tiles deep.');
});
test('Fast handoff keeps HUD, request memory and timeline text clean for start and steering', async t => {
  const f = await fixture(t, text => ({ face_reply: { kind:'ack', text:'On it!' },
    route_slow: { mode:text === 'Make it blue.' ? 'steer' : 'start', intent:'Resolved private intent', context_hint:'Private context' } }));
  await f.deck.controls.chat('Build a unicorn sculpture.', {}, 'voice-start');
  // Fast acknowledges before the deferred Slow handoff. Wait for actual
  // admission, not a fixed number of event-loop ticks, before reading memory
  // or sending the next utterance as steering of the active request.
  await until(() => f.requests.length === 1 && f.admissions.some(a => a.turn === 'voice-start'));
  await f.deck.controls.chat('Make it blue.', {}, 'voice-steer');
  await until(() => f.admissions.some(a => a.turn === 'voice-steer'));
  assert.ok(f.admissions.length >= 2);
  assert.ok(f.admissions.every(a => ['Build a unicorn sculpture.', 'Make it blue.'].includes(a.text)));
  const memory = f.sidecar.memoryContext.requestMemory.snapshot();
  assert.equal(memory.requests[0].text, 'Build a unicorn sculpture.');
  assert.ok(!JSON.stringify(memory).includes('Private context'));
  assert.ok(!JSON.stringify(f.events.filter(([type]) => ['chat.message','memory.timeline'].includes(type))).includes('Resolved private intent'));
  assert.ok(!JSON.stringify(f.events).includes('[Fast concierge'));
  f.release(); await tick(); await tick();
  assert.deepEqual(f.requests.map(e => e.payload.intent ?? e.payload.text), ['Build a unicorn sculpture.', 'Make it blue.']);
});
const reply = decision => ({ kind: 'llm.reply', payload: { reply: decision } });
const minecraftCommands = ['Destroy this tree.', 'Collect some wood for me.',
  'Collect a hundred units of wood.', 'Yes, do it.'];
for (const text of minecraftCommands) {
  test(`Minecraft policy and core handoff: ${text}`, async t => {
    const f = await fixture(t, (intent, prompt, system) => {
      assert.match(system, /Pip's fast concierge in Minecraft/);
      assert.match(system, /owner always has full authority/);
      assert.match(system, /MUST immediately return face_reply/);
      assert.match(system, /"Yes, do it\." confirms/);
      assert.match(system, /adapter's owner, claim, material and safety checks/);
      return {face_reply:{kind:'ack',text:'On it now.'},
        route_slow:{mode:'start',intent,context_hint:''}};
    });
    await f.deck.controls.chat(text);
    await until(() => f.requests.length === 1);
    assert.equal(f.requests[0].payload.intent, text);
    assert.equal(f.requests[0].payload.concierge_reply, 'On it now.');
    assert.deepEqual(f.errors, []);
  });
  test(`core FALLBACK cannot drop owner command: ${text}`, async t => {
    const f = await fixture(t, () => ({unexpected:'malformed model output'}));
    await f.deck.controls.chat(text);
    await until(() => f.requests.length === 1);
    assert.equal(f.requests[0].payload.intent, text);
    assert.equal(f.requests[0].payload.concierge_reply, 'On it now.');
    assert.ok(!JSON.stringify(f.events).includes("I couldn't assess that request."));
  });
}
test('fallback recovery is bounded, preserves original input, and does not route empty input', async () => {
  for (const busy of [false, true]) for (const text of [...minecraftCommands, 'What are you doing?', 'Good morning.', '  ']) {
    const ops = [];
    const primitives = {async request(command) {
      ops.push(command.op);
      return {actions:[{capability:'face.say',args:{text:"I couldn't assess that request."}}]};
    }};
    const result = await runConcierge({primitives,dispatch:()=>{throw Error('no inference expected');},
      context:{addressed_body:'pip',busy},text,correlation_id:'fallback-test'});
    assert.deepEqual(ops, ['concierge','concierge_close']);
    assert.deepEqual(result.decision.route_slow, text.trim()
      ? {mode:busy ? 'steer' : 'start',intent:text,context_hint:''} : null);
    if (busy && text.trim()) assert.equal(result.decision.face_reply, 'Let me check.');
  }
});
