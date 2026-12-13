import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Connector, backoff } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

async function setup(t, options = {}, endpointOptions = {}) {
  const e = await endpoint(t, endpointOptions);
  const c = new Connector({ servers: [e.config], ...options });
  t.after(() => c.stop());
  c.start();
  await until(() => c.routes.size === e.bodies.length && c.health()[0].ready);
  return { c, e };
}

test('backoff: equal jitter bounded 1..4 seconds, capped at long outages', () => {
  assert.equal(backoff(0, () => 0), 1000);
  assert.equal(backoff(0, () => 1), 2000);
  for (const n of [0, 1, 2, 10, 10000]) {
    assert.ok(backoff(n, () => 0) >= 1000);
    assert.ok(backoff(n, () => 1) <= 4000);
  }
});

test('configuration rejects duplicate IDs, unsafe remote plaintext and invalid bounds', () => {
  const server = { id: 'a', url: 'ws://127.0.0.1:1', token: 'fixture' };
  assert.deepEqual(new Connector({ servers: [] }).health(), []); // discovery can start empty
  for (const options of [{ servers: [server, server] },
    { servers: [{ ...server, url: 'ws://example.com' }] },
    { servers: [server], minIntervalMs: 0 }, { servers: [server], maxPending: NaN }]) {
    assert.throws(() => new Connector(options));
  }
});

test('authenticated hello, validated act/result and token-redacted detached logs', async (t) => {
  const logs = [];
  const { c, e } = await setup(t, { log: (row) => logs.push(row) });
  const r = await c.act('mc.stop', bodyId(1));
  assert.equal(r.source, 'adapter');
  assert.equal(r.result.code, 'stopped');
  assert.equal(e.applications.length, 1);
  assert.ok(!JSON.stringify(logs).includes('fixture-token'));
  assert.equal(logs[0].message.params.token, '[REDACTED]');
  assert.equal(logs.filter((l) => l.direction === 'to_adapter').length, 2);
  logs[0].message.params.token = 'changed';
  assert.equal(e.messages[0].params.token, 'fixture-token');
});

test('schema, capability, advertised deadline and conservative reply budgets reject before send', async (t) => {
  const { c, e } = await setup(t);
  for (const [op, args, options, code] of [
    ['mc.goto', { x: 1 }, {}, 'bad_args'],
    ['mc.take', { x: 1, y: 1, z: 1, item: 'minecraft:dirt', count: 1 }, {}, 'unsupported'],
    ['mc.stop', {}, { deadline_s: 61 }, 'bad_args'],
    ['mc.reply', { text: 'x'.repeat(121) }, {}, 'limit_exceeded']]) {
    assert.equal((await c.act(op, bodyId(1), args, options)).result.code, code);
  }
  c.servers.get('a').hello.limits.deadline_s_max = 1;
  assert.equal((await c.act('mc.stop', bodyId(1), {}, { deadline_s: 2 })).result.code, 'limit_exceeded');
  assert.equal(e.applications.length, 0);
});

test('local pacing is explicit, per connection, and never queues hidden sends', async (t) => {
  const { c, e } = await setup(t, { minIntervalMs: 80 });
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'paced');
  await sleep(100);
  assert.equal(e.applications.length, 1);
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
});

test('opt-in pacing wait rechecks the window after competing body sends', async t => {
  const { c, e } = await setup(t, { minIntervalMs: 100 }, {
    bodies: [bodyId(1), bodyId(2)], limits: { actions_per_s_body: 100 },
  });
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  const outcomes = await Promise.all([1, 2].map(n =>
    c.act('mc.stop', bodyId(n), {}, { waitForPacing: true })));
  assert.deepEqual(outcomes.map(outcome => outcome.source), ['adapter', 'adapter']);
  assert.equal(e.applications.length, 3, 'each call sends exactly once');
});

test('opt-in pacing wait preserves abort, route and pending fences', async t => {
  const { c, e } = await setup(t, { minIntervalMs: 100, maxPending: 1 });
  await c.act('mc.stop', bodyId(1));
  const controller = new AbortController();
  const aborted = c.act('mc.stop', bodyId(1), {}, {
    waitForPacing: true, dispatchSignal: controller.signal,
  });
  controller.abort();
  assert.equal((await aborted).result.code, 'authority_revoked');
  const disconnected = c.act('mc.stop', bodyId(1), {}, { waitForPacing: true });
  c.stop();
  assert.equal((await disconnected).result.code, 'disconnected');
  assert.equal(e.applications.length, 1);
});

