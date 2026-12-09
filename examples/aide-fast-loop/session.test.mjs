import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { offlineEndpoint } from './offline.mjs';
import { createSession, until, attachEndpoint } from './session.mjs';
import { localPolicyRelay } from './relay.mjs';

test('session budgets more than 1024 requests without evicting answered IDs', async () => {
  const endpoint = await offlineEndpoint();
  let session;
  try {
    session = await createSession({ offline: true, serverConfig: endpoint.config });
    for (let i = 0; i < 1030; i++) {
      // Exercise capacity, not the independent ingress burst limiter.
      await delay(50);
      const result = await session.call('pull', { sensor: 'mc_bodies', args: {} });
      assert.equal(result.value.bodies.length, 1);
    }
    assert.ok(session.bridge.answered.size > 1024);
    assert.equal(session.healthy(), true);
  } finally { await session?.close(); await endpoint.close(); }
});

test('relay loss is counted and cannot become healthy through reconnect', async () => {
  const endpoint = await offlineEndpoint();
  let session;
  try {
    session = await createSession({ offline: true, serverConfig: endpoint.config });
    session.socket.close();
    await until(() => session.metrics.disconnects > 0);
    assert.equal(session.metrics.disconnects, 1);
    assert.equal(session.healthy(), false);
    assert.equal(session.latest.size, 0);
    assert.throws(() => session.call('pull', { sensor: 'mc_bodies', args: {} }), /Relay lost/);
  } finally { await session?.close(); await endpoint.close(); }
});

test('live-adapter stub path has no private backend dependency', async () => {
  const endpoint = await offlineEndpoint();
  let session;
  try {
    session = await createSession({ serverConfig: endpoint.config });
    assert.ok(session.healthy());
    assert.equal(session.backend, undefined);
    assert.equal((await session.call('pull', { sensor: 'mc_bodies', args: {} })).value.bodies.length, 1);
  } finally { await session?.close(); await endpoint.close(); }
});

test('pluggable endpoint speaks standard AIDE 2 over a real WebSocket', async () => {
  const endpoint = await offlineEndpoint();
  const relay = await localPolicyRelay();
  let session;
  try {
    session = attachEndpoint({ serverConfig: endpoint.config, platformURL: relay.platformURL,
      workspaceId: relay.workspaceId, token: relay.token });
    await until(() => session.bridge.ready && session.bridge.bodies.size === 1 && !session.bridge.registering);
    const result = await relay.request('pull', { sensor: 'mc_bodies', args: {} });
    assert.equal(result.value.bodies.length, 1);
    assert.equal(relay.stats.connections, 1);
    assert.equal(relay.stats.errors.length, 0);
  } finally { session?.close(); await relay.close(); await endpoint.close(); }
});
