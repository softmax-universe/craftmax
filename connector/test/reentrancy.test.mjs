import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('logger mutation of caller args cannot bypass validation or diverge from the wire log', async (t) => {
  const e = await endpoint(t, { hold: true });
  const args = { x:1, y:2, z:3 };
  let logged;
  const c = new Connector({ servers: [e.config], log: (entry) => {
    if (entry.direction === 'to_adapter' && entry.message.method === 'mc.goto') {
      logged = structuredClone(entry.message);
      args.x = 'invalid';
    }
  } });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  // Add goto capability for this transport-only host-boundary test.
  c.routes.get(bodyId(1)).capabilities.ops.push('mc.goto');
  const pending = c.act('mc.goto', bodyId(1), args);
  await until(() => e.applications.length === 1);
  assert.deepEqual(e.applications[0].params.args, {x:1,y:2,z:3});
  assert.deepEqual(e.applications[0], logged);
  c.stop(); await pending;
});

test('JSON conversion is validated once and invalid or reentrant payloads fail locally', async (t) => {
  const e = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [e.config], minIntervalMs: 1 });
  t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  c.routes.get(bodyId(1)).capabilities.ops.push('mc.goto');
  const cyclic = {}; cyclic.self = cyclic;
  assert.equal((await c.act('mc.stop', bodyId(1), cyclic)).result.code, 'bad_args');
  assert.equal((await c.act('mc.goto', bodyId(1), { toJSON: () => ({ x:'invalid', y:2, z:3 }) })).result.code, 'bad_args');
  let calls = 0;
  const pending = c.act('mc.goto', bodyId(1), { toJSON: () => ({ x:++calls, y:2, z:3 }) });
  await until(() => e.applications.length === 1);
  assert.equal(calls, 1);
  assert.equal(e.applications[0].params.args.x, 1);
  c.stop(); await pending; c.start();
  await until(() => c.routes.size === 1);
  const r = await c.act('mc.stop', bodyId(1), { toJSON() { c.stop(); c.start(); return {}; } });
  assert.equal(r.result.code, 'disconnected');
  assert.equal(e.applications.length, 1);
});

for (const direction of ['to_adapter', 'to_runtime']) {
  for (const throws of [false, true]) {
    test(`reentrant ${direction} log hook restart, throws=${throws}, fences old work`, async (t) => {
      const e = await endpoint(t);
      let c, armed = false, restarted = false;
      c = new Connector({ servers: [e.config], random: () => 0, log: (entry) => {
        if (!armed || restarted || entry.direction !== direction) return;
        restarted = true;
        c.stop(); c.start();
        if (throws) throw new Error('old generation logger failure');
      } });
      t.after(() => c.stop()); c.start();
      await until(() => c.routes.size === 1);
      armed = true;
      const r = await c.act('mc.stop', bodyId(1));
      assert.equal(r.source, 'local');
      assert.equal(r.result.code, 'disconnected');
      await until(() => c.health()[0].ready && c.health()[0].generation === 2 && c.routes.size === 1);
      assert.equal(c.health()[0].disabled, false);
      assert.equal(e.connections, 2);
      assert.equal(e.applications.length, direction === 'to_adapter' ? 0 : 1);
      assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
    });
  }
}
