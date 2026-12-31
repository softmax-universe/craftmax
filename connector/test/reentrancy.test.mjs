import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';
import { readFileSync } from 'node:fs';

const corner = { x: 0, y: 64, z: 0 };
const spatialArgs = {
  'mc.fill_area': { ...corner, x2: 1, y2: 64, z2: 0, block: 'minecraft:dirt' },
  'mc.clear_area': { ...corner, x2: 1, y2: 64, z2: 0 },
  'mc.blueprint': { ...corner, shape: 'floor', block: 'minecraft:dirt', size: { x: 2, y: 1, z: 1 } },
};
async function landmarkFixture(t) {
  const e = await endpoint(t, { hold: true, ops: [...Object.keys(spatialArgs), 'mc.stop'] });
  let clock = 0;
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, now: () => clock });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  const act = (op, args = spatialArgs[op] ?? {}, options = {}) => {
    clock += 1000; return c.act(op, bodyId(1), args, options);
  };
  return { c, e, act };
}

for (const op of Object.keys(spatialArgs)) {
  test(`throwing landmark observer preserves ${op} receipt and later dispatch`, { timeout: 3000 }, async t => {
    const { c, e, act } = await landmarkFixture(t);
    const observed = [], outcomes = [], statuses = [];
    c.on('landmark-outcome', event => { observed.push(event); throw Error('observer-private-detail'); });
    c.on('action-outcome', event => outcomes.push(event));
    c.on('status', event => statuses.push(event));
    const result = JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/result.${op}.json`, import.meta.url))).message.result;
    const landmark = { name: 'fixture' };
    const pending = act(op, spatialArgs[op], { landmark });
    await until(() => e.applications.length === 1);
    const frame = { jsonrpc: '2.0', id: e.applications[0].id, result };
    e.latest.send(JSON.stringify(frame));
    const receipt = await pending;
    assert.deepEqual(receipt, { id: frame.id, source: 'adapter', result });
    assert.equal(c.receiptSequence(receipt), 1);
    assert.deepEqual(c.actionObservation(receipt), { op, body: bodyId(1), click: undefined });
    assert.deepEqual(observed, [{ op, args: spatialArgs[op], landmark, id: frame.id,
      body: bodyId(1), server: 'a', generation: 1, source: 'adapter', result }]);
    assert.equal(c.health()[0].pending, 0);
    assert.equal(c.health()[0].ready, true);
    e.latest.send(JSON.stringify(frame));
    await until(() => statuses.some(x => x.state === 'unmatched-response'));
    assert.equal(observed.length, 1); assert.equal(outcomes.length, 1);
    assert.equal(statuses.filter(x => x.state === 'landmark-observer-failed').length, 1);
    assert.ok(!JSON.stringify(statuses).includes('observer-private-detail'));
    // A same-route mutation proves ExpectedDelta's pending ticket was released.
    const later = act(op);
    await until(() => e.applications.length === 2);
    e.latest.send(JSON.stringify({ ...frame, id: e.applications[1].id }));
    assert.equal((await later).source, 'adapter');
    assert.equal(c.health()[0].pending, 0);
  });
}

for (const mode of ['stop', 'disconnect', 'refused-safety-stop']) {
  test(`throwing landmark and diagnostic observers cannot interrupt ${mode} cleanup`, { timeout: 3000 }, async t => {
    const { c, e, act } = await landmarkFixture(t);
    const settled = [], landmarks = [], closed = [];
    c.on('landmark-outcome', event => { landmarks.push(event); throw Error('optional observer'); });
    c.on('status', event => { if (event.state === 'landmark-observer-failed') throw Error('diagnostic observer'); });
    c.on('transport-closed', event => closed.push(event));
    const spatial = act('mc.fill_area').then(x => { settled.push(x); return x; });
    await until(() => e.applications.length === 1);
    const sibling = act('mc.stop', {}, { safetyStop: true }).then(x => { settled.push(x); return x; });
    await until(() => e.applications.length === 2);
    const ws = c.servers.get('a').ws;
    if (mode === 'stop') assert.doesNotThrow(() => c.stop());
    else if (mode === 'disconnect') e.latest.close(4003);
    else e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: e.applications[1].id,
      result: { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} } }));
    const [first, second] = await Promise.all([spatial, sibling]);
    assert.equal(first.source, 'local'); assert.equal(first.result.code, 'disconnected');
    assert.equal(second.source, mode === 'refused-safety-stop' ? 'adapter' : 'local');
    assert.equal(second.result.code, mode === 'refused-safety-stop' ? 'not_in_claim' : 'disconnected');
    await until(() => e.wss.clients.size === 0 && ws.readyState === 3);
    assert.equal(c.servers.get('a').ws, null);
    assert.equal(c.health()[0].pending, 0); assert.equal(c.routes.size, 0);
    assert.equal(settled.length, 2); assert.equal(landmarks.length, 1); assert.equal(closed.length, 1);
    assert.equal(landmarks[0].source, 'local');
    c.stop(); assert.equal(settled.length, 2);
  });
}

// behavior: transport.stop-close-observer-isolation
for (const restart of [false, true]) {
  test(`stop isolates close observers across adapters, reentrant restart=${restart}`, { timeout: 5000 }, async t => {
    const endpoints = [
      await endpoint(t, { hold: true }),
      await endpoint(t, { id: 'b', bodies: [bodyId(2)], hold: true }),
    ];
    const c = new Connector({ servers: endpoints.map(e => e.config), random: () => 0,
      pingMs: 20, silenceMs: 200, handshakeMs: 200 });
    t.after(() => c.stop()); c.start();
    await until(() => c.routes.size === 2);
    const servers = [...c.servers.values()];
    const sockets = servers.map(s => s.ws);
    const timers = servers.flatMap(s => [s.handshake, s.ping]);
    const settled = [], outcomes = [], closed = [], statuses = [];
    c.on('action-outcome', event => outcomes.push(event));
    c.on('status', event => {
      statuses.push(event);
      if (event.state === 'transport-close-observer-failed') throw Error('diagnostic-private-detail');
    });
    const pending = endpoints.map((e, i) => c.act('mc.stop', bodyId(i + 1)).then(result => {
      settled.push(result); return result;
    }));
    await until(() => endpoints.every(e => e.applications.length === 1));
    timers.push(...servers.flatMap(s => [...s.pending.values()].map(p => p.timer)));
    let first = true;
    c.on('transport-closed', event => {
      closed.push(event);
      if (!first) return;
      first = false;
      if (restart) { c.stop(); c.start(); }
      throw Error('observer-private-detail fixture-token');
    });
    assert.doesNotThrow(() => c.stop());
    const receipts = await Promise.all(pending);
    for (let i = 0; i < receipts.length; i++) assert.deepEqual(receipts[i], {
      id: endpoints[i].applications[0].id, source: 'local',
      result: { status: 'cancelled', code: 'disconnected', note: '', evidence: {} },
    });
    await until(() => sockets.every(ws => ws.readyState === 3));
    assert.ok(timers.every(timer => timer._destroyed), 'old handshake, heartbeat and receipt timers cleared');
    assert.ok(servers.every(s => !s.retry || s.retry._destroyed), 'no old retry remains');
    assert.equal(settled.length, 2); assert.equal(outcomes.length, 2);
    assert.deepEqual(closed, ['a', 'b'].map(server => ({ server, generation: 1, intentional: true, disabled: false })));
    assert.equal(statuses.filter(x => x.state === 'transport-close-observer-failed').length, 1);
    assert.ok(!JSON.stringify(statuses).includes('private-detail'));
    assert.ok(!JSON.stringify(statuses).includes('fixture-token'));
    if (restart) {
      await until(() => c.routes.size === 2 && c.health().every(s => s.ready && s.generation === 2));
      assert.ok(servers.every((s, i) => s.ws !== sockets[i]));
      // Late old-socket callbacks cannot delete replacement routes or receipts.
      sockets.forEach(ws => ws.emit('close', 4003));
      endpoints.forEach(e => { e.hold = false; });
      const fresh = await Promise.all(endpoints.map((e, i) => c.act('mc.stop', bodyId(i + 1))));
      assert.ok(fresh.every(result => result.source === 'adapter'));
      assert.ok(c.health().every(s => s.ready && !s.disabled && s.pending === 0));
      c.stop();
    }
    await until(() => endpoints.every(e => e.wss.clients.size === 0));
    assert.equal(c.running, false); assert.equal(c.routes.size, 0);
    assert.ok(servers.every(s => s.ws === null && !s.ready && s.pending.size === 0));
    // Observe beyond minimum retry and heartbeat budgets: no connection/action replay.
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert.deepEqual(endpoints.map(e => e.connections), restart ? [2, 2] : [1, 1]);
    assert.deepEqual(endpoints.map(e => e.applications.length), restart ? [2, 2] : [1, 1]);
    assert.equal(settled.length, 2);
    assert.equal(outcomes.length, restart ? 4 : 2);
    assert.equal(closed.length, restart ? 4 : 2);
  });
}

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
