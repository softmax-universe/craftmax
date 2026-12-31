import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

async function connect(t, options = {}, endpointOptions = {}) {
  const e = await endpoint(t, endpointOptions);
  const statuses = [];
  const c = new Connector({ servers: [e.config], ...options });
  c.on('status', s => statuses.push(s));
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  return { e, c, statuses };
}

// behavior: transport.status-observer-isolation
test('throwing ready observers leave authenticated transport usable and other observers notified', async t => {
  const e = await endpoint(t);
  const c = new Connector({ servers: [e.config] });
  t.after(() => c.stop());
  const statuses = [];
  let onceCalls = 0;
  c.once('status', () => { onceCalls++; throw Error('private observer text'); });
  c.on('status', () => { throw Error('fixture-token private observer text'); });
  c.on('status', s => statuses.push(s));
  c.start();
  await until(() => c.routes.size === 1);
  const ws = c.servers.get('a').ws;
  const result = await c.act('mc.stop', bodyId(1));
  assert.equal(result.source, 'adapter');
  assert.equal(c.health()[0].ready, true);
  assert.equal(c.servers.get('a').ws, ws);
  assert.equal(onceCalls, 1);
  assert.deepEqual(statuses.map(s => s.state), ['ready']);
  assert.equal(e.connections, 1);
  assert.equal(e.applications.length, 1);
});

test('throwing backoff observers cannot suppress loss, settlement or reconnect, and never replay', async t => {
  const { e, c, statuses } = await connect(t, { random: () => 0 }, { hold: true });
  const lost = [];
  let settled = 0;
  c.on('status', () => { throw Error('fixture-token private observer text'); });
  const afterThrow = [];
  c.on('status', s => afterThrow.push(s));
  c.on('transport-closed', event => lost.push(event));
  const generation = c.health()[0].generation;
  const pending = c.act('mc.stop', bodyId(1)).then(result => { settled++; return result; });
  await until(() => e.applications.length === 1);
  e.latest.close(1000, 'fixture-token private peer text');
  const result = await pending;
  assert.equal(result.source, 'local');
  assert.equal(result.result.status, 'cancelled');
  assert.equal(result.result.code, 'disconnected');
  await until(() => e.connections === 2 && c.routes.size === 1);
  assert.equal(settled, 1);
  assert.deepEqual(lost, [{ server: 'a', generation, intentional: false, disabled: false }]);
  assert.equal(c.health()[0].pending, 0);
  assert.equal(e.applications.length, 1, 'reconnect must not replay held work');
  assert.equal(afterThrow.filter(s => s.state === 'backoff').length, 1);
  assert.equal(statuses.filter(s => s.state === 'backoff').length, 1);
  assert.ok(!JSON.stringify(afterThrow).includes('fixture-token'));
  assert.ok(!JSON.stringify(afterThrow).includes('private'));
});

test('throwing refusal diagnostics preserve terminal authentication budget', async t => {
  const e = await endpoint(t);
  let attempts = 0;
  const c = new Connector({ servers: [{ ...e.config, token: undefined,
    credential: () => { attempts++; throw Error('private credential failure'); }, maxAuthRetries: 1 }], random: () => 0 });
  t.after(() => c.stop());
  c.on('status', () => { throw Error('private diagnostic failure'); });
  const statuses = [];
  c.on('status', s => statuses.push(s));
  c.start();
  await until(() => statuses.some(s => s.state === 'refused'));
  assert.equal(attempts, 2);
  assert.equal(e.connections, 0);
  assert.equal(c.health()[0].disabled, true);
  assert.deepEqual(statuses.map(s => s.state), ['backoff', 'refused']);
  assert.ok(!JSON.stringify(statuses).includes('private'));
});

test('throwing protocol-failure diagnostics preserve reconnect and loss delivery', async t => {
  const { e, c } = await connect(t, { random: () => 0 });
  const lost = [];
  const statuses = [];
  c.on('transport-closed', s => lost.push(s));
  c.on('status', () => { throw Error('private diagnostic failure'); });
  c.on('status', s => statuses.push(s));
  e.latest.send('not JSON: fixture-token private peer text');
  await until(() => e.connections === 2 && c.routes.size === 1);
  assert.deepEqual(statuses.map(s => s.state), ['backoff', 'protocol-failure', 'ready']);
  assert.equal(statuses[0].cause, 'protocol-failure');
  assert.equal(lost.length, 1);
  assert.equal(c.health()[0].ready, true);
  assert.equal(e.applications.length, 0);
  assert.ok(!JSON.stringify(statuses).includes('private'));
  assert.ok(!JSON.stringify(statuses).includes('fixture-token'));
});

