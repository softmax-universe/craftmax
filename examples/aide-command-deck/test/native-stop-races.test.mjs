import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const body = 'h_pip';
const owner = { player: 'p_owner', online: true, stop_epoch: 'before' };
const stopReceipt = { source: 'adapter', result: { status: 'done', code: 'stopped' } };
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function setup(t, { retained = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-stop-races-'));
  if (retained) mkdirSync(join(directory, body));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter();
  const calls = [], guestEvents = [], errors = [], chats = [];
  const entered = deferred(), receipt = deferred();
  connector.routes = new Map([[body, { server: 'paper', generation: 1 }]]);
  connector.act = async (op, _body, _args, options) => {
    calls.push(op);
    assert.equal(options.admit()(), true);
    if (op === 'mc.stop') {
      entered.resolve();
      return receipt.promise;
    }
    return { source: 'adapter', result: { status: 'done', code: 'arrived' } };
  };
  const deck = await nativeDeck({
    env: { LLM_MODEL: 'test' }, directory, connector, body, owner: owner.player,
    sidecar: {
      thread: 'native-stop-races', view: {}, projectPresence() {},
      error: error => errors.push(error.message),
      emit(type, value) {
        if (type === 'chat.message') chats.push(value.text);
      },
    },
    modelPort: { dispatch: async () => { throw Error('Unexpected model call'); } },
    createHost: ({ onOutput }) => ({
      boot: async () => {}, close() {}, trace: () => [],
      async event(guest, event) {
        if (event.kind === 'host.cancel' || event.kind === 'user.request') guestEvents.push(event.kind);
        if (event.kind === 'user.request' && event.payload.intent === 'Establish a lease') {
          onOutput({ guest, type: 'minecraft.act', record_hash: 'a'.repeat(64),
            action: { id: 'b'.repeat(32), correlation_id: event.correlation_id,
              args: { op: 'mc.goto', args_json: '{}' } } });
        }
      },
    }),
  });
  t.after(() => deck.close());
  let seq = 0;
  const notify = (method, data) => connector.emit('notification', {
    server: 'paper', message: { method, params: { body, seq: ++seq, data } },
  });
  notify('body.appeared', { owner });
  return { deck, controls: deck.controls, product: deck.products.get(body),
    calls, guestEvents, errors, chats, entered, receipt, notify };
}

test('a delayed Deck Stop receipt is superseded by in-game Stop and matching state', async t => {
  const f = await setup(t);
  const pending = f.controls.cancel();
  await f.entered.promise;
  f.notify('body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  f.notify('mc.state', { owner });
  assert.equal(f.deck.isLive(body), false);
  assert.equal(f.product.current(f.product.epoch), false);
  f.notify('mc.state', { owner: { ...owner, stop_epoch: 'after' } });
  assert.equal(f.deck.isLive(body), true);
  assert.equal(f.product.current(f.product.epoch), true);
  f.receipt.resolve(stopReceipt);
  const result = await pending;
  assert.equal(result.paused, false);
  assert.equal(result.superseded, true);
  assert.deepEqual(f.guestEvents, []);

  assert.equal((await f.controls.chat('Fresh after in-game Stop')).accepted, true);
  await new Promise(setImmediate);
  assert.deepEqual(f.guestEvents, ['host.cancel', 'user.request']);
  assert.deepEqual(f.calls, ['mc.stop']);
  assert.deepEqual(f.errors, []);
});

for (const retained of [false, true]) {
  for (const explicit of ['cancel', 'direct']) {
    test(`${explicit} cancels queued ${retained ? 'restart' : 'same-route rejoin'} chat on a shared Stop receipt`, async t => {
      const f = await setup(t, { retained });
      if (!retained) {
        await f.controls.chat('Establish a lease');
        await new Promise(setImmediate);
        assert.deepEqual(f.calls, ['mc.goto']);
        f.guestEvents.length = 0;
        f.chats.length = 0;
        f.notify('mc.state', { owner: { ...owner, online: false } });
        f.notify('mc.state', { owner });
      }

      const queued = f.controls.chat('Queued before explicit Stop');
      const rejected = retained ? assert.rejects(queued, /recovery chat cancelled by Stop/) : undefined;
      await f.entered.promise;
      const paused = explicit === 'cancel' ? f.controls.cancel() : undefined;
      if (explicit === 'direct') assert.equal(f.controls.action('mc.stop').accepted, true);
      assert.deepEqual(f.guestEvents, []);
      f.receipt.resolve(stopReceipt);
      if (paused) assert.equal((await paused).paused, true);
      await rejected;
      await new Promise(setImmediate);
      assert.deepEqual(f.guestEvents, ['host.cancel']);
      assert.deepEqual(f.calls, retained ? ['mc.stop'] : ['mc.goto', 'mc.stop']);
      assert.deepEqual(f.errors, retained ? [] : ['Native recovery chat cancelled by Stop']);

      assert.equal((await f.controls.chat('Fresh after explicit Stop')).accepted, true);
      await new Promise(setImmediate);
      assert.deepEqual(f.guestEvents, ['host.cancel', 'user.request']);
      assert.equal(f.chats.at(-1), 'Fresh after explicit Stop');
    });
  }
}
