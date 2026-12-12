import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const pip = 'h_pip', dot = 'h_dot', owner = 'p_owner';
const presence = { player: owner, online: true, stop_epoch: 'before' };

async function setup(t, { plan = false, bootDot } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'native-roster-'));
  const connector = new EventEmitter(), events = [], prompts = [], errors = [];
  connector.routes = new Map([pip, dot].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async () => { throw Error('Unexpected Minecraft action'); };
  let selected;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: {
      thread: 'roster', view: {}, projectPresence() {}, error(error) { errors.push(error.message); },
      emit(type, data) { if (type === 'state.update' && data.status) selected = data.status.body; },
    },
    modelPort: { async dispatch(request) {
      prompts.push(JSON.parse(request.payload.prompt));
      return { kind: 'llm.reply', correlation_id: request.correlation_id, payload: { reply: null } };
    } },
    createHost: ({ stateRoot, onOutput }) => {
      const body = basename(stateRoot);
      let state;
      return {
        boot: async () => { if (body === dot) await bootDot; }, close() {}, trace: () => [],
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
  return { deck, send, errors, prompts, selected: () => selected,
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
  const { deck, send, requests, errors, selected, prompts } = await setup(t, { plan: true, bootDot: boot.promise });
  send(dot, 'mc.heard', { player: 'p_other', text: 'Foreign input' });
  assert.equal(deck.products.has(dot), false);
  const state = x => ({ owner: { ...presence, pos: { x, y: 64, z: 0 } } });
  send(dot, 'mc.state', state(1));
  send(dot, 'mc.heard', { player: owner, text: 'Look here' });
  send(dot, 'mc.state', state(2));
  send(pip, 'mc.heard', { player: owner, text: 'Competing input' });
  await assert.rejects(deck.controls.selectHelper(dot), /Stop active work/);
  boot.resolve();
  await tick();
  assert.deepEqual(prompts, [{ text: 'Look here', state: state(2) }]);
  send(dot, 'mc.heard', { player: owner, text: 'Look again' });
  await tick();
  assert.deepEqual(requests(), [[dot, 'Look here'], [dot, 'Look again']]);
  assert.deepEqual(errors, ['Native product unavailable or busy']);
  assert.equal(selected(), pip);
});

test('in-game Stop retires a named turn already waiting on cold startup', async t => {
  const boot = Promise.withResolvers();
  const { deck, send, prompts, requests } = await setup(t, { plan: true, bootDot: boot.promise });
  const rejected = assert.rejects(deck.controls.chat('Dot, stale'), /custody changed during startup/);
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
  connector.act = async () => { started.resolve(); return action.promise; };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: { thread: 'state-slot', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e); } },
    modelPort: { async dispatch(message) {
      prompts.push(JSON.parse(message.payload.prompt));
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
  const stateRoot = join(directory, pip), journal = join(stateRoot, 'journal');
  connector.routes = new Map([[pip, { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, _args, options) => {
    assert.equal(options.admit()(), true);
    calls.push([op, body]); return stopped.promise;
  };
  let boots = 0, closes = 0;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, body: pip, owner,
    sidecar: { thread: 'removal', view: {}, emit() {}, projectPresence() {}, error(e) { assert.fail(e.message); } },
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
  mkdirSync(stateRoot);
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
  await tick();
  assert.equal(boots, 2);
  assert.deepEqual(calls, [['mc.stop', pip]]);
  assert.deepEqual(guestEvents, []);
  stopped.resolve({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  assert.equal((await returning).accepted, true);
  await tick();
  assert.deepEqual(guestEvents, ['host.cancel', 'user.request']);
});
