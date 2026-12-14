// Native Face projection uses Connector's ordinary owner text gate, never a bypass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { Sidecar } from '../sidecar.mjs';

const tick = () => new Promise(setImmediate);
async function setup(t, reply, { thoughtOnly = false, faceText = 'Face authored text', reusedActionId = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-face-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), calls = [], hudLabels = [], requests = [], sidecar = new Sidecar();
  sidecar.pinThread('native-face');
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    calls.push({ op, body, args, options });
    if (op === 'mc.stop') return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    return reply();
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one' }, directory, connector, sidecar,
    body: 'h_pip', owner: 'p_owner', modelPort: { dispatch() { throw Error('unexpected inference'); } },
    createHud: () => ({ syncHud(view) { hudLabels.push(JSON.stringify(view.presence)); }, admitTurn() {}, invalidate() {}, close() {} }),
    createHost: options => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(_guest, event) {
        if (event.kind === 'user.request') requests.push(event.payload);
        if (thoughtOnly && event.kind === 'user.request') {
          options.onOutput({ type: 'product.thought', guest: 'product',
            action: { id: 'thought-status', correlation_id: event.correlation_id, args: { text: 'Checking the ground' } } });
          return;
        }
        if (thoughtOnly && event.kind === 'face.say') assert.fail('Thought reached Face');
        if (event.kind === 'user.request') options.onOutput({ type: 'speech.speak_chunk', guest: 'face',
          action: { id: reusedActionId ? 'face-1' : `face:${event.correlation_id}`, correlation_id: event.correlation_id, args: { text: faceText } } });
      } }),
  });
  t.after(async () => { await deck.close(); sidecar.close(); });
  const appear = () => connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  appear();
  return { deck, connector, sidecar, calls, appear, hudLabels, requests };
}

test('twenty-four multi-turn chat entries survive reused guest action IDs', async t => {
  const f = await setup(t, () => ({source:'adapter',result:{status:'done',code:'shown',evidence:{shown:'Reply'}}}), {reusedActionId:true});
  for(let i=0;i<12;i++) {
    await f.deck.controls.chat(`Question ${i}`);
    const product = f.deck.products.get('h_pip');
    // idle belongs to the inner guest pump. Let chat() finish its turn cleanup
    // before the next independent question; otherwise it is correctly a steer.
    for (const deadline = Date.now() + 5000; product.turnBusy && Date.now() < deadline;) await tick();
    assert.equal(product.turnBusy, false, 'previous chat turn completed');
  }
  assert.equal(f.sidecar.snapshot().chat.length,24);
  assert.equal(new Set(f.sidecar.snapshot().chat.map(m=>m.id)).size,24);
  assert.equal(f.sidecar.snapshot().chat[0].text,'Question 0');
});

test('only exact adapter shown evidence is projected with a receipt badge', async t => {
  const f = await setup(t, () => ({ source: 'adapter', result: { status: 'done', code: 'shown',
    evidence: { shown: 'Moderated Paper text', moderation: 'passed' } } }));
  await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].op, 'mc.reply');
  assert.equal(f.calls[0].args.text, 'Face authored text');
  assert.equal(f.calls[0].options.hostGrounding, undefined);
  assert.equal(f.calls[0].options.admit()(), true);
  const message = f.sidecar.view.chat.at(-1);
  assert.equal(message.text, 'Moderated Paper text');
  assert.equal(message.receipt, true);
  assert.equal(message.supplemental, undefined);
  assert.equal(message.source, 'adapter');
  assert.ok(f.hudLabels.every(label => label === undefined));
  assert.equal(f.sidecar.view.presence.label, 'Moderated Paper text');
  const timeline = f.deck.products.get('h_pip').timeline;
  assert.deepEqual(timeline.entries.filter(e => e.category === 'chat' && e.data.role === 'self').map(e => e.data.text), ['Moderated Paper text']);
});

test('a capped Face reply keeps full chat and exact shown evidence in one bubble', async t => {
  const f = await setup(t, () => ({ source: 'adapter', result: { status: 'done', code: 'shown',
    evidence: { shown: 'Face authored' } } }));
  f.connector.replyLimit = () => 13;
  await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls[0].args.text, 'Face authored');
  const answers = f.sidecar.view.chat.filter(m => m.role === 'cogent');
  assert.equal(answers.length, 1);
  assert.equal(f.sidecar.view.chat.length, 2);
  assert.equal(answers[0].text, 'Face authored text');
  assert.equal(answers[0].receipt, false);
  assert.equal(answers[0].shown_text, 'Face authored');
  assert.equal(answers[0].supplemental, undefined);
  assert.deepEqual(f.deck.products.get('h_pip').timeline.entries.filter(e => e.data.role === 'self').map(e => e.data.text), ['Face authored']);
});

test('a local text refusal is not retried and browser text never claims shown', async t => {
  const f = await setup(t, () => ({ source: 'local', result: { status: 'cancelled', code: 'text_suppressed' } }));
  await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls.length, 1);
  assert.equal(f.sidecar.view.chat.at(-1).text, 'Face authored text');
  assert.equal(f.sidecar.view.chat.at(-1).receipt, undefined);
  f.deck.refresh();
  assert.ok(f.hudLabels.every(label => !label?.includes('Face authored text')));
  assert.equal(f.deck.products.get('h_pip').timeline.entries.filter(e => e.data.role === 'self').length, 0);
});

