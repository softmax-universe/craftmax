import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector, backoff } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

// Policy oracle only; the unchanged paper:restart suite proves physical custody.
test('reconnect delay keeps exponential jitter inside the recovery budget at every outage age', () => {
  for (const attempt of [0, 1, 2, 3, 4, 5, 10, 10000]) {
    const cap = attempt === 0 ? 2000 : 4000;
    for (const jitter of [0, 0.25, 0.5, 0.75, 1]) {
      assert.equal(backoff(attempt, () => jitter), cap / 2 * (1 + jitter));
    }
  }
});

// Real sockets and timers: return just AFTER a late retry was scheduled, with
// maximum jitter. A TCP open without authenticated hello must not reset attempts.
test('long unauthenticated outage recovers routes within 10s of return without replay', { timeout: 35000 }, async t => {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], random: () => 1 });
  t.after(() => c.stop());
  let offline = false, returnedAt;
  const delays = [];
  e.wss.on('connection', ws => { if (offline) ws.terminate(); });
  c.on('status', status => {
    if (status.state !== 'backoff') return;
    delays.push(status.delayMs);
    if (delays.length === 4) {
      returnedAt = performance.now();
      offline = false;
    }
  });
  c.start();
  await until(() => c.routes.size === 1);
  const initialGeneration = c.health()[0].generation;
  const uncertain = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  offline = true;
  e.latest.terminate();
  assert.equal((await uncertain).result.code, 'disconnected');
  assert.equal(c.routes.size, 0);
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
  await until(() => returnedAt !== undefined, 20000);
  await until(() => c.routes.size === 1 && c.health()[0].ready, 10000);
  assert.ok(performance.now() - returnedAt < 10000);
  assert.deepEqual(delays, [2000, 4000, 4000, 4000], 'TCP opens never reset the authenticated backoff');
  assert.equal(c.health()[0].generation, initialGeneration + 4);
  assert.equal(e.applications.length, 1, 'uncertain work was not replayed');
  assert.equal(c.health()[0].pending, 0);
  e.hold = false;
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  assert.equal(e.applications.length, 2);
  assert.notEqual(e.applications[0].id, e.applications[1].id);
  e.latest.terminate();
  await until(() => delays.length === 5);
  assert.equal(delays.at(-1), 2000, 'authenticated hello resets backoff');
});
