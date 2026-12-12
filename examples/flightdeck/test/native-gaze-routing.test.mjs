// Pure Node lifecycle composition; not Paper or native guest execution proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const tick = () => new Promise(setImmediate);
async function fixture(t, entity) {
  const directory = mkdtempSync(join(tmpdir(), 'native-gaze-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), requests = [], errors = [], state = { entity };
  const pip = 'h_pip', dot = 'h_dot', foreign = 'h_foreign';
  connector.routes = new Map([pip, dot, foreign].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async (op, body, args) => {
    if (op !== 'mc.query') throw Error('unexpected action ' + op);
    assert.equal(args.what, 'owner');
    if (state.fail) throw Error('query failed');
    return { source: 'adapter', result: { status: 'done', evidence: { what: 'owner', owner_snapshot: { entity: state.entity } } } };
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner', body: pip,
    sidecar: { thread: 'gaze', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e.message); } },
    modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: ({ stateRoot }) => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(_guest, event) { if (event.kind === 'user.request') requests.push([stateRoot.split('/').pop(), event.payload.intent]); } }),
  });
  t.after(() => deck.close());
  const appear = (body, name, player) => connector.emit('notification', { server: 'paper',
    message: { method: 'body.appeared', params: { body, seq: 1, data: { name, owner: { player, online: true } } } } });
  appear(foreign, 'Foreign', 'p_other'); appear(pip, '[AI] Pip', 'p_owner'); appear(dot, 'Dot', 'p_owner');
  await tick();
  await deck.controls.chat('Pip, warm up'); await tick(); requests.length = 0;
  const talk = async (text, gaze = state.entity) => {
    state.entity = gaze;
    const send = deck.controls.captureVoiceChat();
    deck.controls.prewarm(); await tick(); await tick();
    const result = await send(text); await tick();
    return result;
  };
  return { deck, requests, errors, state, talk, connector };
}

test('gaze at a live owner helper routes an unprefixed voice turn without moving the selection', async t => {
  const f = await fixture(t, { id: 'h_dot', type: 'player', distance: 3 });
  assert.equal((await f.talk('come over here')).accepted, true);
  assert.deepEqual(f.requests, [['h_dot', 'come over here']]);
});

test('a spoken name prefix takes precedence over gaze', async t => {
  const f = await fixture(t, { id: 'h_dot', type: 'x', distance: 1 });
  await f.talk('Pip, come over here');
  assert.deepEqual(f.requests, [['h_pip', 'Pip, come over here']]);
});

test('foreign, unknown, non-helper, null or failed gaze falls back to the selected helper', async t => {
  const f = await fixture(t, null);
  for (const entity of [{ id: 'h_foreign', type: 'x', distance: 2 }, { id: 'e_zombie', type: 'zombie', distance: 2 },
    { id: 'p_owner', type: 'player', distance: 1 }, { id: 42 }, null]) {
    f.requests.length = 0; await f.talk('build here', entity);
    assert.deepEqual(f.requests, [['h_pip', 'build here']], JSON.stringify(entity));
  }
  await f.talk('look', { id: 'h_dot' }); assert.deepEqual(f.requests.at(-1), ['h_dot', 'look']);
  f.requests.length = 0; f.state.fail = true;
  const send = f.deck.controls.captureVoiceChat(); f.deck.controls.prewarm(); await tick();
  await send('after failure'); await tick();
  assert.deepEqual(f.requests, [['h_pip', 'after failure']], 'a failed query must not reuse the previous gaze');
  assert.ok(f.errors.some(e => /query failed/.test(e)));
});

test('stale gaze from an earlier press and a replaced route are ignored', async t => {
  const f = await fixture(t, { id: 'h_dot', type: 'x', distance: 1 });
  await f.talk('first'); f.requests.length = 0;
  const realNow = Date.now; let offset = 0; Date.now = () => realNow() + offset;
  t.after(() => { Date.now = realNow; });
  offset = 10_000;
  const send = f.deck.controls.captureVoiceChat();   // no fresh prewarm for this press
  await send('no fresh look'); await tick();
  assert.deepEqual(f.requests, [['h_pip', 'no fresh look']]);
});
