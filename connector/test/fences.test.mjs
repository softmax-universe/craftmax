import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('missing result deadline fences the connection even while pongs arrive', async (t) => {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], resultGraceMs: 10, pingMs: 50 });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  const at = performance.now();
  const r = await c.act('mc.stop', bodyId(1), {}, { deadline_s: 1 });
  assert.equal(r.source, 'local');
  assert.equal(r.result.code, 'disconnected');
  assert.ok(performance.now() - at >= 1000);
  assert.equal(c.health()[0].ready, false);
  assert.equal(c.health()[0].pending, 0);
});

test('current-owner gone is delivered exactly once and removes the route', async (t) => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config] });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  const notifications = [];
  c.on('notification', (n) => notifications.push(n));
  e.gone(e.latest, bodyId(1));
  await until(() => c.routes.size === 0);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].message.method, 'body.gone');
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
});

test('log redacts a token echoed by the peer as well as the outgoing hello', async (t) => {
  const e = await endpoint(t, { hold: true });
  const logs = [];
  const c = new Connector({ servers: [e.config], log: (line) => logs.push(line) });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  const p = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: e.applications[0].id,
    result: { status: 'done', code: 'stopped', note: 'echo fixture-token', evidence: { cancelled: null } } }));
  assert.equal((await p).source, 'adapter');
  assert.ok(!JSON.stringify(logs).includes('fixture-token'));
});

test('unknown helper and stop-before-start cannot send; start is idempotent', async (t) => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config] });
  t.after(() => c.stop());
  c.stop();
  assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'disconnected');
  c.start(); c.start();
  await until(() => c.routes.size === 1);
  assert.equal((await c.act('mc.stop', bodyId(999))).result.code, 'disconnected');
  assert.equal(e.connections, 1);
  assert.equal(e.applications.length, 0);
});
