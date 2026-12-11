// Pure Node lifecycle composition; not Paper or native guest execution proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

for (const replace of [false, true]) test(`late helper selection seeds only its retained route (replace=${replace})`, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-helper-selection-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), events = [], errors = [];
  connector.routes = new Map(['h_pip', 'h_dot'].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async () => { throw Error('unexpected action'); };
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
  await new Promise(setImmediate);
  assert.equal(events.filter(e => e.kind === 'user.request').length, 0);
  send('h_dot', 'mc.heard', 11, { player: 'p_owner', text: 'Selected helper owner chat' });
  await new Promise(setImmediate);
  const requests = events.filter(e => e.kind === 'user.request');
  assert.equal(requests.length, replace ? 0 : 1);
  if (!replace) {
    assert.equal(requests[0].payload.intent, 'Selected helper owner chat');
    assert.deepEqual(errors, []);
    // The same route can recover idle owner presence without a new appearance.
    send('h_dot', 'mc.state', 12, { owner: { player: 'p_owner', online: false } });
    send('h_dot', 'mc.state', 13, { owner: { player: 'p_owner', online: true } });
    await new Promise(setImmediate);
    assert.equal((await deck.controls.chat('After rejoin')).accepted, true);
    await new Promise(setImmediate);
    assert.equal(events.filter(e => e.kind === 'user.request').length, 2);
  } else await assert.rejects(deck.controls.chat('No fresh appearance'), /unavailable/);
});
