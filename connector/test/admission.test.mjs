import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

async function setup(t, limits, options = {}, endpointOptions = {}) {
  const e = await endpoint(t, { bodies: [bodyId(1), bodyId(2)], limits, ...endpointOptions });
  let time = 0;
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, now: () => time, ...options });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === e.bodies.length);
  return { c, e, at: (value) => { time = value; } };
}
const send = (c, n = 1) => c.act('mc.stop', bodyId(n));
const paced = async (p) => {
  const r = await p;
  assert.equal(r.source, 'local'); assert.equal(r.result.code, 'paced');
};

test('negotiated connection gap applies across bodies, without a queue or idle burst credit', async (t) => {
  const { c, e, at } = await setup(t, { actions_per_s_connection: 2, actions_per_s_body: 100 });
  assert.equal((await send(c)).source, 'adapter');
  at(504); await paced(send(c, 2));
  at(505); assert.equal((await send(c, 2)).source, 'adapter');
  at(100000); assert.equal((await send(c)).source, 'adapter');
  at(100001); await paced(send(c, 2));
  at(200000);
  // Advancing time does not release any of the locally refused calls.
  await new Promise((r) => setImmediate(r));
  assert.equal(e.applications.length, 3); assert.equal(c.health()[0].pending, 0);
});

test('negotiated body gap is independent; local minimum can only tighten admission', async (t) => {
  const { c, e, at } = await setup(t, { actions_per_s_connection: 100, actions_per_s_body: 2 });
  await send(c);
  at(15); assert.equal((await send(c, 2)).source, 'adapter');
  at(504); await paced(send(c));
  at(505); assert.equal((await send(c)).source, 'adapter');
  assert.equal(e.applications.length, 3);
  const other = await setup(t, { actions_per_s_connection: 100, actions_per_s_body: 100 }, { minIntervalMs: 800 });
  await send(other.c);
  other.at(799); await paced(send(other.c, 2));
  other.at(800); assert.equal((await send(other.c, 2)).source, 'adapter');
});

test('invalid calls consume no admission and pending cap does not release paced calls', async (t) => {
  const { c, e, at } = await setup(t, { actions_per_s_connection: 2, actions_per_s_body: 1 }, { maxPending: 1 }, { hold: true });
  assert.equal((await c.act('mc.stop', bodyId(1), { invalid: true })).result.code, 'bad_args');
  const p = send(c); await until(() => e.applications.length === 1);
  at(2000); await paced(send(c, 2));
  e.respond(e.latest, e.applications[0]); await p;
  assert.equal(e.applications.length, 1);
  e.hold = false; assert.equal((await send(c, 2)).source, 'adapter');
});

test('reconnect negotiates new budgets and forgets old admission, never uncertain work', async (t) => {
  const { c, e, at } = await setup(t, { actions_per_s_connection: 1, actions_per_s_body: 1 }, { random: () => 0 }, { hold: true });
  const p = send(c); await until(() => e.applications.length === 1);
  await paced(send(c, 2));
  e.limits = { actions_per_s_connection: 4, actions_per_s_body: 2 };
  e.latest.terminate(); assert.equal((await p).result.code, 'disconnected');
  assert.equal((await send(c)).result.code, 'disconnected');
  await until(() => e.connections === 2 && c.routes.size === 2);
  assert.equal(e.applications.length, 1);
  e.hold = false; assert.equal((await send(c)).source, 'adapter');
  at(254); await paced(send(c, 2));
  at(255); assert.equal((await send(c, 2)).source, 'adapter');
  at(504); await paced(send(c));
  at(510); assert.equal((await send(c)).source, 'adapter');
  assert.equal(e.applications.length, 4);
  assert.equal(new Set(e.applications.map((m) => m.id)).size, 4);
});

test('admission is per endpoint, even when both advertise one action per second', async (t) => {
  const a = await endpoint(t, { limits: { actions_per_s_connection: 1, actions_per_s_body: 1 } });
  const b = await endpoint(t, { id: 'b', bodies: [bodyId(2)], limits: { actions_per_s_connection: 1, actions_per_s_body: 1 } });
  const c = new Connector({ servers: [a.config, b.config], now: () => 0 });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 2);
  assert.equal((await send(c)).source, 'adapter'); assert.equal((await send(c, 2)).source, 'adapter');
  await paced(send(c)); await paced(send(c, 2));
  assert.equal(a.applications.length, 1); assert.equal(b.applications.length, 1);
});