test('opt-in pacing wait is bounded and never retries a pending send', async t => {
  const { c, e } = await setup(t, { minIntervalMs: 2000, maxPending: 1 }, { hold: true });
  const first = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  assert.equal((await c.act('mc.stop', bodyId(1), {}, { waitForPacing: true })).result.code, 'paced');
  e.respond(e.latest, e.applications[0]);
  await first;
  const bounded = await c.act('mc.stop', bodyId(1), {}, { waitForPacing: true, deadline_s: 1 });
  assert.equal(bounded.result.code, 'paced');
  assert.equal(c.definitelyNotSent(bounded), true);
  assert.equal(e.applications.length, 1);
});

test('opt-in pacing wait refuses an expired call after a delayed wake', async t => {
  const { c, e } = await setup(t, { minIntervalMs: 1200 });
  await c.act('mc.stop', bodyId(1));
  const waiting = c.act('mc.stop', bodyId(1), {}, { waitForPacing: true, deadline_s: 1 });
  // Delay the timer until both the caller deadline and pacing window have passed.
  const stalledUntil = performance.now() + 1400;
  while (performance.now() < stalledUntil) {}
  const outcome = await waiting;
  assert.equal(outcome.result.code, 'paced');
  assert.equal(c.definitelyNotSent(outcome), true);
  assert.equal(e.applications.length, 1);
});

test('max pending bounds memory and caller promises settle on stop', async (t) => {
  const { c, e } = await setup(t, { maxPending: 1, minIntervalMs: 1 }, { hold: true });
  const p = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'paced');
  c.stop();
  assert.equal((await p).result.code, 'disconnected');
  assert.equal(c.routes.size, 0);
  assert.equal(c.health()[0].pending, 0);
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
});

test('bad JSON, binary, off-spec response and duplicate sequence fail closed', async (t) => {
  for (const payload of ['not-json', Buffer.from('{}'), JSON.stringify({ jsonrpc: '2.0', result: {} }),
    JSON.stringify({ jsonrpc: '2.0', method: 'body.gone', params: { seq: 1, at: Date.now(), body: bodyId(1), data: { reason: 'removed' } } })]) {
    const { c, e } = await setup(t);
    e.latest.send(payload);
    await until(() => !c.health()[0].ready);
    assert.equal(c.routes.size, 0);
    c.stop();
  }
});

test('duplicate completed replies never create another outcome', async (t) => {
  const { c, e } = await setup(t);
  const states = [];
  c.on('status', (s) => states.push(s.state));
  const r = await c.act('mc.stop', bodyId(1));
  e.respond(e.latest, { id: r.id });
  await until(() => states.includes('unmatched-response'));
  assert.equal(c.health()[0].pending, 0);
  assert.equal(c.health()[0].ready, true);
});

test('log failure disables connection without sending an unlogged action', async (t) => {
  let fail = false;
  const { c, e } = await setup(t, { log: () => { if (fail) throw new Error('disk full'); } });
  fail = true;
  const r = await c.act('mc.stop', bodyId(1));
  assert.equal(r.source, 'local');
  assert.equal(c.health()[0].disabled, true);
  assert.equal(e.applications.length, 0);
});

test('a newer appearance owns the route; late gone or socket close cannot erase it', async (t) => {
  const a = await endpoint(t);
  const b = await endpoint(t, { id: 'b', bodies: [] });
  const c = new Connector({ servers: [a.config, b.config] });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1 && c.health().every((s) => s.ready));
  b.announce(b.latest, bodyId(1));
  await until(() => c.routes.get(bodyId(1))?.server === 'b');
  const notifications = [];
  c.on('notification', (n) => notifications.push(n));
  a.gone(a.latest, bodyId(1));
  a.latest.terminate();
  await until(() => !c.health()[0].ready);
  assert.equal(notifications.length, 0);
  assert.equal(c.routes.get(bodyId(1)).server, 'b');
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  assert.equal(a.applications.length, 0);
  assert.equal(b.applications.length, 1);
});
