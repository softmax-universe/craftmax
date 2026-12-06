import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createPlayerLifecycle, createDisposablePlayerFixture } from '../../client-adapter/player.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { Connector } from '../src/client.mjs';

const ownerUuid = '11111111-2222-3333-4444-555555555555';
const actorUuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const turn = () => new Promise(resolve => setImmediate(resolve));
function harness(overrides = {}) {
  const bot = Object.assign(new EventEmitter(), { player: { uuid: actorUuid }, health: 20 });
  const calls = [], bridges = [];
  let quits = 0;
  const actor = { bot, quit() { quits++; } };
  const options = { connection: { port: 25565, username: 'PrivateActor' }, ownerUuid,
    upstream: {}, events: { drain: () => [], snapshot: () => ({ events: [], chat: [] }) }, authorize: () => true };
  const dependencies = {
    async joinOwner(connection) { calls.push(['join', connection]); return actor; },
    async createBridge(botArg, upstream, context, protection) {
      calls.push(['bridge', botArg, upstream, context, protection]);
      let sequence = 0;
      const bridge = {
        port: { quarantined: false, stop: async () => {}, run: overrides.run },
        observe: () => ({ connected: true, sessionId: `s${bridges.length}`, sequence: ++sequence,
          own: { pos: { x: 0, y: 78, z: 0 }, hp: 20, dead: false }, inventory: [], entities: [] }),
        async close() { calls.push(['release', bridge]); await overrides.release?.(bridge); },
      };
      bridges.push(bridge);
      await overrides.creating?.(bridge);
      return bridge;
    },
    ...overrides.dependencies,
  };
  return { bot, actor, calls, bridges, options, dependencies, get quits() { return quits; } };
}
const query = player => ({ jsonrpc: '2.0', id: 'query', method: 'mc.query',
  params: { body: player.bodyId, args: { what: 'inventory' }, deadline_s: 5 } });

test('lifecycle waits for body cleanup after an aborting reply rejects', async () => {
  const release = deferred(), entered = deferred();
  const h = harness({ release: () => release.promise });
  h.options.reply = ({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('delivery aborted')), { once: true }); entered.resolve();
  });
  const p = await createPlayerLifecycle(h.options, h.dependencies), s = await p.createSession();
  const observe = h.bridges[0].observe;
  h.bridges[0].observe = () => ({ ...observe(), entities: [{ isPlayer: true, isOwner: true, loaded: true }] });
  const request = { jsonrpc: '2.0', id: 'reply', method: 'mc.reply', params: { body: p.bodyId, args: { text: 'safe' }, deadline_s: 5 } };
  const delivery = s.act(request).catch(e => e);
  await entered.promise;
  let ended = false;
  const closing = p.close().catch(e => e).finally(() => { ended = true; });
  await turn();
  assert.equal(ended, false); assert.equal(h.quits, 0, 'actor must not quit before bridge release');
  release.resolve();
  assert.match((await closing).message, /delivery aborted/); await delivery;
  assert.equal(h.quits, 1);
  await assert.rejects(p.createSession());
});

test('lifecycle waits for private delivery unwind when body cleanup fails', async () => {
  const delivery = deferred(), entered = deferred();
  const h = harness({ release: () => { throw new Error('release failed'); } });
  h.options.reply = () => { entered.resolve(); return delivery.promise; };
  const p = await createPlayerLifecycle(h.options, h.dependencies), s = await p.createSession();
  const observe = h.bridges[0].observe;
  h.bridges[0].observe = () => ({ ...observe(), entities: [{ isPlayer: true, isOwner: true, loaded: true }] });
  const pending = s.act({ jsonrpc: '2.0', id: 'reply', method: 'mc.reply', params: { body: p.bodyId, args: { text: 'safe' }, deadline_s: 5 } });
  await entered.promise;
  let ended = false;
  const closing = p.close().catch(e => e).finally(() => { ended = true; });
  await turn(); assert.equal(ended, false); assert.equal(h.quits, 0);
  delivery.resolve({ shown: 'safe', moderation: 'passed' });
  assert.equal((await pending).code, 'disconnected');
  assert.match((await closing).message, /release failed/); assert.equal(h.quits, 1);
});