for (const state of ['ready', 'backoff', 'protocol-failure']) {
  test(`reentrant throwing ${state} status listener cannot retire stop/start replacement`, async t => {
    const e = await endpoint(t);
    const c = new Connector({ servers: [e.config], random: () => 0 });
    t.after(() => c.stop());
    let replaced = false;
    let replacement;
    const lost = [];
    c.on('transport-closed', event => lost.push(event));
    c.on('status', s => {
      if (s.state !== state || replaced) return;
      replaced = true;
      c.stop(); c.start();
      replacement = c.servers.get('a').ws;
      throw Error('private reentrant failure');
    });
    c.start();
    if (state !== 'ready') {
      await until(() => c.routes.size === 1);
      if (state === 'backoff') e.latest.close(1000);
      else e.latest.send('invalid JSON');
    }
    await until(() => replaced && e.connections === 2 && c.routes.size === 1);
    assert.equal(c.servers.get('a').ws, replacement);
    assert.equal(c.health()[0].generation, 2);
    assert.equal(c.health()[0].ready, true);
    assert.equal(lost.length, 1);
    assert.equal(lost[0].generation, 1);
    assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
    assert.equal(e.applications.length, 1);
    assert.ok(!c.servers.get('a').retry || c.servers.get('a').retry._destroyed);
  });
}

// Keep the real result fence: pongs prove transport liveness, not completion.
test('result timeout identifies the expired action even with recent pongs', async t => {
  const { e, c, statuses } = await connect(t, { resultGraceMs: 10, pingMs: 20 }, { hold: true });
  let pongs = 0;
  c.servers.get('a').ws.on('pong', () => pongs++);
  const result = await c.act('mc.stop', bodyId(1), {}, { deadline_s: 1 });
  assert.equal(result.result.code, 'disconnected');
  const status = statuses.find(s => s.state === 'backoff');
  assert.equal(status.cause, 'result-timeout');
  assert.equal(status.pending, 1);
  assert.equal(status.pendingAction.id, result.id);
  assert.equal(status.pendingAction.op, 'mc.stop');
  assert.equal(status.pendingAction.deadlineMs, 1000);
  assert.ok(status.pendingAction.ageMs >= 1000);
  assert.ok(status.receiveAgeMs < status.pendingAction.ageMs);
  assert.ok(pongs > 0);
  assert.equal(c.routes.size, 0);
  assert.equal(c.health()[0].pending, 0);
  assert.equal(e.applications.length, 1, 'no replay');
});

test('silence timeout is distinct from a missing result', async t => {
  const { e, c, statuses } = await connect(t, { silenceMs: 100, pingMs: 20 });
  e.latest._autoPong = false;
  await until(() => statuses.some(s => s.state === 'backoff'));
  const status = statuses.find(s => s.state === 'backoff');
  assert.equal(status.cause, 'silence-timeout');
  assert.ok(status.receiveAgeMs >= 100);
  assert.equal(status.pending, 0);
  assert.equal(status.pendingAction, undefined);
  assert.equal(c.health()[0].ready, false);
});

test('peer close reports only its code, never peer-supplied reason text', async t => {
  const { e, statuses } = await connect(t);
  e.latest.close(1000, 'fixture-token private-player-chat');
  await until(() => statuses.some(s => s.state === 'backoff'));
  const status = statuses.find(s => s.state === 'backoff');
  assert.equal(status.cause, 'peer-close');
  assert.equal(status.closeCode, 1000);
  assert.ok(!JSON.stringify(statuses).includes('fixture-token'));
  assert.ok(!JSON.stringify(statuses).includes('private-player-chat'));
});

test('diagnostic scalar values use credential redaction without preventing retry', async t => {
  const { e, statuses } = await connect(t, {}, { token: '1000' });
  e.latest.close(1000);
  await until(() => statuses.some(s => s.state === 'backoff'));
  const status = statuses.find(s => s.state === 'backoff');
  assert.equal(status.closeCode, '[REDACTED]');
  assert.ok(!JSON.stringify(status).includes('1000'));
  await until(() => e.connections === 2);
});
