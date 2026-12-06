// Disposable client rig, not a production adapter or an authorization service.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createDisposablePlayerFixture } from '../../client-adapter/player.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { Connector } from '../test-support/fixture-client.mjs';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { until } from './fixture.mjs';
import { installObservationFixture } from './observation-fixture.mjs';

/** Same c/o/r/e/body/data shape as fixture(); explicit operator-owned server only.
 * The reset hook is scaffolding, never exposed as a wire action. No auto retries.
 */
export async function playerFixture(t, { host = '127.0.0.1', port, rcon, upstreamDirectory,
  username = 'ClientProof', ownerName = 'ClientOwner', authorize, reply,
  reset = async () => {}, onSession = () => {}, connectionOptions = {} } = {}) {
  if (host !== '127.0.0.1') throw new Error('disposable player fixture is loopback-only');
  const f = {};
  let player, endpoint;
  const token = randomBytes(32).toString('hex');
  f.close = async () => {
    f.c?.close();
    try { await endpoint?.close(); }
    finally { try { await player?.close(); } finally { f.o?.quit(); f.r?.close(); } }
  };
  t.after(f.close); // Register before any acquisition can fail.
  const upstream = await loadUpstream(upstreamDirectory);
  f.r = await Rcon.connect({ host, ...rcon });
  f.o = await joinOwner({ host, port, username: ownerName });
  installObservationFixture(t, f);
  await f.r.run(`gamemode creative ${ownerName}`);
  await f.r.run('fill -24 77 -24 24 77 24 stone');
  await f.r.run('fill -24 78 -24 24 89 24 air');
  await f.r.run(`tp ${ownerName} 0.5 78 3.5`);
  let actor;
  player = await createDisposablePlayerFixture({ disposable: true,
    connection: { host, port, username }, ownerUuid: f.o.bot.player.uuid,
    upstream, authorize, reply,
    events: { get dead() { return actor?.bot.health <= 0; }, drain: () => [], snapshot: () => ({ events: [], chat: [] }) },
    async reset(a) {
      actor = a;
      await f.r.run(`gamemode survival ${username}`);
      await f.r.run(`clear ${username}`);
      await f.r.run(`tp ${username} 0.5 78 0.5`);
      await until(() => Math.abs(a.bot.entity.position.y - 78) < .1 && a.bot.entity.position.distanceTo(new a.bot.entity.position.constructor(.5, 78, .5)) < .15 && a.bot.inventory.items().length === 0);
      await a.bot.waitForChunksToLoad();
      await reset(a, f); // Additional explicit scene arrangement; never an act.
    },
  });
  f.identity = Object.freeze({ body: player.bodyId, owner: player.owner });
  endpoint = await startEndpoint({ token, async createSession() {
    const session = await player.createSession();
    onSession(session);
    return session;
  } });
  f.endpoint = Object.freeze({ url: endpoint.url, token });
  f.connect = async () => {
    if (f.c && !f.c.closed) throw new Error('disconnect before reconnecting fixture');
    const c = new Connector({ url: endpoint.url, token, ...connectionOptions });
    f.c = c;
    await c.connect();
    const appeared = await c.next(m => m.method === 'body.appeared');
    f.body = appeared.params.body; f.data = appeared.params.data;
    f.initialState = (await c.next(m => m.method === 'mc.state' && m.params.body === f.body)).params.data;
    assert.equal(f.body, f.identity.body);
    assert.deepEqual(f.data.owner, f.identity.owner);
    assert.equal(f.data.kind, 'player');
    assert.equal(f.initialState.task, null);
    f.e = await until(() => f.o.entityByUuid(actor.bot.player.uuid));
    return c;
  };
  f.disconnect = async () => {
    f.c?.close();
    await f.c?.whenClosed();
    // close() is called again by reset/createSession and remains idempotent.
  };
  f.reconnect = async () => { await f.disconnect(); return f.connect(); };
  f.reset = async () => {
    await f.disconnect();
    await player.reset(); // Releases/unwinds before teleport or inventory changes.
    await f.connect();
  };
  await f.reset();
  f.upstreamCommit = upstream.commit;
  f.actor = actor; // Operator assertions only, never returned on the wire.
  return f;
}
