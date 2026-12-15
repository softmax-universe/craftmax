import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';
import { until } from '../../../connector/test/endpoint.mjs';

const pip = 'h_pip', dot = 'h_dot', owner = 'p_owner';
const presence = { player: owner, online: true, stop_epoch: 'before' };

async function setup(t, { plan = false, bootDot, createHud } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-roster-'));
  const connector = new EventEmitter(), events = [], prompts = [], errors = [], boots = [];
  connector.routes = new Map([pip, dot].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async () => { throw Error('Unexpected Minecraft action'); };
  let selected;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner, createHud,
    sidecar: {
      thread: 'roster', view: {}, projectPresence() {}, error(error) { errors.push(error.message); },
      emit(type, data) { if (type === 'state.update' && data.status) selected = data.status.body; },
    },
    modelPort: { async dispatch(request) {
      if (request.payload.purpose === 'native-fast-concierge') throw Error('fixture has no Fast model');
      const {recent_requests, ...prompt} = JSON.parse(request.payload.prompt);
      assert.ok(recent_requests.some(r => r.status === "active"));
      prompts.push(prompt);
      return { kind: 'llm.reply', correlation_id: request.correlation_id, payload: { reply: null } };
    } },
    createHost: ({ stateRoot, onOutput }) => {
      const body = basename(stateRoot);
      let state;
      return {
        boot: async () => { boots.push(body); if (body === dot) await bootDot; }, close() {}, trace: () => [],
        async event(_guest, event) {
          events.push([body, event.kind, event.payload]);
          if (event.kind === 'world.observation') {
            const message = JSON.parse(event.payload.wire_json);
            if (message.method === 'mc.state') state = message.params.data;
          }
          if (plan && event.kind === 'user.request') onOutput({ guest: 'product', type: 'llm.complete',
            request: { model: 'minecraft-planner', id: event.correlation_id, correlation_id: event.correlation_id,
              input: { prompt: JSON.stringify({ text: event.payload.intent, state }) } } });
        },
      };
    },
  });
  t.after(async () => {
    await deck.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let seq = 0;
  const send = (body, method, data) => connector.emit('notification', { server: 'paper',
    message: { jsonrpc: '2.0', method, params: { body, seq: ++seq, at: Date.now(), data } } });
  send(pip, 'body.appeared', { name: 'Pip', owner: presence });
  send(dot, 'body.appeared', { name: 'Dot', owner: presence });
  await tick();
  return { deck, send, errors, prompts, connector, boots, selected: () => selected,
    requests: () => events.filter(([, kind]) => kind === 'user.request').map(([body, , payload]) => [body, payload.intent]) };
}

for (const warm of [false, true]) test(`voice custody survives guest startup and fences same-route Stop (warm=${warm})`, async t => {
  const { deck, send, requests, selected } = await setup(t);
  if (warm) {
    await deck.controls.selectHelper(dot);
    await deck.controls.selectHelper(pip);
  }
  const delayed = deck.controls.captureVoiceChat();
  // Creating a guest between capture and delivery is compatible with the pin.
  if (!warm) {
    assert.equal((await deck.controls.chat('Dot, warm up')).accepted, true);
    await tick();
    assert.equal((await delayed('Dot, before Stop')).accepted, true);
    await tick();
  }
  send(dot, 'body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  send(dot, 'mc.state', { owner: { ...presence, stop_epoch: 'after' } });
  await assert.rejects(delayed('Dot, stale'), /discarded transcript/);
  assert.equal((await deck.controls.captureVoiceChat()('Dot, fresh')).accepted, true);
  await tick();
  assert.deepEqual(requests(), [...(warm ? [] : [[dot, 'Dot, warm up'], [dot, 'Dot, before Stop']]), [dot, 'Dot, fresh']]);
  assert.equal(selected(), pip);
});

test('delayed voice cannot start a still-cold sibling after its same-route Stop', async t => {
  const { deck, send, requests } = await setup(t);
  const delayed = deck.controls.captureVoiceChat();
  send(dot, 'body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  send(dot, 'mc.state', { owner: { ...presence, stop_epoch: 'after' } });
  await assert.rejects(delayed('Dot, stale'), /discarded transcript/);
  assert.equal(deck.products.has(dot), false);
  assert.deepEqual(requests(), []);
  assert.equal((await deck.controls.captureVoiceChat()('Dot, fresh')).accepted, true);
  await tick();
  assert.deepEqual(requests(), [[dot, 'Dot, fresh']]);
});

test('authenticated sibling whispers preserve selection and seed the first planner prompt', async t => {
  const boot = Promise.withResolvers();
  t.after(() => boot.resolve());
  const { deck, send, requests, errors, selected, prompts, boots } = await setup(t, { plan: true, bootDot: boot.promise });
  send(dot, 'mc.heard', { player: 'p_other', text: 'Foreign input' });
  assert.equal(deck.products.has(dot), false);
  const state = x => ({ owner: { ...presence, pos: { x, y: 64, z: 0 } } });
  send(dot, 'mc.state', state(1));
  send(dot, 'mc.heard', { player: owner, text: 'Look here' });
  send(dot, 'mc.state', state(2));
  send(pip, 'mc.heard', { player: owner, text: 'Competing input' });
  await until(() => boots.includes(dot)); // Core IPC precedes Slow startup admission.
  await assert.rejects(deck.controls.selectHelper(dot), /switch already in progress/);
  boot.resolve();
  await until(() => prompts.length === 1);
  assert.deepEqual(prompts, [{ text: 'Look here', state: state(2) }]);
  send(dot, 'mc.heard', { player: owner, text: 'Look again' });
  await until(() => requests().length === 2);
  assert.deepEqual(requests(), [[dot, 'Look here'], [dot, 'Look again']]);
  assert.deepEqual(errors, ['Turn ended: no_progress', 'Native product unavailable or busy', 'Turn ended: no_progress', 'Turn ended: no_progress']);
  assert.equal(selected(), pip);
});

test('in-game Stop retires a named turn already waiting on cold startup', async t => {
  const boot = Promise.withResolvers();
  const { deck, send, prompts, requests } = await setup(t, { plan: true, bootDot: boot.promise });
  const rejected = assert.rejects(deck.controls.chat('Dot, stale'), /custody changed during (startup|concierge)/);
  send(dot, 'body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  const state = { owner: { ...presence, stop_epoch: 'after', pos: { x: 3, y: 64, z: 0 } } };
  send(dot, 'mc.state', state);
  boot.resolve();
  await rejected;
  assert.deepEqual(requests(), []);
  assert.equal((await deck.controls.chat('Dot, fresh')).accepted, true);
  await tick();
  assert.deepEqual(prompts, [{ text: 'Dot, fresh', state }]);
});

test('planner sees only current-route state on initial chat and receipt continuation', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-state-slot-'));
  const connector = new EventEmitter(), prompts = [], errors = [];
  const action = Promise.withResolvers(), started = Promise.withResolvers(), continued = Promise.withResolvers();
  connector.routes = new Map([[pip, { server: 'paper', generation: 1 }]]);
  connector.act = async op => {
    if (op === 'mc.stop') return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    started.resolve();
    return action.promise;
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: { thread: 'state-slot', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e); } },
    modelPort: { async dispatch(message) {
      const {recent_requests, ...prompt} = JSON.parse(message.payload.prompt);
      assert.ok(recent_requests.some(r => r.status === "active"));
      prompts.push(prompt);
      if (prompts.length === 2) continued.resolve();
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: null } };
    } },
    createHost: ({ onOutput }) => {
      let state;
      return { boot: async () => {}, close() {}, trace: () => [],
        async event(guest, event) {
          // The guest's state slot is overwritten by every observation it receives.
          if (event.kind === 'world.observation') state = JSON.parse(event.payload.wire_json);
          if (event.kind === 'user.request' || event.kind === 'body.receipt') onOutput({ guest, type: 'llm.complete',
            request: { model: 'minecraft-planner', id: event.correlation_id, correlation_id: event.correlation_id,
              input: { prompt: JSON.stringify({ state, receipt: event.payload.outcome_json }) } } });
          if (event.kind === 'model.result' && prompts.length === 1) onOutput({ guest, type: 'minecraft.act',
            action: { id: 'a'.repeat(32), correlation_id: event.correlation_id, args: { op: 'mc.query', args_json: '{}' } } });
        },
      };
    },
  });
  t.after(async () => {
    action.resolve({ source: 'local' });
    await deck.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let seq = 0;
  const send = (method, data) => {
    const message = { jsonrpc: '2.0', method, params: { body: pip, seq: ++seq, data } };
    connector.emit('notification', { server: 'paper', message });
    return message;
  };
  const snapshot = x => ({ owner: presence, pos: { x, y: 64, z: 0 }, inventory: [] });
  send('body.appeared', { owner: presence });
  send('mc.state', snapshot(-1));
  connector.routes.set(pip, { server: 'paper', generation: 2 });
  send('mc.state', snapshot(-2)); // No authenticated appearance for this route yet.
  send('body.appeared', { owner: presence });
  const initial = send('mc.state', snapshot(1));
  send('mc.clicked', {});
  await deck.controls.chat('Look here');
  await started.promise;
  const latest = send('mc.state', snapshot(2));
  send('menu.chosen', {});
  send('mc.stuck', {});
  const receipt = { source: 'adapter', result: { status: 'done', code: 'ok' } };
  action.resolve(receipt);
  await continued.promise;
  assert.deepEqual(prompts, [{ state: initial }, { state: latest, receipt: JSON.stringify(receipt) }]);
  assert.deepEqual(errors, []);
});

