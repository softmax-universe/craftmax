import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';
import { until } from '../../../connector/test/endpoint.mjs';

const body = 'h_pip';
const owner = { player: 'p_owner', online: true, stop_epoch: 'before' };
const stopReceipt = { source: 'adapter', result: { status: 'done', code: 'stopped' } };
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

async function setup(t, { retained = false, discovery = false, delayDispatch = false,
  stopAtAppearance = false, holdHud = false, failFirstCancel = false, holdGoto = false, retryStop = false } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-stop-races-'));
  if (retained) {
    const scope = createHash('sha256').update(JSON.stringify({ world: 'default-local', owner: owner.player })).digest('hex');
    mkdirSync(join(directory, 'coworld', scope, body), { recursive: true });
  }
  const connector = new EventEmitter();
  const calls = [], guestEvents = [], errors = [], chats = [], statuses = [];
  const entered = deferred(), receipt = deferred(), boot = deferred(), bootEntered = deferred();
  const dispatchEntered = deferred(), dispatch = deferred();
  const gotoReceipt = deferred();
  const hudEntered = deferred(), hudRelease = deferred(), hudAdmission = deferred(), retryReceipt = deferred();
  let deck, bootStarted = false, hostCloses = 0, hostFailure;
  t.after(async () => {
    boot.resolve();
    dispatch.resolve();
    receipt.resolve(stopReceipt);
    gotoReceipt.resolve({ source: 'adapter', result: { status: 'done', code: 'arrived' } });
    retryReceipt.resolve(stopReceipt);
    hudRelease.resolve();
    await deck?.close();
    rmSync(directory, { recursive: true, force: true });
  });
  connector.routes = new Map([[body, { server: 'paper', generation: 1 }]]);
  connector.act = async (op, target, args, options) => {
    assert.equal(target, body);
    const fence = options.admit();
    if (op === 'mc.stop') {
      assert.deepEqual(args, {});
      assert.equal(options.safetyStop, true);
      dispatchEntered.resolve();
      if (delayDispatch) await dispatch.promise;
    }
    if (!fence()) return { source: 'local', error: { code: 'not_found' } };
    calls.push(op);
    if (op === 'mc.stop') {
      entered.resolve();
      return (failFirstCancel || retryStop) && calls.length > 1 ? retryReceipt.promise : receipt.promise;
    }
    if (op === 'mc.goto' && holdGoto) return gotoReceipt.promise;
    return { source: 'adapter', result: { status: 'done', code: 'arrived' } };
  };
  deck = await nativeDeck({
    env: { LLM_MODEL: 'test' }, directory, connector, body: discovery ? undefined : body, owner: owner.player,
    sidecar: {
      thread: 'native-stop-races', view: {}, projectPresence() {},
      error: error => errors.push(error.message),
      emit(type, value) {
        if (type === 'chat.message') chats.push(value.text);
        if (type === 'state.update') statuses.push(value.status);
      },
    },
    modelPort: { dispatch: async () => { throw Error('Unexpected model call'); } },
    createHud: holdHud ? (target, capture) => ({
      admitTurn() {}, syncHud() {},
      async close() {
        const admit = capture(target, { clear: true });
        hudEntered.resolve(admit);
        await hudRelease.promise;
        hudAdmission.resolve(admit());
      },
    }) : undefined,
    createHost: ({ onOutput, onFailure }) => ({
      async boot() {
        hostFailure ??= onFailure;
        bootStarted = true;
        bootEntered.resolve();
        if (discovery) await boot.promise;
      },
      close() { hostCloses++; }, trace: () => [],
      async event(guest, event) {
        if (['host.cancel', 'user.request', 'body.receipt'].includes(event.kind)) guestEvents.push(event.kind);
        if (failFirstCancel && event.kind === 'host.cancel' && guestEvents.length === 1)
          throw Error('First guest cancellation failed');
        if (holdHud && event.kind === 'host.cancel')
          onOutput({ guest, type: 'product.report', action: { status: 'cancelled' } });
        if (event.kind === 'user.request' && event.payload.intent === 'Establish a lease') {
          onOutput({ guest, type: 'minecraft.act', record_hash: 'a'.repeat(64),
            action: { id: 'b'.repeat(32), correlation_id: event.correlation_id,
              args: { op: 'mc.goto', args_json: '{}' } } });
        }
      },
    }),
  });
  let seq = 0;
  const notify = (method, data) => connector.emit('notification', {
    server: 'paper', message: { method, params: { body, seq: ++seq, data } },
  });
  notify('body.appeared', { owner });
  if (stopAtAppearance) assert.equal(bootStarted, false);
  const appearanceStop = stopAtAppearance ? deck.controls.cancel() : undefined;
  return { deck, controls: deck.controls, product: deck.products.get(body),
    calls, guestEvents, errors, chats, statuses, entered, receipt, notify, connector,
    boot, bootEntered, dispatchEntered, dispatch, appearanceStop, gotoReceipt,
    hudEntered, hudRelease, hudAdmission, retryReceipt, hostCloses: () => hostCloses, failHost: () => hostFailure() };
}

