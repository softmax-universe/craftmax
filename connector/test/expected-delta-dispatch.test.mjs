import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const args = { x: 1, y: 70, z: 2 };
const result = (status = 'done', progress = false) => ({ status,
  code: status === 'done' ? 'broken' : 'not_in_claim', note: '',
  evidence: status === 'done' ? { changed: progress ? [{ pos: args, from: 'minecraft:stone', to: 'minecraft:air' }] : [], held: null } : {},
});
async function setup(t, options = {}) {
  const e = await endpoint(t, { bodies: [bodyId(1), bodyId(2)], ops: ['mc.dig', 'mc.stop', 'mc.query', 'mc.till_sow', 'mc.torch'] });
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: m.method === 'mc.stop' ? { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } } : result() }));
  let time = 0;
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, now: () => time, ...options });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 2);
  const act = (op = 'mc.dig', value = args, body = bodyId(1), opts) => {
    time += 1000; return c.act(op, body, value, opts);
  };
  return { c, e, act };
}

test('actual dispatch sends only three zero-progress mutations, including changed argument key order', async t => {
  const { c, e, act } = await setup(t);
  const outcomes = []; c.on('action-outcome', value => outcomes.push(value));
  for (let i = 0; i < 3; i++) assert.equal((await act()).source, 'adapter');
  for (let i = 0; i < 10; i++) {
    const r = await act('mc.dig', { z: 2, x: 1, y: 70 });
    assert.equal(r.source, 'local'); assert.equal(r.result.code, 'stall_detected');
    assert.deepEqual(r.result.evidence, { op: 'mc.dig', surprises: 3, limit: 3 });
  }
  assert.equal(e.applications.length, 3);
  assert.equal(outcomes.filter(x => x.result.code === 'stall_detected').length, 10);
  assert.equal((await act('mc.stop', {})).source, 'adapter');
  assert.equal((await act()).result.code, 'stall_detected', 'Stop is not mutation progress');
  assert.equal((await act('mc.dig', args, bodyId(2))).source, 'adapter');
  assert.equal((await act('mc.dig', { ...args, x: 3 })).source, 'adapter');
});

test('non-done receipts stop repeated native dispatch and cannot be bypassed with new deadlines', async t => {
  const { e, act } = await setup(t);
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: result('rejected') }));
  for (let i = 0; i < 3; i++) assert.equal((await act()).source, 'adapter');
  assert.equal((await act('mc.dig', args, bodyId(1), { deadline_s: 20 })).result.code, 'stall_detected');
  assert.equal(e.applications.length, 3);
});

test('optional mutations also stop at three terminal refusals on the actual wire', async t => {
  const { e, act } = await setup(t);
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: result('rejected') }));
  for (const [op, value] of [['mc.till_sow', { ...args, seed: 'minecraft:wheat_seeds' }], ['mc.torch', { force: true }]]) {
    for (let i = 0; i < 3; i++) assert.equal((await act(op, value)).source, 'adapter');
    for (let i = 0; i < 10; i++) assert.equal((await act(op, value)).result.code, 'stall_detected');
    assert.equal(e.applications.filter(x => x.method === op).length, 3);
  }
});

test('steady progress and a progress receipt after two surprises remain dispatchable', async t => {
  const { e, act } = await setup(t);
  await act(); await act();
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: result('done', true) }));
  for (let i = 0; i < 30; i++) assert.equal((await act()).source, 'adapter');
  assert.equal(e.applications.length, 32);
});

test('held terminal receipt paces concurrent mutations without blocking emergency Stop', async t => {
  const { e, act } = await setup(t);
  e.hold = true;
  const first = act(); await until(() => e.applications.length === 1);
  for (let i = 0; i < 10; i++) assert.equal((await act()).result.code, 'paced');
  assert.equal(e.applications.length, 1);
  e.respond(e.latest, e.applications[0]); await first;
  e.hold = false; await act(); await act();
  assert.equal((await act()).result.code, 'stall_detected');
  assert.equal((await act('mc.stop', {}, bodyId(1), { safetyStop: true })).source, 'adapter');
  assert.equal(e.applications.filter(x => x.method === 'mc.dig').length, 3);
});

test('route replacement isolates old terminal receipts and surprise state', async t => {
  const { c, e, act } = await setup(t);
  await act(); await act();
  e.hold = true;
  const old = act(); await until(() => e.applications.length === 3);
  const previous = c.routes.get(bodyId(1));
  e.gone(e.latest, bodyId(1)); e.announce(e.latest, bodyId(1));
  await until(() => c.routes.get(bodyId(1)) !== previous);
  e.respond(e.latest, e.applications[2]); await old;
  e.hold = false;
  for (let i = 0; i < 3; i++) assert.equal((await act()).source, 'adapter');
  assert.equal((await act()).result.code, 'stall_detected');
  assert.equal(e.applications.length, 6);
});

test('reentrant logger cannot pre-admit an extra identical mutation', async t => {
  let act, nested, armed = false;
  const fixture = await setup(t, { log: ({ direction, message }) => {
    if (armed && direction === 'to_adapter' && message.method === 'mc.dig') {
      armed = false; nested = act();
    }
  } });
  ({ act } = fixture);
  await act(); await act(); armed = true;
  assert.equal((await act()).result.code, 'paced');
  assert.equal((await nested).source, 'adapter');
  assert.equal((await act()).result.code, 'stall_detected');
  assert.equal(fixture.e.applications.length, 3);
});