test('authoritative removal retires listeners and waits for journal owner before recovery', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-remove-'));
  const connector = new EventEmitter(), calls = [], guestEvents = [];
  const closing = Promise.withResolvers(), stopped = Promise.withResolvers();
  const scope = createHash('sha256').update(JSON.stringify({ world: 'default-local', owner })).digest('hex');
  const stateRoot = join(directory, 'coworld', scope, pip), journal = join(stateRoot, 'journal');
  connector.routes = new Map([[pip, { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, _args, options) => {
    assert.equal(options.admit()(), true);
    calls.push([op, body]); return stopped.promise;
  };
  let boots = 0, closes = 0;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: { thread: 'removal', view: {}, emit() {}, projectPresence() {}, error(e) { assert.equal(e.terminal?.reason, 'no_progress'); } },
    modelPort: { async dispatch() { assert.fail('unexpected model request'); } },
    createHost(options) {
      assert.equal(options.stateRoot, stateRoot);
      return { async boot() { boots++; }, close() { closes++; return closing.promise; }, trace: () => [],
        async event(_guest, event) { guestEvents.push(event.kind); } };
    },
  });
  t.after(async () => {
    closing.resolve();
    stopped.resolve({ source: 'local' });
    await deck.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const send = (method, seq, data) => connector.emit('notification', { server: 'paper',
    message: { method, params: { body: pip, seq, data } } });
  send('body.appeared', 1, { owner: presence });
  mkdirSync(stateRoot, { recursive: true });
  writeFileSync(journal, 'retained journal');
  connector.routes.delete(pip);
  send('body.gone', 2, { reason: 'removed' });
  assert.equal(deck.products.has(pip), false);
  assert.equal(closes, 1);
  assert.equal(connector.listenerCount('notification'), 1);
  assert.equal(connector.listenerCount('transport-closed'), 1);

  connector.routes.set(pip, { server: 'paper', generation: 2 });
  send('body.appeared', 1, { owner: presence });
  const returning = deck.controls.chat('Resume after confirmed Stop');
  await tick();
  assert.equal(boots, 1);
  assert.equal(readFileSync(journal, 'utf8'), 'retained journal');
  closing.resolve();
  await until(() => calls.length === 1);
  assert.equal(boots, 2);
  assert.deepEqual(calls, [['mc.stop', pip]]);
  assert.deepEqual(guestEvents, []);
  stopped.resolve({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  assert.equal((await returning).accepted, true);
  await tick();
  assert.deepEqual(guestEvents, ['host.cancel', 'user.request']);
});

test('offline route replacement retires the old turn and gates fresh chat on Stop and guest cancellation', { timeout: 3000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-offline-route-'));
  const connector = new EventEmitter(), events = [], calls = [], goals = [];
  const oldTurn = Promise.withResolvers(), stopped = Promise.withResolvers(), cancelled = Promise.withResolvers();
  const stopReceipt = { source: 'adapter', result: { status: 'done', code: 'stopped' } };
  const firstRoute = { server: 'paper', generation: 1 }, secondRoute = { server: 'paper', generation: 2 };
  connector.routes = new Map([[pip, firstRoute]]);
  connector.act = async (op, body, _args, options) => {
    assert.equal(options.admit()(), true);
    calls.push([op, body, connector.routes.get(body)]);
    return stopped.promise;
  };
  let boots = 0;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: { thread: 'offline-route', view: {}, projectPresence() {}, error() {}, emit(type, data) {
      if (type === 'task.update') goals.push(...data.goals);
    } },
    modelPort: { async dispatch() { assert.fail('unexpected model request'); } },
    createHost() {
      const host = ++boots;
      return { async boot() {}, close() {}, trace: () => [], async event(_guest, event) {
        if (!['user.request', 'host.cancel'].includes(event.kind)) return;
        events.push([host, event.kind, event.payload.intent]);
        if (host === 1) await oldTurn.promise;
        if (event.kind === 'host.cancel') await cancelled.promise;
      } };
    },
  });
  t.after(async () => {
    oldTurn.resolve(); stopped.resolve(stopReceipt); cancelled.resolve();
    await deck.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let seq = 0;
  const announce = online => connector.emit('notification', { server: 'paper',
    message: { method: 'body.appeared', params: { body: pip, seq: ++seq, data: { owner: { ...presence, online } } } } });
  announce(true);
  const original = deck.products.get(pip);
  const interrupted = await deck.controls.chat('Old turn');
  await tick();
  assert.deepEqual(events, [[1, 'user.request', 'Old turn']]);

  connector.routes.set(pip, secondRoute);
  announce(false);
  assert.equal(original.closed, true);
  assert.equal(deck.products.has(pip), false);
  await tick();
  assert.equal(boots, 1);
  oldTurn.resolve();
  await tick();
  assert.equal(boots, 1);
  assert.deepEqual(goals.at(-1), { id: 'goal-' + interrupted.id, title: 'Old turn', status: 'aborted' });

  announce(true);
  const fresh = deck.controls.chat('Fresh turn');
  await until(() => calls.length === 1);
  assert.equal(boots, 2);
  assert.deepEqual(calls, [['mc.stop', pip, secondRoute]]);
  assert.deepEqual(events, [[1, 'user.request', 'Old turn']]);
  stopped.resolve(stopReceipt);
  await tick();
  assert.deepEqual(events, [[1, 'user.request', 'Old turn'], [2, 'host.cancel', undefined]]);
  cancelled.resolve();
  assert.equal((await fresh).accepted, true);
  await tick();
  assert.deepEqual(events, [[1, 'user.request', 'Old turn'], [2, 'host.cancel', undefined], [2, 'user.request', 'Fresh turn']]);
});


test('close revokes changed HUD custody and fences reannouncement startup', async t => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const { deck, send, connector, boots } = await setup(t, { createHud: (_body, capture) => ({
    syncHud() {}, invalidate() {},
    async close() {
      const clear = capture(pip, { clear: true });
      entered.resolve(clear);
      await release.promise;
      assert.equal(clear(), false);
    },
  }) });
  const product = deck.products.get(pip);
  const epoch = product.epoch;
  const closing = deck.close();
  try {
    assert.equal(product.current(epoch), false);
    const clear = await entered.promise;
    send(pip, 'body.appeared', { name: 'Pip', owner: presence });
    assert.equal(clear(), true);
    connector.routes.set(dot, { server: 'paper', generation: 2 });
    send(pip, 'body.appeared', { name: 'New Pip', owner: presence });
    send(dot, 'body.appeared', { name: 'Dot', owner: presence });
    await assert.rejects(deck.controls.chat('Fresh turn'), /not live|unavailable/);
    await tick();
    assert.deepEqual(boots, [pip]);
    assert.equal(clear(), false);
  } finally {
    release.resolve();
    await closing;
  }
  assert.equal(product.closed, true);
  assert.equal(connector.listenerCount('notification'), 0);
});
