// behavior: transport.notification-observer-isolation
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const observation = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.json', import.meta.url))).message;
const stopped = { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
function observe(e) {
  const message = structuredClone(observation);
  Object.assign(message.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
  e.latest.send(JSON.stringify(message));
  return message;
}
async function fixture(t) {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], random: () => 0 });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  const statuses = [];
  c.on('status', event => statuses.push(event));
  return { e, c, statuses };
}

for (const once of [false, true]) {
  for (const throwingDiagnostic of [false, true]) {
    test(`notification failure preserves held receipt; once=${once}, diagnostic throws=${throwingDiagnostic}`, { timeout: 3000 }, async t => {
      const { e, c, statuses } = await fixture(t);
      const route = c.routes.get(bodyId(1)), socket = c.servers.get('a').ws;
      const received = [], outcomes = [];
      let calls = 0, receiver;
      c[once ? 'once' : 'on']('notification', function () {
        receiver = this; calls++; throw Error('fixture-token callback-private-detail');
      });
      c.on('notification', event => received.push(event.message));
      c.on('status', event => {
        if (throwingDiagnostic && event.state === 'notification-observer-failed') throw Error('diagnostic-private-detail');
      });
      c.on('action-outcome', event => outcomes.push(event));
      const pending = c.act('mc.stop', bodyId(1));
      await until(() => e.applications.length === 1);
      const sent = [observe(e), observe(e)];
      await until(() => received.length === 2 || !c.health()[0].ready);
      assert.deepEqual(received, sent);
      assert.equal(receiver, c);
      assert.equal(calls, once ? 1 : 2);
      assert.equal(c.listenerCount('notification'), once ? 1 : 2);
      assert.equal(c.routes.get(bodyId(1)), route);
      assert.equal(c.servers.get('a').ws, socket);
      assert.equal(c.health()[0].generation, 1);
      assert.equal(c.health()[0].ready, true);
      assert.equal(c.health()[0].pending, 1);
      assert.equal(outcomes.length, 0);
      e.respond(e.latest, e.applications[0]);
      assert.deepEqual(await pending, { id: e.applications[0].id, source: 'adapter', result: stopped });
      assert.equal(outcomes.length, 1);
      assert.equal(c.health()[0].pending, 0);
      assert.equal(e.connections, 1);
      assert.equal(e.applications.length, 1, 'no replay');
      assert.deepEqual(statuses, Array(once ? 1 : 2).fill({ server: 'a', state: 'notification-observer-failed' }));
    });
  }
}

test('notification listener additions/removals use the current event snapshot', { timeout: 3000 }, async t => {
  const { e, c } = await fixture(t);
  const calls = [];
  const removed = () => calls.push('removed');
  const added = () => calls.push('added');
  c.once('notification', () => {
    calls.push('first'); c.off('notification', removed); c.on('notification', added);
    throw Error('private-detail');
  });
  c.on('notification', removed);
  observe(e);
  await until(() => calls.length === 2 || !c.health()[0].ready);
  assert.deepEqual(calls, ['first', 'removed']);
  observe(e); await until(() => calls.length === 3);
  assert.deepEqual(calls, ['first', 'removed', 'added']);
});

for (const restartFrom of ['notification', 'diagnostic', 'follow-start']) {
  test(`reentrant restart from ${restartFrom} fences stale publication`, { timeout: 3000 }, async t => {
    const { e, c, statuses } = await fixture(t);
    const oldSocket = c.servers.get('a').ws;
    const received = [];
    let restarts = 0;
    const restart = () => { restarts++; c.stop(); c.start(); throw Error('fixture-token private-detail'); };
    if (restartFrom === 'notification') c.once('notification', restart);
    if (restartFrom === 'diagnostic') {
      c.once('notification', () => { throw Error('private-detail'); });
      c.on('status', event => { if (event.state === 'notification-observer-failed') restart(); });
    }
    c.on('notification', event => received.push(event.message));
    // Exercise the pre-publication callback too: it can replace this socket.
    if (restartFrom === 'follow-start') c.routes.get(bodyId(1)).capabilities.ops.push('mc.follow');
    const pending = restartFrom === 'follow-start'
      ? c.act('mc.follow', bodyId(1), { dist: 3, seconds: 5 }, { onStarted: restart })
      : c.act('mc.stop', bodyId(1));
    await until(() => e.applications.length === 1);
    const message = structuredClone(observation);
    Object.assign(message.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
    message.params.data.task = e.applications[0].id;
    e.latest.send(JSON.stringify(message));
    assert.equal((await pending).result.code, 'disconnected', 'explicit stop, not observer failure, cancels old work');
    await until(() => c.routes.size === 1 && c.health()[0].generation === 2 && c.health()[0].ready);
    assert.equal(restarts, 1);
    assert.ok(!received.some(m => m.method === 'mc.state'), 'old event is not published into replacement session');
    assert.notEqual(c.servers.get('a').ws, oldSocket);
    oldSocket.emit('close', 4003);
    e.hold = false;
    assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
    assert.equal(c.health()[0].generation, 2);
    assert.equal(c.health()[0].ready, true);
    assert.equal(c.health()[0].disabled, false);
    assert.equal(e.connections, 2);
    assert.equal(e.applications.length, 2, 'old action never replayed');
    assert.ok(!statuses.some(s => ['protocol-failure', 'backoff'].includes(s.state)));
    assert.ok(!JSON.stringify(statuses).includes('private-detail'));
    assert.ok(!JSON.stringify(statuses).includes('fixture-token'));
  });
}

for (const invalid of ['json', 'schema', 'sequence']) {
  test(`negative control: ${invalid} still fails closed before notification consumers`, { timeout: 3000 }, async t => {
    const { e, c, statuses } = await fixture(t);
    let calls = 0;
    c.on('notification', () => { calls++; throw Error('private-detail'); });
    const pending = c.act('mc.stop', bodyId(1));
    await until(() => e.applications.length === 1);
    if (invalid === 'json') e.latest.send('not-json');
    else if (invalid === 'schema') e.latest.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: {} }));
    else { e.latest.seq += 2; observe(e); }
    assert.equal((await pending).result.code, 'disconnected');
    await until(() => statuses.some(s => s.state === 'protocol-failure'));
    assert.equal(calls, 0);
    assert.equal(c.health()[0].ready, false);
    assert.equal(c.routes.size, 0);
    assert.ok(statuses.some(s => s.state === 'backoff'));
    assert.equal(e.applications.length, 1);
  });
}
