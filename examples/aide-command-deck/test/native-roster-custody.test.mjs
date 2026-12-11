import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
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
      emit(type, data) { if (type === 'state.update') selected = data.status.body; },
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