test('same-route rejoin recovers fresh chat while the retired goto receipt is held', { timeout: 2000 }, async t => {
  const f = await setup(t, { holdGoto: true });
  await f.controls.chat('Establish a lease');
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['mc.goto']);

  f.notify('mc.state', { owner: { ...owner, online: false } });
  f.notify('mc.state', { owner });
  const fresh = f.controls.chat('Come here.');
  await f.entered.promise;
  assert.equal(f.product.closed, true);
  assert.deepEqual(f.calls, ['mc.goto', 'mc.stop']);
  assert.deepEqual(f.guestEvents, ['user.request']);
  f.receipt.resolve(stopReceipt);
  assert.equal((await fresh).accepted, true);
  f.gotoReceipt.resolve({ source: 'adapter', result: { status: 'done', code: 'arrived' } });
  await new Promise(setImmediate);
  assert.deepEqual(f.guestEvents, ['user.request', 'host.cancel', 'user.request']);
  assert.deepEqual(f.chats, ['Establish a lease', 'Come here.']);
});

test('a guest runtime failure never revokes an in-flight owner Stop', { timeout: 2000 }, async t => {
  const f = await setup(t);
  await f.controls.chat('Establish a lease');
  await new Promise(setImmediate);
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.failHost();
  assert.equal(f.product.closed, false, 'teardown waits for the Stop receipt');
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  await new Promise(setImmediate);
  assert.equal(f.product.closed, true, 'the failed host is torn down after Stop settles');
});

test('shutdown commits an admitted boot Stop before closing the guest', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true });
  await f.bootEntered.promise;
  const stopping = f.controls.cancel();
  await f.entered.promise;
  const closing = f.deck.close();
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  assert.equal(f.hostCloses(), 0);
  f.boot.resolve();
  await closing;
  assert.deepEqual(f.calls, ['mc.stop']);
  assert.deepEqual(f.guestEvents, ['host.cancel']);
  assert.equal(f.hostCloses(), 1);
});

test('shutdown keeps admitted Stop and HUD custody until both settle', { timeout: 2000 }, async t => {
  const f = await setup(t, { delayDispatch: true, holdHud: true });
  const stopping = f.controls.cancel();
  await f.dispatchEntered.promise;
  const closing = f.deck.close();
  const admitClear = await f.hudEntered.promise;
  await assert.rejects(f.controls.cancel(), /Pinned helper\/owner is not live/);
  f.dispatch.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['mc.stop']);
  assert.equal(admitClear(), true);
  f.hudRelease.resolve();
  assert.equal(await f.hudAdmission.promise, true);
  await new Promise(setImmediate);
  assert.equal(f.hostCloses(), 0);
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  await closing;
  assert.deepEqual(f.guestEvents, ['host.cancel']);
  assert.equal(f.hostCloses(), 1);
});

