// Pure Node composition: Stop owns admission until its committed cancellation.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

async function setup(t, { retained = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-stop-admission-'));
  if (retained) {
    const scope = createHash('sha256').update(JSON.stringify({ world: 'default-local', owner: 'p_owner' })).digest('hex');
    mkdirSync(join(directory, 'coworld', scope, 'h_pip'), { recursive: true });
  }
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), calls = [], events = [];
  const stopEntered = deferred(), receipt = deferred(), cancelEntered = deferred(), commit = deferred();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    calls.push(op);
    if (op === 'mc.stop') { stopEntered.resolve(); return receipt.promise; }
    assert.equal(options.admit()(), true);
    return { source: 'adapter', result: { status: 'done', code: 'ok' } };
  };
  const chat = [];
  const sidecar = { thread: 'native-stop', view: {}, emit(type, value) {
    if (type === 'chat.message') chat.push(value.text);
  // Terminal diagnostics are expected for refused/receiptless requests.
  }, projectPresence() {}, error(e) { assert.ok(e.terminal?.reason, e.message); } };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one', CRAFTMAX_MODELS: 'one,two' }, directory,
    connector, sidecar, body: 'h_pip', owner: 'p_owner', modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => events,
      async event(_guest, event) {
        events.push(event.kind);
        if (event.kind === 'host.cancel') { cancelEntered.resolve(); await commit.promise; }
      } }),
  });
  t.after(() => deck.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { owner: { player: 'p_owner', online: true } },
  } } });
  return { controls: deck.controls, product: deck.products.get('h_pip'), calls, events, chat,
    stopEntered, receipt, cancelEntered, commit };
}

test('pending Stop permits selection but fences models, chat and direct work until host.cancel commits', async t => {
  const { controls, product, calls, events, stopEntered, receipt, cancelEntered, commit } = await setup(t);
  const selected = controls.getModels().selected;
  const next = { ...selected, slow: 'two' };
  const paused = controls.cancel();
  await stopEntered.promise;
  async function refused() {
    assert.equal(product.busy, events.includes('host.cancel'));
    assert.deepEqual(await controls.selectHelper('h_pip'), {body:'h_pip'});
    await assert.rejects(controls.setModels(next), /Wait for the active turn/);
    await assert.rejects(controls.chat('Too soon'), /busy/);
    assert.throws(() => controls.action('mc.follow', { player: 'p_owner' }), /Stop before replacing/);
    assert.deepEqual(controls.getModels().selected, selected);
    assert.deepEqual(calls, ['mc.stop']);
  }
  await refused(); // No active pump, but Paper has not confirmed Stop.
  receipt.resolve({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  await cancelEntered.promise;
  await refused(); // Paper confirmed; durable guest cancellation is still pending.
  commit.resolve();
  assert.equal((await paused).paused, true);
  await controls.setModels(next);
  await controls.selectHelper('h_pip');
  assert.equal(controls.action('mc.follow', { player: 'p_owner' }).accepted, true);
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['mc.stop', 'mc.follow']);
  product.close();
  assert.throws(() => controls.action('mc.follow', { player: 'p_owner' }), /Stop before replacing/);
  assert.equal((await controls.cancel()).paused, true);
  assert.deepEqual(calls, ['mc.stop', 'mc.follow', 'mc.stop']);
});

for (const operatorStop of ['cancel', 'direct']) {
  test(`${operatorStop} fences queued recovery chat while sharing a deferred Paper Stop receipt`, async t => {
    const { controls, product, calls, events, chat, stopEntered, receipt, cancelEntered, commit } =
      await setup(t, { retained: true });
    const pending = controls.chat('Queued before Stop');
    const rejected = assert.rejects(pending, /recovery chat cancelled by Stop/);
    await stopEntered.promise;
    let stopped;
    if (operatorStop === 'cancel') stopped = controls.cancel();
    else assert.equal(controls.action('mc.stop').accepted, true);
    receipt.resolve({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
    await cancelEntered.promise;
    assert.deepEqual(calls, ['mc.stop']);
    assert.deepEqual(chat, []);
    commit.resolve();
    await rejected;
    if (stopped) assert.equal((await stopped).paused, true);
    assert.deepEqual(calls, ['mc.stop']);
    assert.deepEqual(events, ['host.cancel']);
    assert.deepEqual(chat, []);

    assert.equal((await controls.chat('Fresh after Stop')).accepted, true);
    await product.idle;
    assert.deepEqual(events, ['host.cancel', 'user.request']);
    assert.deepEqual(chat, ['Fresh after Stop']);
  });
}
