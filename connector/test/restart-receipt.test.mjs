import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { FaultProxy } from '../../driver/src/faultproxy.mjs';
import { holdRestartReceipt } from '../paper/restart-receipt.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('restart receipt hold refuses unbound IDs instead of matching notification IDs', () => {
  for (const id of [undefined, null, '', 1]) {
    const proxy = { rules: [] };
    assert.throws(() => holdRestartReceipt(proxy, id), /ID must be bound/);
    assert.equal(proxy.rules.length, 0);
  }
});

test('restart fixture holds only the bound receipt while sequenced events keep flowing', async t => {
  const e = await endpoint(t, { hold: true });
  const proxy = await new FaultProxy({ upstream: e.config.url }).start();
  t.after(() => proxy.close());
  const wire = [], statuses = [], events = [];
  const c = new Connector({ servers: [{ ...e.config, url: proxy.url }],
    log: entry => wire.push(entry), random: () => 0 });
  t.after(() => c.stop());
  c.on('status', s => statuses.push(s));
  c.on('notification', n => events.push(n));
  c.start();
  await until(() => c.routes.size === 1);
  let settled = false;
  // Same no-yield ordering as paper/restart.mjs: act, capture its logged ID, arm.
  const pending = c.act('mc.stop', bodyId(1)).then(r => { settled = true; return r; });
  const id = wire.filter(w => w.direction === 'to_adapter' && w.message.method === 'mc.stop').at(-1).message.id;
  holdRestartReceipt(proxy, id);
  await until(() => e.applications.length === 1);
  // Notifications before AND after the receipt must pass without sequence gaps.
  e.announce(e.latest, bodyId(2));
  e.respond(e.latest, e.applications[0]);
  e.announce(e.latest, bodyId(3));
  await until(() => c.routes.size === 3 && proxy.events.length === 1);
  assert.equal(settled, false);
  assert.deepEqual(proxy.events.map(r => r.action), ['hold']);
  assert.equal(c.servers.get('a').pending.has(id), true);
  assert.equal(wire.some(w => w.direction === 'to_runtime' && w.message.id === id), false);
  assert.equal(events.length, 3);
  assert.equal(statuses.some(s => s.state === 'protocol-failure'), false);
  proxy.release('restart-receipt');
  assert.equal((await pending).source, 'adapter');
  assert.equal(e.applications.length, 1);
});

test('negative control: old undefined-ID predicate consumes a notification and creates a sequence gap', async t => {
  const e = await endpoint(t);
  const proxy = await new FaultProxy({ upstream: e.config.url }).start();
  t.after(() => proxy.close());
  const c = new Connector({ servers: [{ ...e.config, url: proxy.url }], random: () => 0 });
  t.after(() => c.stop());
  const statuses = [];
  c.on('status', s => statuses.push(s));
  c.start();
  await until(() => c.routes.size === 1);
  let unboundId;
  proxy.rules.push({ direction: 'down', action: 'hold', key: 'old-rule', match: msg => msg.id === unboundId });
  e.announce(e.latest, bodyId(2));
  e.announce(e.latest, bodyId(3));
  await until(() => statuses.some(s => s.state === 'protocol-failure'));
  assert.equal(c.routes.size, 0, 'connector correctly fences the gap');
  assert.deepEqual(proxy.events.map(r => r.action), ['hold']);
  assert.equal(e.applications.length, 0);
});
