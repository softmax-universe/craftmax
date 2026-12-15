// Offline Deck composition with held provider/guest boundaries, not world proof.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { FlightPrimitives } from '../flight-primitives.mjs';

const tick = () => new Promise(setImmediate);
async function until(check) {
  const start = performance.now();
  while (!check()) { assert.ok(performance.now() - start < 2000, 'condition timed out'); await tick(); }
}

for (const fallback of [false, true]) test(`busy covers acknowledgements and Fast-to-Slow handoff (fallback=${fallback})`, async t => {
  t.mock.method(FlightPrimitives.prototype, 'request', async r => r.op === 'concierge'
    ? { requests: [{ id: 'fast', input: { system: 'policy', user: '{}' } }] }
    : r.op === 'concierge_reply' ? { actions: [{ capability: 'face.say', args: { text: 'Moving to you now.' } },
      { capability: 'slow.route', args: { mode: 'start', intent: 'come here' } }] } : {});
  const directory = mkdtempSync(join(tmpdir(), 'concierge-busy-'));
  const fast = Promise.withResolvers(), guest = Promise.withResolvers();
  const connector = new EventEmitter(), statuses = [], replies = [], errors = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    assert.equal(options.admit()(), true);
    if (op === 'mc.reply') replies.push(args.text);
    return { source: 'adapter', result: { status: 'done', code: op === 'mc.stop' ? 'stopped' : 'shown', evidence: { shown: args.text } } };
  };
  const sidecar = { thread: 'busy', view: {}, projectPresence() {}, shown() {},
    snapshot: () => ({ chat: [] }), error: e => errors.push(e.message),
    emit(type, value) {
      if (type === 'state.update') { Object.assign(this.view, value); statuses.push(value.status); }
    } };
  let entered = false;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, sidecar,
    body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async () => {
      await fast.promise;
      if (fallback) throw Error('provider offline');
      return { kind: 'llm.reply', payload: { reply: {
        face_reply: { kind: 'ack', text: 'Moving to you now.' },
        route_slow: { mode: 'start', intent: 'come here', context_hint: '' },
      } } };
    } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(_guest, event) {
        if (event.kind === 'user.request') { entered = true; await guest.promise; }
      } }),
  });
  t.after(async () => { fast.resolve(); guest.resolve(); await deck.close(); rmSync(directory, { recursive: true, force: true }); });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { name: 'Pip', owner: { player: 'p_owner', online: true } },
  } } });
  const pending = deck.controls.chat('come here');
  await until(() => replies.length > 0);
  assert.equal(sidecar.view.status.busy, true, 'an acknowledgement must not look like settled work');
  const start = statuses.length;
  fast.resolve();
  await until(() => entered);
  assert.ok(statuses.slice(start).length > 0);
  assert.ok(statuses.slice(start).every(s => s.busy), 'no idle publication between Fast and guest admission');
  assert.equal(sidecar.view.status.busy, true, 'guest turn remains busy');
  guest.resolve();
  assert.equal((await pending).accepted, true);
  await until(() => sidecar.view.status.busy === false);
});
