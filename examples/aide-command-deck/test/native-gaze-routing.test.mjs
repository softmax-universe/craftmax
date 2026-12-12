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
  const connector = new EventEmitter(), requests = [], payloads = [], errors = [], state = { entity, looking_at: null };
  const pip = 'h_pip', dot = 'h_dot', foreign = 'h_foreign';
  connector.routes = new Map([pip, dot, foreign].map(body => [body, { server: 'paper', generation: 1 }]));
  connector.act = async (op, body, args) => {
    if (op !== 'mc.query') throw Error('unexpected action ' + op);
    assert.equal(args.what, 'owner');
    if (state.fail) throw Error('query failed');
    const snap = { version: 1, entity: state.entity, ...(state.looking_at ? { looking_at: state.looking_at } : {}) };
    return { source: 'adapter', result: { status: 'done', evidence: { what: 'owner', owner_snapshot: snap } } };
  };
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner: 'p_owner', body: pip,
    sidecar: { thread: 'gaze', view: {}, emit() {}, projectPresence() {}, error(e) { errors.push(e.message); } },
    modelPort: { dispatch: async () => { throw Error('unexpected inference'); } },
    createHost: ({ stateRoot }) => ({ boot: async () => {}, close() {}, trace: () => [],
      async event(_guest, event) {
        if (event.kind === 'user.request') {
          requests.push([stateRoot.split('/').pop(), event.payload.intent]);
          payloads.push(event.payload);
        }
      } }),
  });
  t.after(() => deck.close());
  const appear = (body, name, player) => connector.emit('notification', { server: 'paper',
    message: { method: 'body.appeared', params: { body, seq: 1, data: { name, owner: { player, online: true } } } } });
  appear(foreign, 'Foreign', 'p_other'); appear(pip, '[AI] Pip', 'p_owner'); appear(dot, 'Dot', 'p_owner');
  await tick();
  await deck.controls.chat('Pip, warm up'); await tick(); requests.length = 0; payloads.length = 0;
  const talk = async (text, gaze = state.entity) => {
    state.entity = gaze;
    const send = deck.controls.captureVoiceChat();
    deck.controls.prewarm(); await tick(); await tick();
    const result = await send(text); await tick();
    return result;
  };
  return { deck, requests, payloads, errors, state, talk, connector };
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
  assert.equal(f.payloads.at(-1).owner_snapshot_json, undefined, 'stale prewarm snapshot must not be forwarded');
});

test('prewarm forwards command-time owner_snapshot_json (including looking_at) to voice turns and fresh state snapshot to web chat', async t => {
  const f = await fixture(t, null);
  f.state.looking_at = { x: -2, y: 76, z: -21, block: 'minecraft:stone', face: 'up' };
  await f.talk('Make a Christmas tree right here.');
  const voiceSnap = JSON.parse(f.payloads.at(-1).owner_snapshot_json);
  assert.deepEqual(voiceSnap.looking_at, { x: -2, y: 76, z: -21, block: 'minecraft:stone', face: 'up' });

  // Failed prewarm must not reuse previous snapshot.
  f.state.fail = true;
  const send = f.deck.controls.captureVoiceChat(); f.deck.controls.prewarm(); await tick();
  await send('build here after fail'); await tick();
  assert.equal(f.payloads.at(-1).owner_snapshot_json, undefined);

  // Web chat uses fresh (<5s) mc.state owner.snapshot and ignores stale (>5s) snapshots.
  const freshSnap = { version: 1, captured_at: Date.now(), looking_at: { x: 4, y: 77, z: -10, block: 'minecraft:oak_planks', face: 'up' } };
  f.connector.emit('notification', { server: 'paper', message: { method: 'mc.state', params: { body: 'h_pip', seq: 2, data: { owner: { player: 'p_owner', online: true, snapshot: freshSnap } } } } });
  await tick();
  await f.deck.controls.chat('build a tree here'); await tick();
  assert.deepEqual(JSON.parse(f.payloads.at(-1).owner_snapshot_json).looking_at, freshSnap.looking_at);

  const staleSnap = { version: 1, captured_at: Date.now() - 10_000, looking_at: { x: 99, y: 70, z: 99, block: 'minecraft:stone', face: 'up' } };
  f.connector.emit('notification', { server: 'paper', message: { method: 'mc.state', params: { body: 'h_pip', seq: 3, data: { owner: { player: 'p_owner', online: true, snapshot: staleSnap } } } } });
  await tick();
  await f.deck.controls.chat('build another tree here'); await tick();
  assert.equal(f.payloads.at(-1).owner_snapshot_json, undefined);
});
