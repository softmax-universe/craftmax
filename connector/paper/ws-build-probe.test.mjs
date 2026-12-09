import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, until, sleep } from '../../driver/conformance/fixture.mjs';
import { setHand, blockViews } from '../../driver/conformance/blocks-fixture.mjs';
import { Connector } from '../index.mjs';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { Aide2Bridge } from '../aide2.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';

test('probe sustained builds', { timeout: 180000 }, async t => {
  const f = await fixture(t);
  f.c.close(); await f.c.whenClosed();
  const wire = [], status = [], messages = [];
  f.o.bot.on('messagestr', s => messages.push(s));
  const c = new Connector({ servers: [{ id: 'paper', ...endpointConfig() }], log: e => { wire.push(e); if(e.message.method !== 'mc.state') console.log('wire', JSON.stringify(e)); } });
  t.after(() => c.stop());
  c.on('status', s => { status.push(s); console.log('status', s); });
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: () => 'aide.2' });
  await once(wss, 'listening');
  t.after(async () => { for (const ws of wss.clients) ws.terminate(); await new Promise(r => wss.close(r)); });
  const replies = new Map(); let backend;
  wss.on('connection', ws => {
    backend = ws;
    ws.once('message', () => {
      ws.send(JSON.stringify({ binding: { frontend_id: 'fixture-front', version: '2', max_message_bytes: 1048576 } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } }));
      ws.on('message', data => {
        const m = JSON.parse(data);
        if (m.method === 'hello') ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { chat: { thread: 'fixture-thread', busy: false } } }));
        if (!m.method) { replies.get(m.id)?.(m); replies.delete(m.id); }
      });
    });
  });
  const bridge = new Aide2Bridge({ connector: c, platformURL: `http://127.0.0.1:${wss.address().port}`, workspaceId: 'fixture', token: 'fixture' });
  t.after(() => bridge.stop()); bridge.start();
  await until(() => c.routes.has(f.body) && bridge.ready);
  const request = (method, params) => new Promise(resolve => {
    const id = crypto.randomUUID(); replies.set(id, resolve);
    backend.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
  await request('subscribe', { sensor: 'mc_state', interval_ms: 50 });
  const ws = c.servers.get('paper').ws;
  const terminate = ws.terminate.bind(ws);
  ws.terminate = () => { console.log('TERMINATE', new Error().stack); terminate(); };
  // Fixture deliberately switches from its driver connection to the product Connector.
  // Observe that setup-only close before opening the measured workload window.
  await until(() => messages.some(s => s.includes('resting while disconnected.')));
  messages.length = 0;
  const start = performance.now();
  let builds = 0;
  while (performance.now() - start < 95000) {
    await f.r.run('fill 3 78 0 4 78 1 air');
    await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);
    await sleep(150);
    await setHand(f, 'minecraft:dirt', 64);
    const op = builds % 2 ? 'mc_blueprint' : 'mc_fill_area';
    const args = op === 'mc_blueprint'
      ? { x: 3, y: 78, z: 0, shape: 'floor', size: { x: 1, y: 1, z: 2 }, block: 'minecraft:dirt' }
      : { x: 3, y: 78, z: 0, x2: 3, y2: 78, z2: 1, block: 'minecraft:dirt' };
    const response = await request('act', { actuator: op, args: { body: f.body, args } });
    assert.ok(!response.error, JSON.stringify(response));
    const r = response.result.result;
    console.log('build outcome', JSON.stringify(r));
    assert.equal(r.source, 'adapter'); assert.equal(r.result.status, 'done');
    builds++;
    await blockViews(f, {x:3,y:78,z:0}, 'minecraft:dirt');
    await sleep(100);
    const query = await request('pull', { sensor: 'mc_query', args: { body: f.body, deadline_s: 30, args: { what: 'nearest_blocks' } } });
    assert.equal(query.result?.value.source, 'adapter', JSON.stringify(query));
    assert.equal(query.result.value.result.status, 'done');
    await sleep(100);
  }
  console.log('PROBE', {builds, elapsed: performance.now()-start, status, messages});
  assert.equal(c.health()[0].generation, 1);
  assert.equal(messages.filter(s=>s.includes('resting while disconnected.')).length, 0);
});