test('Stop retires in-flight Face send admission and prevents late receipt projection', async t => {
  let resolve;
  const pending = new Promise(r => { resolve = r; });
  const f = await setup(t, () => pending);
  await f.deck.controls.chat('Hello'); await tick();
  const final = f.calls[0].options.admit();
  assert.equal(final(), true);
  const stopped = f.deck.controls.cancel();
  assert.equal(final(), false);
  resolve({ source: 'adapter', result: { status: 'done', code: 'shown', evidence: { shown: 'Late text' } } });
  assert.equal((await stopped).paused, true);
  assert.equal(f.sidecar.view.chat.filter(m => m.role === 'cogent').length, 0);
  assert.deepEqual(f.calls.map(c => c.op), ['mc.reply', 'mc.stop']);
});

test('native operational thought is a Flightdeck-only chat.thought event', async t => {
  const f = await setup(t, () => assert.fail('Thought reached Minecraft'), { thoughtOnly: true });
  const events = [], emit = f.sidecar.emit.bind(f.sidecar);
  f.sidecar.emit = (type, data, authority) => {
    events.push({ type, data });
    return emit(type, data, authority);
  };
  await f.deck.controls.chat('Build a platform'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls.length, 0);
  const thought = f.sidecar.view.thoughts.at(-1);
  assert.deepEqual(f.sidecar.view.chat.map(message => message.role), ['user']);
  assert.equal(thought.role, 'thought');
  assert.equal(thought.text, 'Checking the ground');
  assert.equal(thought.thread, f.sidecar.thread);
  assert.equal(thought.body, 'h_pip');
  assert.deepEqual(events.filter(e => e.data.text === thought.text).map(e => e.type), ['chat.thought']);
  assert.ok(f.hudLabels.every(label => !label?.includes(thought.text)));
});

test('only authenticated in-game owner chat carries its captured snapshot', async t => {
  const f = await setup(t, () => assert.fail('Unexpected reply'), { thoughtOnly: true });
  const snapshot = { version: 1, captured_at: 123, pos: { x: 1.25, y: 70, z: 0 },
    yaw: 0, pitch: 0, look: { x: 0, y: 0, z: 1 }, looking_at: null, entity: null, under_feet: null };
  function heard(server, player, seq, owner_snapshot) {
    f.connector.emit('notification', { server, message: { method: 'mc.heard',
      params: { body: 'h_pip', seq, data: { player, text: 'Clear this', owner_snapshot } } } });
  }
  heard('other', 'p_owner', 1, snapshot);
  heard('paper', 'p_other', 2, snapshot);
  heard('paper', 'p_owner', undefined, snapshot);
  await tick();
  assert.equal(f.requests.length, 0);
  heard('paper', 'p_owner', 3, snapshot);
  for (const deadline = Date.now() + 5000; !f.requests.length && Date.now() < deadline;)
    await new Promise(resolve => setTimeout(resolve, 10));
  await f.deck.products.get('h_pip').idle;
  assert.deepEqual(JSON.parse(f.requests[0].owner_snapshot_json), snapshot);
  heard('paper', 'p_owner', 4);
  for (const deadline = Date.now() + 5000; f.requests.length < 2 && Date.now() < deadline;)
    await new Promise(resolve => setTimeout(resolve, 10));
  await f.deck.products.get('h_pip').idle;
  await f.deck.controls.chat('Clear this');
  await f.deck.products.get('h_pip').idle;
  assert.equal(f.requests.length, 3);
  assert.ok(f.requests.slice(1).every(request => !Object.hasOwn(request, 'owner_snapshot_json')));
});

test('transient thoughts have a separate retention limit from persisted dialogue', t => {
  const sidecar = new Sidecar(2);
  t.after(() => sidecar.close());
  sidecar.pinThread('thread');
  const writes = [];
  sidecar.persistChat = messages => writes.push(messages.map(message => message.id));
  function emit(type, id, role) {
    sidecar.emit(type, { thread: 'thread', id, role, text: id });
  }
  emit('chat.message', 'owner', 'user');
  emit('chat.message', 'reply', 'cogent');
  for (const id of ['first', 'second', 'third']) emit('chat.thought', id, 'thought');
  assert.deepEqual(writes, [['owner'], ['owner', 'reply']]);
  assert.deepEqual(sidecar.snapshot().chat.map(message => message.id), ['owner', 'reply']);
  assert.deepEqual(sidecar.snapshot().thoughts.map(message => message.id), ['second', 'third']);
  emit('chat.message', 'next', 'user');
  assert.deepEqual(writes.at(-1), ['reply', 'next']);
});

for (const capped of [false, true]) {
  test(`multi-line Face reply has one mc.reply and one chat emission, capped=${capped}`, async t => {
    const text = 'The first floor is ready.\n\nI am adding the next floor.';
    const f = await setup(t, () => ({source:'adapter',result:{status:'done',code:'shown',
      evidence:{shown:capped ? 'The first floor is ready.' : text.replace(/\s+/g, ' ')}}}), {faceText:text});
    if (capped) f.connector.replyLimit = () => 25;
    const frames = [];
    f.sidecar.clients.add({writableLength:0,write(frame) {frames.push(frame);return true;},end() {}});
    await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
    assert.equal(f.calls.filter(c => c.op === 'mc.reply').length, 1);
    assert.equal(f.sidecar.view.chat.filter(m => m.role === 'cogent').length, 1);
    assert.equal(frames.filter(frame => frame.includes('event: chat.message') && frame.includes('"role":"cogent"')).length, 1);
    const answer = f.sidecar.view.chat.at(-1);
    assert.equal(answer.text, capped ? text : text.replace(/\s+/g, ' '));
    assert.equal(answer.receipt, !capped);
  });
}