test('same-route in-game Stop revokes a held shutdown HUD clear', { timeout: 2000 }, async t => {
  const f = await setup(t, { holdHud: true });
  const closing = f.deck.close();
  const admitClear = await f.hudEntered.promise;
  assert.equal(admitClear(), true);
  const projections = f.statuses.filter(Boolean).length;
  f.notify('body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  f.notify('mc.state', { owner: { ...owner, stop_epoch: 'after' } });
  f.notify('mc.heard', { player: owner.player, text: 'Chat during drain' });
  assert.equal(admitClear(), false);
  f.hudRelease.resolve();
  assert.equal(await f.hudAdmission.promise, false);
  await closing;
  assert.equal(f.statuses.filter(Boolean).length, projections);
  assert.deepEqual(f.guestEvents, []);
});

test('fresh owner chat recovers after failed boot Stop guest cancellation', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true, failFirstCancel: true });
  await f.bootEntered.promise;
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  f.boot.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(f.errors, ['Companion bootstrap failed']);
  assert.equal(f.deck.products.has(body), false);
  f.notify('mc.heard', { player: owner.player, text: 'Fresh owner chat' });
  await until(() => f.calls.length === 2);
  assert.deepEqual(f.calls, ['mc.stop', 'mc.stop']);
  assert.deepEqual(f.guestEvents, ['host.cancel']);
  f.retryReceipt.resolve(stopReceipt);
  await new Promise(setImmediate);
  assert.deepEqual(f.guestEvents, ['host.cancel', 'host.cancel', 'user.request']);
  assert.deepEqual(f.chats, ['Fresh owner chat']);
  assert.deepEqual(f.errors, ['Companion bootstrap failed', 'Turn ended: no_progress']);
});

for (const stopBeforeHostBoot of [false, true]) {
  test(`discovery Stop dispatches before boot resolves (requested ${stopBeforeHostBoot ? 'before' : 'during'} host boot)`,
    { timeout: 2000 }, async t => {
      const f = await setup(t, { discovery: true, stopAtAppearance: stopBeforeHostBoot });
      if (!stopBeforeHostBoot) await f.bootEntered.promise;
      assert.equal(f.statuses.at(-1).body, undefined);
      const first = f.appearanceStop ?? f.controls.cancel();
      await f.entered.promise;
      const second = f.controls.cancel();
      assert.equal(f.controls.action('mc.stop').accepted, true);
      assert.deepEqual(f.calls, ['mc.stop']);
      assert.deepEqual(f.guestEvents, []);
      f.receipt.resolve(stopReceipt);
      assert.equal((await first).paused, true);
      assert.equal((await second).paused, true);
      assert.equal((await f.controls.cancel()).paused, true);
      assert.equal(f.statuses.at(-1).body, undefined);
      assert.deepEqual(f.guestEvents, []);
      await f.bootEntered.promise;
      f.boot.resolve();
      await new Promise(setImmediate);
      assert.equal(f.statuses.at(-1).body, body);
      assert.deepEqual(f.guestEvents, ['host.cancel']);
      assert.equal((await f.controls.chat('Fresh after boot')).accepted, true);
      await new Promise(setImmediate);
      assert.deepEqual(f.guestEvents, ['host.cancel', 'user.request']);
      assert.deepEqual(f.calls, ['mc.stop']);
      assert.deepEqual(f.errors, ['Turn ended: no_progress']);
    });
}

test('discovery boot does not admit work while its Stop receipt is pending', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true });
  await f.bootEntered.promise;
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.boot.resolve();
  await new Promise(setImmediate);
  assert.equal(f.statuses.at(-1).body, undefined);
  f.notify('mc.heard', { player: owner.player, text: 'Queued during Stop' });
  await new Promise(setImmediate);
  assert.deepEqual(f.guestEvents, []);
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  await new Promise(setImmediate);
  assert.equal(f.statuses.at(-1).body, body);
  // The assertion above proves no work while Stop is pending. Once confirmed,
  // Fast's asynchronous fallback may admit the later chat or reject its old
  // startup epoch; neither scheduling outcome may skip guest cancellation.
  assert.equal(f.guestEvents[0], 'host.cancel');
  assert.equal(f.guestEvents.filter(kind => kind === 'host.cancel').length, 1);
});

