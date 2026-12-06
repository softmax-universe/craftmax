import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('T-CONN-reconnect: fresh hello/routes; uncertain in-flight action is never resent', async (t) => {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], random: () => 0, minIntervalMs: 1 });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  const p = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  e.latest.terminate();
  const r = await p;
  assert.equal(r.source, 'local');
  assert.equal(r.result.code, 'disconnected');
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
  await until(() => e.connections === 2 && c.routes.size === 1);
  assert.equal(e.applications.length, 1);
  assert.equal(c.health()[0].generation, 2);
  e.hold = false;
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  assert.equal(new Set(e.applications.map((m) => m.id)).size, 2);
});

test('T-CONN-routing simulation: 100 helpers/two fake servers, disconnect and reannounce within 10 s', async (t) => {
  const a = await endpoint(t, { bodies: Array.from({ length: 50 }, (_, i) => bodyId(i + 1)) });
  const b = await endpoint(t, { id: 'b', bodies: Array.from({ length: 50 }, (_, i) => bodyId(i + 51)) });
  const c = new Connector({ servers: [a.config, b.config], random: () => 0, minIntervalMs: 1 });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 100);
  for (const e of [a, b]) {
    for (const body of e.bodies) {
      await sleep(11);
      assert.equal((await c.act('mc.stop', body)).source, 'adapter');
    }
  }
  const at = performance.now();
  a.latest.terminate();
  await until(() => c.routes.size === 50);
  assert.equal(c.health()[1].ready, true);
  await until(() => a.connections === 2 && c.routes.size === 100);
  assert.ok(performance.now() - at < 10_000);
  for (const e of [a, b]) {
    for (const body of e.bodies) {
      await sleep(11);
      assert.equal((await c.act('mc.stop', body)).source, 'adapter');
    }
    assert.equal(e.applications.length, 100);
    assert.equal(new Set(e.applications.map((m) => m.id)).size, 100);
    assert.ok(e.applications.every((m) => e.bodies.includes(m.params.body)));
  }
});

test('reentrant host stop/start during backoff cannot schedule a stale retry or leak a socket', async (t) => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config], random: () => 0 });
  const pings = [];
  let restarted = false;
  c.on('status', (status) => {
    if (status.state === 'ready') pings.push(c.servers.get('a').ping);
    if (status.state === 'backoff' && !restarted) {
      restarted = true;
      c.stop(); c.start();
    }
  });
  // Also clears captured generation timers on the intentionally broken RED head.
  t.after(() => { c.stop(); for (const ping of pings) clearInterval(ping); });
  c.start();
  await until(() => c.routes.size === 1);
  e.latest.terminate();
  await until(() => e.connections === 2 && c.health()[0].ready);
  await sleep(1150);
  assert.equal(e.connections, 2, 'obsolete retry must not dial over the fresh session');
  assert.equal(e.wss.clients.size, 1, 'exactly one transport owns this server');
  assert.equal(c.health()[0].generation, 2);
});

test('protocol-failure listener restart cannot destroy the replacement generation', async (t) => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config], random: () => 0 });
  let replacement;
  c.on('status', (s) => {
    if (s.state === 'protocol-failure' && !replacement) {
      c.stop(); c.start();
      replacement = c.servers.get('a').ws;
    }
  });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  e.latest.send('not-json');
  await until(() => replacement !== undefined);
  assert.equal(c.servers.get('a').ws, replacement);
  await until(() => c.health()[0].ready);
  assert.equal(c.health()[0].generation, 2);
});

test('authentication rejection and replaced connection disable automatic reconnect', async (t) => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [{ ...e.config, token: 'wrong' }], random: () => 0 });
  t.after(() => c.stop()); c.start();
  await until(() => c.health()[0].disabled);
  await sleep(1100);
  assert.equal(e.connections, 1);
  assert.equal(c.routes.size, 0);
  const d = new Connector({ servers: [e.config], random: () => 0 });
  t.after(() => d.stop()); d.start();
  await until(() => d.routes.size === 1);
  e.latest.close(4003);
  await until(() => d.health()[0].disabled);
  await sleep(1100);
  assert.equal(e.connections, 2);
});

test('silence watchdog and bounded missing-result timer cancel and fence pending work', async (t) => {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], silenceMs: 100, pingMs: 20, resultGraceMs: 1 });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  // Ignore pings to prove the timer rather than relying on socket close.
  e.latest._autoPong = false;
  const p = c.act('mc.stop', bodyId(1));
  assert.equal((await p).result.code, 'disconnected');
  assert.equal(c.routes.size, 0);
  assert.equal(c.health()[0].pending, 0);
});
