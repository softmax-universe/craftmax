// Pure Node lifecycle composition; not Paper or native guest execution proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';
import { until } from '../../../connector/test/endpoint.mjs';

for (const replace of [false, true]) test(`late helper selection seeds only its retained route (replace=${replace})`, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-helper-selection-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [], errors = [];
  connector.routes = new Map(['h_pip', 'h_dot'].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async (op, body, _args, options) => {
    assert.equal(op, 'mc.stop');
    assert.equal(body, 'h_dot');
    assert.equal(options.admit()(), true);
    return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector,
    sidecar: { thread: 'selection', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e); } },
    body: 'h_pip', owner: 'p_owner', modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: () => ({ boot: async () => {}, close() {}, trace: () => events,
      async event(_guest, event) { events.push(event); } }),
  });
  t.after(() => deck.close());
  const send = (body, method, seq, data) => connector.emit('notification', { server: 'paper',
    message: { method, params: { body, seq, data } } });
  for (const body of ['h_pip', 'h_dot']) send(body, 'body.appeared', 10, { owner: { player: 'p_owner', online: true } });
  await new Promise(setImmediate);
  if (replace) connector.routes.set('h_dot', { server: 'paper', generation: 2 });
  if (replace) {
    await assert.rejects(deck.controls.selectHelper('h_dot'), /not live/);
    assert.equal(events.filter(e => e.kind === 'user.request').length, 0);
    return;
  }
  await deck.controls.selectHelper('h_dot');
  await new Promise(setImmediate);
  send('h_pip', 'mc.heard', 11, { player: 'p_owner', text: 'Unselected helper owner chat' });
  await until(() => events.filter(e => e.kind === 'user.request').length === 1);
  assert.equal(events.filter(e => e.kind === 'user.request').length, 1);
  assert.equal(events.find(e => e.kind === 'user.request').payload.intent, 'Unselected helper owner chat');
  send('h_dot', 'mc.heard', 11, { player: 'p_owner', text: 'Selected helper owner chat' });
  await until(() => events.filter(e => e.kind === 'user.request').length === 2);
  const requests = events.filter(e => e.kind === 'user.request');
  assert.equal(requests.length, 2);
  if (!replace) {
    assert.equal(requests[1].payload.intent, 'Selected helper owner chat');
    assert.deepEqual(errors.map(e => e.terminal?.reason), ['no_progress', 'no_progress']);
    // The same route can recover idle owner presence without a new appearance.
    send('h_dot', 'mc.state', 12, { owner: { player: 'p_owner', online: false } });
    send('h_dot', 'mc.state', 13, { owner: { player: 'p_owner', online: true } });
    await new Promise(setImmediate);
    assert.equal((await deck.controls.chat('After rejoin')).accepted, true);
    await new Promise(setImmediate);
    assert.equal(events.filter(e => e.kind === 'user.request').length, 3);
  } else await assert.rejects(deck.controls.chat('No fresh appearance'), /unavailable/);
});

test('native discovery and named chat keep the helper lock and voice custody independent', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-helper-discovery-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), requests = [];
  const pip = 'h_pip', dot = 'h_dot', foreign = 'h_foreign';
  connector.routes = new Map([pip, dot, foreign].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async () => { throw Error('unexpected action'); };
  let view;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner',
    sidecar: { thread: 'discovery', view: {}, emit(type, data) { if (type === 'state.update') view = {...view,...data,status:{...view?.status,...data.status}}; },
      projectPresence() {}, error(e) { assert.equal(e.terminal?.reason, 'no_progress'); } },
    modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: ({ stateRoot }) => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(_guest, event) {
        if (event.kind === 'user.request') requests.push([stateRoot, event.payload.intent]);
      } }),
  });
  t.after(() => deck.close());
  const appear = (body, name, player) => connector.emit('notification', { server: 'paper',
    message: { method: 'body.appeared', params: { body, seq: 1, data: { name, owner: { player, online: true } } } } });
  appear(foreign, 'Foreign', 'p_other');
  assert.equal(view.status.body, undefined);
  appear(pip, '[AI] Pip', 'p_owner');
  appear(dot, 'Dot', 'p_owner');
  await new Promise(setImmediate);
  assert.equal(view.status.body, pip);
  assert.deepEqual(view.bodies.map(b => b.body), [pip, dot]);
  assert.equal((await deck.controls.chat('Dot, hello')).accepted, true);
  await new Promise(setImmediate);
  const scope = createHash('sha256').update(JSON.stringify({ world: 'default-local', owner: 'p_owner' })).digest('hex');
  assert.deepEqual(requests, [[join(directory, 'coworld', scope, dot), 'Dot, hello']]);
  assert.equal(view.status.body, pip);

  const voice = deck.controls.captureVoiceChat();
  connector.routes.set(dot, { server: 'paper', generation: 2 });
  appear(dot, 'Dot', 'p_owner');
  await assert.rejects(voice('Dot, come here'), /route changed/);
  assert.equal(requests.length, 1);
});