test('joins once, snapshots private UUID identities, uses guard and fresh bridge/session per adapter connection', async () => {
  const h = harness();
  h.options.upstream.createBot=()=>{throw new Error('the join seam owns invocation');};
  const player = await createPlayerLifecycle(h.options, h.dependencies);
  try {
    assert.deepEqual(h.calls[0], ['join', {...h.options.connection,createBot:h.options.upstream.createBot}]);
    assert.equal(player.reset, undefined);
    assert.match(player.bodyId, /^h_[a-f0-9]{64}$/);
    assert.match(player.owner.player, /^p_[a-f0-9]{64}$/);
    const bodyId = player.bodyId, owner = player.owner;
    h.options.ownerUuid = actorUuid;
    h.bot.player.uuid = ownerUuid;
    const first = await player.createSession();
    const events = [];
    first.announce((method, payload) => events.push({ method, ...payload }));
    assert.equal(events[0].method, 'body.appeared');
    assert.equal(events[0].name, undefined);
    assert.equal(events[0].data.name, '[AI] Player');
    const wire = JSON.stringify(events);
    for (const privateValue of [ownerUuid, actorUuid, 'PrivateActor']) assert.ok(!wire.includes(privateValue));
    const context = h.calls.find(c => c[0] === 'bridge')[3];
    assert.equal(context.isOwnerUuid(ownerUuid.toUpperCase()), true);
    assert.equal(context.isOwnerUuid(actorUuid), false);
    assert.equal(context.isOwnerUuid(null), false);
    assert.deepEqual(h.calls.find(c => c[0] === 'bridge')[4], { protection: 'cogent-guard', survivalOps: [], survivalProfiles: [] });
    await first.close();
    const second = await player.createSession();
    assert.notEqual(first, second);
    assert.notEqual(h.bridges[0], h.bridges[1]);
    assert.equal(player.bodyId, bodyId);
    assert.deepEqual(player.owner, owner);
    assert.equal((await second.act(query(player))).code, 'queried');
    assert.equal((await first.act(query(player))).code, 'disconnected');
    assert.throws(() => { player.owner.player = 'raw'; }, TypeError);
    assert.throws(() => { player.bodyId = actorUuid; }, TypeError);
  } finally { await player.close(); }
  assert.equal(h.quits, 1);
  assert.equal(h.calls.filter(c => c[0] === 'join').length, 1);
  assert.equal(h.bot.listenerCount('death'), 0);
  assert.equal(h.bot.listenerCount('end'), 0);
});

test('same UUID links share a process pseudonym; different owner/actor UUIDs do not alias', async () => {
  const a = harness(), b = harness(), c = harness();
  b.options.ownerUuid = ownerUuid.toUpperCase();
  c.options.ownerUuid = actorUuid;
  c.bot.player.uuid = ownerUuid;
  const players = await Promise.all([a, b, c].map(h => createPlayerLifecycle(h.options, h.dependencies)));
  try {
    assert.equal(players[0].owner.player, players[1].owner.player);
    assert.equal(players[0].bodyId, players[1].bodyId);
    assert.notEqual(players[0].owner.player, players[2].owner.player);
    assert.notEqual(players[0].bodyId, players[2].bodyId);
  } finally { await Promise.all(players.map(p => p.close())); }
});

test('concurrent replacements wait for cleanup before touching the actor again', async () => {
  const gate = deferred();
  const h = harness({ release: () => gate.promise });
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  await p.createSession();
  const replacement = p.createSession();
  await turn();
  assert.equal(h.bridges.length, 1);
  gate.resolve();
  await replacement;
  assert.equal(h.bridges.length, 2);
  await p.close();
});

test('cleanup failure permanently fences creation but still disposes actor', async () => {
  const h = harness({ release: () => { throw new Error('unwind failed'); } });
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  await p.createSession();
  await assert.rejects(p.createSession(), /unwind failed/);
  await assert.rejects(p.createSession(), /unwind failed/);
  assert.equal(h.bridges.length, 1);
  await assert.rejects(p.close(), /unwind failed/);
  assert.equal(h.quits, 1);
});

for (const event of ['end', 'death']) test(`${event} revokes current and future sessions without Minecraft reconnect or respawn`, async () => {
  const h = harness();
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  const session = await p.createSession();
  h.bot.emit(event);
  assert.equal(p.closed, true);
  assert.equal((await session.act(query(p))).code, 'disconnected');
  await p.close();
  await assert.rejects(p.createSession(), /closed/);
  assert.equal(h.calls.filter(c => c[0] === 'join').length, 1);
  assert.equal(h.quits, 1);
});

test('close during asynchronous bridge attachment releases late bridge and never creates a session', async () => {
  const gate = deferred();
  const h = harness({ creating: () => gate.promise });
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  const creation = p.createSession();
  await turn();
  const close = p.close();
  gate.resolve();
  await assert.rejects(creation, /closed/);
  await assert.rejects(close, /closed/);
  assert.equal(h.calls.filter(c => c[0] === 'release').length, 1);
  assert.equal(h.quits, 1);
});

test('metadata failure after join disposes actor; bad input before join does not connect', async () => {
  const h = harness();
  h.options.ownerUuid = 'not-a-uuid';
  await assert.rejects(createPlayerLifecycle(h.options, h.dependencies), /UUID/);
  assert.equal(h.calls.length, 0);
  h.options.ownerUuid = ownerUuid;
  h.bot.player.uuid = 'invalid';
  await assert.rejects(createPlayerLifecycle(h.options, h.dependencies), /UUID/);
  assert.equal(h.quits, 1);
});

test('dead-on-arrival player is disposed instead of attached', async () => {
  const h = harness(); h.bot.health = 0;
  await assert.rejects(createPlayerLifecycle(h.options, h.dependencies), /closed/);
  assert.equal(h.quits, 1);
  assert.equal(h.bridges.length, 0);
});

