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
async function setup(t, reply, { thoughtOnly = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-face-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), calls = [], hudLabels = [], sidecar = new Sidecar();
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
        if (thoughtOnly && event.kind === 'user.request') {
          options.onOutput({ type: 'product.thought', guest: 'product',
            action: { id: 'thought-status', correlation_id: event.correlation_id, args: { text: 'Checking the ground' } } });
          return;
        }
        if (thoughtOnly && event.kind === 'face.say') assert.fail('Thought reached Face');
        if (event.kind === 'user.request') options.onOutput({ type: 'speech.speak_chunk', guest: 'face',
          action: { id: `face:${event.correlation_id}`, correlation_id: event.correlation_id, args: { text: 'Face authored text' } } });
      } }),
  });
  t.after(async () => { await deck.close(); sidecar.close(); });
  const appear = () => connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  appear();
  return { deck, connector, sidecar, calls, appear, hudLabels };
}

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
  assert.ok(f.hudLabels.some(label => label?.includes('Moderated Paper text')));
});

test('a capped Face reply keeps full chat and a supplemental shown receipt', async t => {
  const f = await setup(t, () => ({ source: 'adapter', result: { status: 'done', code: 'shown',
    evidence: { shown: 'Face authored' } } }));
  f.connector.replyLimit = () => 13;
  await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls[0].args.text, 'Face authored');
  const [answer, shown] = f.sidecar.view.chat.filter(m => m.role === 'cogent');
  assert.equal(f.sidecar.view.chat.length, 3);
  assert.equal(answer.text, 'Face authored text');
  assert.equal(answer.receipt, undefined);
  assert.equal(shown.id, `shown:${answer.id}`);
  assert.equal(shown.text, 'Face authored');
  assert.equal(shown.receipt, true);
  assert.equal(shown.supplemental, true);
});

test('a local text refusal is not retried and browser text never claims shown', async t => {
  const f = await setup(t, () => ({ source: 'local', result: { status: 'cancelled', code: 'text_suppressed' } }));
  await f.deck.controls.chat('Hello'); await f.deck.products.get('h_pip').idle;
  assert.equal(f.calls.length, 1);
  assert.equal(f.sidecar.view.chat.at(-1).text, 'Face authored text');
  assert.equal(f.sidecar.view.chat.at(-1).receipt, undefined);
  f.deck.refresh();
  assert.ok(f.hudLabels.every(label => !label?.includes('Face authored text')));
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
  const thought = f.sidecar.view.chat.at(-1);
  assert.equal(thought.role, 'thought');
  assert.equal(thought.text, 'Checking the ground');
  assert.equal(thought.thread, f.sidecar.thread);
  assert.equal(thought.body, 'h_pip');
  assert.deepEqual(events.filter(e => e.data.text === thought.text).map(e => e.type), ['chat.thought']);
  assert.ok(f.hudLabels.every(label => !label?.includes(thought.text)));
});