test('failed discovery boot still allows Paper Stop with no active helper', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true });
  await f.bootEntered.promise;
  f.boot.reject(Error('Companion boot failed'));
  await new Promise(setImmediate);
  assert.deepEqual(f.errors, ['Companion bootstrap failed']);
  assert.equal(f.deck.products.has(body), false);
  assert.equal(f.statuses.at(-1).body, undefined);
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.receipt.resolve(stopReceipt);
  assert.equal((await stopping).paused, true);
  assert.deepEqual(f.calls, ['mc.stop']);
  assert.deepEqual(f.guestEvents, []);
});

test('unconfirmed Paper Stop keeps a booted discovery guest unavailable', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true });
  await f.bootEntered.promise;
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.receipt.resolve({ source: 'local', error: { code: 'timeout' } });
  assert.equal((await stopping).paused, false);
  f.boot.resolve();
  await new Promise(setImmediate);
  assert.equal(f.deck.products.has(body), false);
  assert.equal(f.statuses.at(-1).body, undefined);
  assert.deepEqual(f.errors, ['Companion bootstrap failed']);
  assert.deepEqual(f.guestEvents, []);
});

test('fresh owner chat sends a new Paper Stop after an unconfirmed boot Stop', { timeout: 2000 }, async t => {
  const f = await setup(t, { discovery: true, retryStop: true });
  await f.bootEntered.promise;
  const stopping = f.controls.cancel();
  await f.entered.promise;
  f.receipt.resolve({ source: 'local', error: { code: 'timeout' } });
  assert.equal((await stopping).paused, false);
  f.boot.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(f.errors, ['Companion bootstrap failed']);
  f.notify('mc.heard', { player: owner.player, text: 'Fresh owner chat' });
  await until(() => f.calls.length === 2);
  assert.deepEqual(f.calls, ['mc.stop', 'mc.stop']);
  f.retryReceipt.resolve(stopReceipt);
  await new Promise(setImmediate);
  assert.deepEqual(f.guestEvents, ['host.cancel', 'user.request']);
  assert.deepEqual(f.chats, ['Fresh owner chat']);
});

for (const delayDispatch of [false, true]) {
  test(`discovery Stop fails closed on route replacement before ${delayDispatch ? 'dispatch' : 'receipt'}`,
    { timeout: 2000 }, async t => {
      const f = await setup(t, { discovery: true, delayDispatch });
      await f.bootEntered.promise;
      const stopping = f.controls.cancel();
      await (delayDispatch ? f.dispatchEntered : f.entered).promise;
      f.connector.routes.set(body, { server: 'paper', generation: 2 });
      await assert.rejects(f.controls.cancel(), /Pinned helper\/owner is not live/);
      f.dispatch.resolve();
      f.receipt.resolve(stopReceipt);
      assert.equal((await stopping).paused, false);
      f.boot.resolve();
      await new Promise(setImmediate);
      assert.equal(f.statuses.at(-1).body, undefined);
      assert.deepEqual(f.calls, delayDispatch ? [] : ['mc.stop']);
      assert.deepEqual(f.guestEvents, []);
    });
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
  assert.deepEqual(f.errors, ['Turn ended: no_progress']);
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
      const rejected = assert.rejects(queued, /recovery chat cancelled by Stop/);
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
      assert.deepEqual(f.errors, Array(retained ? 1 : 2).fill('Turn ended: no_progress'));

      assert.equal((await f.controls.chat('Fresh after explicit Stop')).accepted, true);
      await new Promise(setImmediate);
      assert.deepEqual(f.guestEvents, ['host.cancel', 'user.request']);
      assert.equal(f.chats.at(-1), 'Fresh after explicit Stop');
    });
  }
}
