// Live disposable Paper only. Helper actions use the actual multi-server connector;
// the existing owner/RCON fixture provides independent world/equipment observations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { FaultProxy } from '../../driver/src/faultproxy.mjs';
import { fixture, until, sleep, agree, serverPos, distance, rcon } from '../../driver/conformance/fixture.mjs';
import { setBlock, blockViews, setHand, handViews, inventory, running, result } from '../../driver/conformance/blocks-fixture.mjs';

const target = { x: 4, y: 78, z: 0 };
const rows = () => {
  assert.ok(process.env.CRAFTMAX_STATE, 'load demo/server.sh env for the owned disposable server');
  return readFileSync(`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`, 'utf8')
    .trim().split('\n').filter(Boolean).map(JSON.parse);
};

async function setup(t, options = {}) {
  const endpoint = endpointConfig();
  const proxy = await new FaultProxy({ upstream: endpoint.url }).start();
  t.after(() => proxy.close());
  const f = await fixture(t);
  // The driver connection is fixture setup only; every action below uses Connector.
  const old = f.c;
  old.close();
  await old.whenClosed();
  f.wire = []; f.notifications = []; f.status = [];
  const c = new Connector({ servers: [{ id: 'paper', url: proxy.url, token: endpoint.token }],
    minIntervalMs: 1, random: () => 0,
    log: entry => f.wire.push(entry), ...options });
  t.after(() => c.stop());
  c.on('status', s => f.status.push(s));
  c.on('notification', n => f.notifications.push(n.message));
  c.start();
  // Test-only observation facade for shared three-view assertions. No sendRaw,
  // driver act, fake result, queue, or substitute connector implementation.
  f.c = {
    close: () => c.stop(),
    get violations() { return f.status.filter(s => s.state === 'protocol-failure' && !f.expectedProtocolFailure); },
    get inbox() { return f.notifications; },
    set inbox(value) { f.notifications = value; },
    act: async (...args) => { await sleep(120); return c.act(...args); },
    next: async (pred, { timeoutMs = 10000 } = {}) => {
      let found;
      await until(() => {
        const i = f.notifications.findIndex(pred);
        if (i < 0) return false;
        found = f.notifications.splice(i, 1)[0]; return true;
      }, timeoutMs);
      return found;
    },
  };
  f.transport = c; f.proxy = proxy; f.baseline = rows().length;
  await until(() => c.routes.has(f.body));
  return f;
}
const sent = (f, method) => f.wire.filter(e => e.direction === 'to_adapter' && e.message.method === method).at(-1)?.message;
async function audit(f, id, status) {
  const selected = () => rows().slice(f.baseline).filter(r => (r.id ?? r.action?.id) === id && r.result);
  await until(() => selected().length > 0);
  assert.equal(selected().length, 1, 'one authoritative terminal audit row');
  assert.equal(selected()[0].result.status, status);
  return selected()[0].result;
}
async function recovered(f, generation) {
  await until(() => f.transport.health()[0].generation > generation && f.transport.routes.has(f.body));
}

test('T-CONN Paper dup: duplicated place is applied once, with one returned outcome', async t => {
  const f = await setup(t);
  await setHand(f, 'minecraft:dirt', 2);
  f.proxy.rules.push({ method: 'mc.place', action: 'duplicate', copies: 2 });
  const outcome = await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:dirt' });
  assert.equal(outcome.source, 'adapter'); result(outcome, 'done', 'placed');
  await blockViews(f, target, 'minecraft:dirt'); await inventory(f, [{ item: 'minecraft:dirt', count: 1 }]);
  assert.deepEqual(await audit(f, outcome.id, 'done'), outcome.result);
  assert.equal(outcome.result.evidence.changed.length, 1);
  assert.equal(f.proxy.events.filter(e => e.action === 'duplicate').length, 1);
  assert.equal(f.wire.filter(e => e.direction === 'to_adapter' && e.message.id === outcome.id).length, 1);
});

test('T-CONN Paper drop: running dig cancels, fresh routes reconcile and never replay', async t => {
  const f = await setup(t);
  await setBlock(f, target, 'minecraft:stone');
  const generation = f.transport.health()[0].generation;
  const pending = f.transport.act('mc.dig', f.body, { ...target, expectedBlock: 'minecraft:stone' }, { deadline_s: 20 });
  const id = sent(f, 'mc.dig').id;
  await running(f, id);
  f.proxy.rules.push({ direction: 'up', method: 'mc.query', action: 'drop' });
  const query = await f.c.act('mc.query', f.body, { what: 'inventory' });
  assert.equal(query.source, 'local'); result(query, 'cancelled', 'disconnected');
  const outcome = await pending;
  assert.equal(outcome.source, 'local'); result(outcome, 'cancelled', 'disconnected');
  assert.equal((await audit(f, id, 'cancelled')).code, 'disconnected');
  f.proxy.rules = [];
  await recovered(f, generation);
  await blockViews(f, target, 'minecraft:stone'); assert.equal((await inventory(f, [])).task, null);
  assert.equal(f.wire.filter(e => e.direction === 'to_adapter' && e.message.id === id).length, 1);
  assert.equal(f.proxy.events.filter(e => e.action === 'drop').length, 1);
});

