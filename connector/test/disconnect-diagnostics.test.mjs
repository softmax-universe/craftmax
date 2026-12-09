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
