import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { offlineEndpoint } from './offline.mjs';
import { createSession, until } from './session.mjs';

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
