import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('sequence gaps fail closed before publishing or accepting more actions', async (t) => {
  for (const initial of [true, false]) {
    const e = await endpoint(t, { bodies: initial ? [] : [bodyId(1)] });
    const c = new Connector({ servers: [e.config] });
    t.after(() => c.stop());
    const events = [], states = [];
    c.on('notification', (n) => events.push(n));
    c.on('status', (s) => states.push(s.state));
    c.start();
    await until(() => c.health()[0].ready && c.routes.size === (initial ? 0 : 1));
    events.length = 0;
    e.latest.seq += 2; // Simulate missing lifecycle notifications, not malformed JSON.
    e.announce(e.latest, bodyId(1));
    await until(() => states.includes('protocol-failure') || events.length > 0);
    assert.equal(events.length, 0);
    assert.equal(c.health()[0].ready, false);
    assert.equal(c.routes.size, 0);
    assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'disconnected');
    assert.equal(e.applications.length, 0);
    c.stop();
  }
});

test('protocol-failure listeners cannot send work on the failed session', async (t) => {
  for (const gap of [false, true]) {
    const e = await endpoint(t);
    const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
    t.after(() => c.stop());
    let attempted;
    c.on('status', ({ state }) => {
      if (state === 'protocol-failure') attempted = c.act('mc.stop', bodyId(1));
    });
    c.start();
    await until(() => c.health()[0].ready && c.routes.size === 1);
    if (gap) { e.latest.seq += 2; e.announce(e.latest, bodyId(1)); }
    else e.latest.send('not-json');
    await until(() => attempted);
    assert.equal((await attempted).result.code, 'disconnected');
    // Wait for any frame sent by the synchronous callback to reach the endpoint.
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(e.applications.length, 0);
    assert.equal(c.routes.size, 0);
    c.stop();
  }
});

test('inbound log callbacks cannot dispatch through invalid sequence or departed routes', async (t) => {
  for (const mode of ['gap', 'regression', 'gone']) {
    const e = await endpoint(t);
    let armed = false, attempted;
    const c = new Connector({ servers: [e.config], minIntervalMs: 1, log: ({ direction }) => {
      if (armed && direction === 'to_runtime') {
        armed = false;
        attempted = c.act('mc.stop', bodyId(1));
      }
    } });
    t.after(() => c.stop());
    let failed = false;
    c.on('status', ({ state }) => { if (state === 'protocol-failure') failed = true; });
    c.start();
    await until(() => c.routes.size === 1);
    armed = true;
    if (mode === 'gap') e.latest.seq += 2;
    if (mode === 'regression') e.latest.seq = 0;
    e.gone(e.latest, bodyId(1));
    await until(() => failed || attempted);
    if (attempted) assert.equal((await attempted).result.code, 'disconnected');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(e.applications.length, 0, mode);
    assert.equal(c.routes.size, 0);
    c.stop();
  }
});

test('every endpoint credential is redacted in both directions, including overlapping tokens and regex metacharacters', async (t) => {
  const a = await endpoint(t, { token: 'h_0000', hold: true });
  const b = await endpoint(t, { id: 'b', bodies: [], token: bodyId(1) });
  const extra = await endpoint(t, { id: 'extra', bodies: [], token: 'fixture.[a]' });
  const logs = [];
  const c = new Connector({ servers: [a.config, b.config, extra.config], minIntervalMs: 1, log: (row) => logs.push(row) });
  t.after(() => c.stop());
  c.start();
  await until(() => c.health().every((s) => s.ready) && c.routes.size === 1);
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 1);
  const id = a.applications[0].id;
  a.latest.send(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, data: { code: 'bad_args' },
    message: `echo ${b.config.token} ${a.config.token} ${extra.config.token}` } }));
  assert.equal((await pending).source, 'protocol');
  assert.equal(a.applications[0].params.body, b.config.token); // Scrub only log copy.
  const outbound = logs.find((l) => l.message.method === 'mc.stop');
  assert.equal(outbound.message.params.body, '[REDACTED]');
  assert.equal(logs.find((l) => l.direction === 'to_runtime' && l.message.id === id).message.error.message, 'echo [REDACTED] [REDACTED] [REDACTED]');
  for (const token of [a.config.token, b.config.token, extra.config.token]) assert.equal(JSON.stringify(logs).includes(token), false);
});