test('stalled and reentrant outbound logger cannot bunch actual sends or overfill pending', async (t) => {
  for (const maxPending of [1, 10]) {
    let at, c, nested, armed = false;
    const fixture = await setup(t, { actions_per_s_connection: 2, actions_per_s_body: 2 }, {
      maxPending, log: ({ direction, message }) => {
        if (armed && direction === 'to_adapter' && message.method === 'mc.stop') {
          armed = false; at(10000); nested = send(c, 2);
        }
      },
    });
    ({ c, at } = fixture); armed = true;
    const outer = send(c);
    assert.equal((await nested).source, 'adapter'); await paced(outer);
    at(10504); await paced(send(c));
    at(10505); assert.equal((await send(c)).source, 'adapter');
    assert.equal(fixture.e.applications.length, 2);
    c.stop();
  }
});

test('send cadence starts after a synchronous log stall, not before it', async (t) => {
  let at, armed = false;
  const fixture = await setup(t, { actions_per_s_connection: 2, actions_per_s_body: 2 }, {
    log: ({ direction, message }) => {
      if (armed && direction === 'to_adapter' && message.method === 'mc.stop') { armed = false; at(10000); }
    },
  });
  ({ at } = fixture); armed = true; await send(fixture.c);
  at(10001); await paced(send(fixture.c, 2));
  at(10505); assert.equal((await send(fixture.c, 2)).source, 'adapter');
});

for (const key of ['actions_per_s_connection', 'actions_per_s_body']) for (const value of [0, -1, 1.5, null, '2', undefined]) {
  test(`invalid negotiated ${key} ${JSON.stringify(value)} fails closed before routing`, async (t) => {
    const e = await endpoint(t, { limits: { [key]: value } });
    const c = new Connector({ servers: [e.config], random: () => 0 });
    t.after(() => c.stop()); c.start();
    await until(() => c.health()[0].generation === 1 && !c.servers.get('a').ws);
    assert.equal(c.routes.size, 0); assert.equal((await send(c)).result.code, 'disconnected');
    assert.equal(e.applications.length, 0);
  });
}

test('deterministic 10,000-action socket oracle respects both rolling budgets and bounds body memory', async (t) => {
  const limits = { actions_per_s_connection: 7, actions_per_s_body: 3 };
  // Synthetic admission time compresses >30 minutes into seconds; provision
  // an explicit finite ingress burst for the 10k responses (not production defaults).
  const { c, e, at } = await setup(t, limits, { ingressBurst: 12000 }, {
    bodies: Array.from({ length: 100 }, (_, i) => bodyId(i + 1)),
  });
  const connection = [], bodies = new Map();
  let time = 0;
  for (let i = 0; i < 10000; i++) {
    const n = i < 5000 ? i % 100 + 1 : 1;
    time += i < 5000 ? 148 : 339;
    at(time);
    assert.equal((await send(c, n)).source, 'adapter');
    while (connection.length && time - connection[0] >= 1000) connection.shift();
    const recent = bodies.get(n) ?? [];
    while (recent.length && time - recent[0] >= 1000) recent.shift();
    connection.push(time); recent.push(time); bodies.set(n, recent);
    assert.ok(connection.length <= limits.actions_per_s_connection);
    assert.ok(recent.length <= limits.actions_per_s_body);
    assert.ok(c.servers.get('a').bodyNext.size <= 3, 'expired helper entries are pruned');
  }
  assert.equal(e.applications.length, 10000);
  assert.equal(new Set(e.applications.map((m) => m.id)).size, 10000);
  at(time + 10000); await send(c, 2);
  assert.equal(c.servers.get('a').bodyNext.size, 1);
  t.diagnostic('10000 connector actions / 100 fixture bodies / 10000 unique IDs; independent rolling-window oracle, synthetic admission time, real loopback sockets; not a wall-clock hour or Paper proof');
});