test('disposable-only reset releases session before fixture hook, preserves identity, and serializes fresh sessions', async () => {
  const gate = deferred();
  const h = harness();
  let resets = 0;
  const p = await createDisposablePlayerFixture({ ...h.options, disposable: true,
    async reset(actor) { assert.equal(actor, h.actor); resets++; await gate.promise; } }, h.dependencies);
  const before = await p.createSession();
  const id = p.bodyId;
  const reset = p.reset();
  const next = p.createSession();
  await turn();
  assert.equal((await before.act(query(p))).code, 'disconnected');
  assert.equal(h.bridges.length, 1);
  assert.equal(resets, 1);
  gate.resolve();
  await reset; await next;
  assert.equal(p.bodyId, id);
  assert.equal(h.bridges.length, 2);
  await p.close();
  await assert.rejects(p.reset(), /closed/);
  assert.equal(resets, 1);
  await assert.rejects(createDisposablePlayerFixture({ ...h.options, reset() {} }, h.dependencies), /disposable/);
});

test('death interrupts an in-flight action and waits for executor release before disposal', async () => {
  const receipt = deferred(), unwind = deferred();
  const h = harness({ run: () => receipt.promise, async release() {
    await unwind.promise;
    receipt.resolve({ status: 'cancelled', code: 'killed' });
  } });
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  const session = await p.createSession();
  const work = session.act({ jsonrpc: '2.0', id: 'walk', method: 'mc.goto',
    params: { body: p.bodyId, args: { x: 10, y: 78, z: 0 }, deadline_s: 5 } });
  await turn();
  h.bot.emit('death');
  assert.equal(session.closed, true);
  await turn();
  assert.equal(h.quits, 0);
  unwind.resolve();
  assert.equal((await work).code, 'disconnected');
  await p.close();
  assert.equal(h.quits, 1);
});

test('failed session construction releases the orphan bridge and fences reuse', async () => {
  const h = harness({ dependencies: { createSession() { throw new Error('bad metadata'); } } });
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  await assert.rejects(p.createSession(), /bad metadata/);
  assert.equal(h.calls.filter(c => c[0] === 'release').length, 1);
  await assert.rejects(p.createSession(), /bad metadata/);
  await assert.rejects(p.close(), /bad metadata/);
  assert.equal(h.quits, 1);
});

test('failed disposable reset does not permit any new session', async () => {
  const h = harness();
  const p = await createDisposablePlayerFixture({ ...h.options, disposable: true,
    reset() { throw new Error('reset incomplete'); } }, h.dependencies);
  await p.createSession();
  await assert.rejects(p.reset(), /reset incomplete/);
  await assert.rejects(p.createSession(), /reset incomplete/);
  assert.equal(h.bridges.length, 1);
  await assert.rejects(p.close(), /reset incomplete/);
  assert.equal(h.quits, 1);
});

test('profile configuration is validated before joining and snapshotted across bridge replacements',async()=>{
 for(const [survivalOps,survivalProfiles] of [[[],['craft-table-v2']],[['mc.smelt'],['craft-table-v2']],[['mc.smelt'],['unknown']]]){
  const h=harness();Object.assign(h.options,{survivalOps,survivalProfiles});await assert.rejects(createPlayerLifecycle(h.options,h.dependencies),/survival profile/);assert.equal(h.calls.length,0);
 }
 const h=harness(),profiles=['craft-table-v2','smelt-inputs-v2'];Object.assign(h.options,{survivalOps:['mc.craft','mc.smelt'],survivalProfiles:profiles});
 const p=await createPlayerLifecycle(h.options,h.dependencies);profiles.length=0;
 try{await p.createSession();await p.createSession();for(const call of h.calls.filter(c=>c[0]==='bridge')){assert.deepEqual(call[4].survivalProfiles,['craft-table-v2','smelt-inputs-v2']);assert(Object.isFrozen(call[4].survivalProfiles));}}finally{await p.close();}
});

test('real endpoint accepts reconnect with stable private identity and fresh per-session bridge', async () => {
  const h = harness();
  const p = await createPlayerLifecycle(h.options, h.dependencies);
  const endpoint = await startEndpoint({ token: 'player-test', createSession: p.createSession });
  const clients = [];
  try {
    for (let i = 0; i < 2; i++) {
      const c = new Connector({ url: endpoint.url, token: 'player-test' }); clients.push(c);
      await c.connect();
      const appeared = await c.next(m => m.method === 'body.appeared');
      assert.equal(appeared.params.body, p.bodyId);
      assert.deepEqual(appeared.params.data.owner, p.owner);
      const result = await c.act('mc.query', p.bodyId, { what: 'inventory' }, { id: 'same-id-each-session' });
      assert.equal(result.result.code, 'queried');
      assert.deepEqual(c.violations, []);
    }
    assert.equal(h.bridges.length, 2);
    assert.equal(h.calls.filter(c => c[0] === 'release').length, 1);
  } finally {
    for (const c of clients) c.close();
    await endpoint.close(); await p.close();
  }
  assert.equal(h.quits, 1);
});