test('T-CONN Paper slow: actual 70-second held timeout retains authoritative progress', { timeout: 95000 }, async t => {
  // Explicitly permit the observation window; production default is deadline+5s
  // and is tested independently below. Never turn the audit row into a wire result.
  const f = await setup(t, { resultGraceMs: 85000 }), initial = await serverPos(f);
  // Responses have no method: match the actual outbound ID.
  f.proxy.rules = [{ direction: 'down', action: 'delay', ms: 70000,
    match: m => m.id === sent(f, 'mc.goto')?.id }];
  const started = Date.now();
  const pending = f.transport.act('mc.goto', f.body, { x: 22, y: 100, z: 22 }, { deadline_s: 1 });
  const id = sent(f, 'mc.goto').id, terminal = await audit(f, id, 'timed_out');
  assert.equal(terminal.code, 'deadline');
  assert.ok(distance(terminal.evidence.pos, initial) > 0.5);
  assert.ok(!f.wire.some(e => e.direction === 'to_runtime' && e.message.id === id));
  await agree(f, terminal.evidence.pos, 1.75);
  const stopped = await serverPos(f), response = await pending;
  assert.ok(Date.now() - started >= 70000, 'real wall time, never scaled');
  assert.equal(response.source, 'adapter'); assert.deepEqual(response.result, terminal);
  await agree(f, stopped, 0.15);
  assert.equal(f.proxy.events.filter(e => e.action === 'delay').length, 1);
});

test('T-CONN Paper missing receipt: default grace closes uncertain session, never replays', { timeout: 20000 }, async t => {
  const f = await setup(t), generation = f.transport.health()[0].generation;
  f.proxy.rules.push({ direction: 'down', action: 'hold', key: 'late', match: m => m.id === sent(f, 'mc.goto')?.id });
  const pending = f.transport.act('mc.goto', f.body, { x: 22, y: 100, z: 22 }, { deadline_s: 1 });
  const id = sent(f, 'mc.goto').id, terminal = await audit(f, id, 'timed_out');
  const outcome = await pending;
  assert.equal(outcome.source, 'local'); result(outcome, 'cancelled', 'disconnected');
  await recovered(f, generation);
  f.proxy.release('late');
  await agree(f, terminal.evidence.pos, 1.75);
  assert.equal((await inventory(f, [])).task, null);
  assert.equal(f.wire.filter(e => e.direction === 'to_adapter' && e.message.id === id).length, 1);
  assert.ok(!f.wire.some(e => e.direction === 'to_runtime' && e.message.id === id), 'old-session receipt never reappears');
});

test('T-CONN Paper reorder: sequence fault fences routes, reconnects and preserves world truth', async t => {
  const f = await setup(t), at = await serverPos(f), generation = f.transport.health()[0].generation;
  f.expectedProtocolFailure = true;
  f.proxy.rules.push({ direction: 'down', method: 'mc.state', action: 'reorder', match: m => m.params.body === f.body });
  await f.c.act('mc.query', f.body, { what: 'inventory' });
  await until(() => f.proxy.events.length === 1);
  await f.c.act('mc.query', f.body, { what: 'inventory' });
  await until(() => f.status.some(s => s.state === 'protocol-failure'));
  f.proxy.rules = [];
  await recovered(f, generation);
  await inventory(f, []); await agree(f, at, 0.15);
  assert.equal(f.proxy.events.filter(e => e.action === 'reorder').length, 2);
});

test('T-CONN Paper killmid: held cancellation cannot mutate after kill or leave a route', async t => {
  const f = await setup(t);
  t.after(async () => {
    const r = await rcon();
    try { await r.run('helper release all'); await r.run('helper release Pip'); } finally { r.close(); }
  });
  await setBlock(f, target, 'minecraft:stone');
  const pending = f.transport.act('mc.dig', f.body, { ...target, expectedBlock: 'minecraft:stone' }, { deadline_s: 20 });
  const id = sent(f, 'mc.dig').id;
  await running(f, id);
  f.proxy.rules.push({ direction: 'down', id, action: 'hold', key: 'killed' });
  await f.r.run('helper kill Pip');
  const terminal = await audit(f, id, 'cancelled'); assert.equal(terminal.code, 'killed');
  await until(() => !f.transport.routes.has(f.body));
  await blockViews(f, target, 'minecraft:stone'); await handViews(f, null);
  f.proxy.release('killed');
  const outcome = await pending; assert.equal(outcome.source, 'adapter'); assert.deepEqual(outcome.result, terminal);
  const rejected = await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:dirt' });
  assert.equal(rejected.source, 'local'); result(rejected, 'cancelled', 'disconnected');
  await f.r.run('helper release Pip');
  await until(() => f.transport.routes.has(f.body));
  await inventory(f, []); await blockViews(f, target, 'minecraft:stone');
});

test('T-CONN Paper truncate: incomplete frame never admitted, item and block preserved', async t => {
  const f = await setup(t), generation = f.transport.health()[0].generation;
  await setHand(f, 'minecraft:dirt', 1);
  f.proxy.rules.push({ method: 'mc.place', action: 'truncate', bytes: 12 });
  const outcome = await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:dirt' });
  assert.equal(outcome.source, 'local'); result(outcome, 'cancelled', 'disconnected');
  await recovered(f, generation);
  await blockViews(f, target, 'minecraft:air'); await inventory(f, [{ item: 'minecraft:dirt', count: 1 }]);
  assert.equal(rows().slice(f.baseline).filter(r => (r.id ?? r.action?.id) === outcome.id).length, 0);
});
