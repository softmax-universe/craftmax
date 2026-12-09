// Owned disposable Paper only. Scripted Command Deck AIDE wire, no inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { fixture, until, sleep } from '../../driver/conformance/fixture.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { Connector } from '../index.mjs';
import { Aide2Bridge } from '../aide2.mjs';

const duration = Number(process.env.CRAFTMAX_AREA_SOAK_MS ?? 600000);
assert.ok(Number.isSafeInteger(duration) && duration >= 0 && duration <= 600000);
const output = process.env.CRAFTMAX_RECONNECT_EVIDENCE;
assert.ok(output, 'CRAFTMAX_RECONNECT_EVIDENCE must name a fresh evidence directory');
mkdirSync(output, { recursive: false });
const record = (file, value) => appendFileSync(join(output, file), JSON.stringify({ at: Date.now(), ...value }) + '\n');

test('configured oversized composites refuse without disconnect; 10 minute active job custody', { timeout: duration + 90000 }, async t => {
  const f = await fixture(t);
  f.c.close(); await f.c.whenClosed(); // setup driver never competes with the actual Connector
  const auditPath = join(process.env.CRAFTMAX_STATE, 'paper/plugins/CraftmaxAdapter/actions.jsonl');
  const auditBefore = readFileSync(auditPath, 'utf8').split('\n').filter(Boolean).length;
  const status = [], closes = [], activeTasks = new Set();
  let phase = 'measured';
  t.after(() => { phase = 'teardown'; });
  const c = new Connector({ servers: [{ id: 'paper', ...endpointConfig() }], log: e => record('wire.jsonl', e) });
  t.after(() => c.stop());
  c.on('status', s => { status.push(s); record('status.jsonl', s); });
  c.on('notification', ({message}) => {
    if (message.method === 'mc.state' && message.params.data.task) activeTasks.add(message.params.data.task);
  });
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: () => 'aide.2' });
  await once(wss, 'listening');
  t.after(async () => { for (const ws of wss.clients) ws.terminate(); await new Promise(r => wss.close(r)); });
  const pending = new Map(); let backend;
  wss.on('connection', ws => {
    backend = ws;
    ws.once('message', () => {
      ws.send(JSON.stringify({ binding: { version: '2', max_message_bytes: 1048576 } }));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } }));
      ws.on('message', data => {
        const m = JSON.parse(data);
        if (m.method === 'hello') ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { chat: { thread: 'area-cap-fixture' } } }));
        if (!m.method && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); clearTimeout(p.timer); p.resolve(m); }
      });
    });
  });
  const bridge = new Aide2Bridge({ connector: c, platformURL: `http://127.0.0.1:${wss.address().port}`, workspaceId: 'fixture', token: 'fixture' });
  t.after(() => bridge.stop()); bridge.start();
  await until(() => bridge.ready && c.routes.has(f.body));
  const socket = c.servers.get('paper').ws;
  socket.on('close', (code, reason) => { if (phase === 'measured') closes.push(code); record('close.jsonl', { phase, code, reason: reason.toString() }); });
  const generation = c.health()[0].generation;
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { pending.delete(id); reject(Error('fixture RPC timeout')); }, 70000);
    pending.set(id, { resolve, timer });
    backend.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  });
  const act = async (op, args, deadline_s = 30) => {
    const m = await request('act', { actuator: op.replaceAll('.', '_'), args: { body: f.body, deadline_s, args } });
    assert.ok(!m.error, JSON.stringify(m));
    const r = m.result.result; record('outcomes.jsonl', { op, ...r }); return r;
  };
  const oversized = { x: -3, y: 79, z: -3, x2: 3, y2: 83, z2: 3 }; // original incident's 245-cell envelope
  t.after(() => {
    const audit = readFileSync(auditPath, 'utf8').split('\n').filter(Boolean).slice(auditBefore).map(JSON.parse);
    // Drop private adapter session/owner/helper identity, keep actual action IDs and receipts.
    writeFileSync(join(output, 'audit.json'), JSON.stringify(audit.map(({ at,id,op,args,result }) => ({ at,id,op,args,result })), null, 2));
  });
  const rejected = await act('mc.clear_area', oversized);
  assert.equal(rejected.source, 'adapter', 'old adapter emits an invalid >96-item receipt and Connector fails closed');
  assert.equal(rejected.result.status, 'rejected'); assert.equal(rejected.result.code, 'invalid_region');
  assert.match(await f.r.run('execute if block 0 77 0 minecraft:stone'), /Test passed/);
  await sleep(150);
  const started = performance.now(); let jobs = 0, checks = 1;
  while (performance.now() - started < duration) {
    const follow = await act('mc.follow', { player: f.data.owner.player, dist: 2, seconds: 10 }, 15);
    assert.equal(follow.source, 'adapter'); assert.equal(follow.result.status, 'done');
    assert.ok(activeTasks.has(follow.id), 'actual Paper task observed while the job ran'); jobs++;
    const r = await act('mc.clear_area', oversized);
    assert.equal(r.source, 'adapter'); assert.equal(r.result.code, 'invalid_region'); checks++;
    await sleep(150);
    const small = await act('mc.clear_area', { x: 2, y: 79, z: 0, x2: 2, y2: 79, z2: 1 });
    assert.equal(small.source, 'adapter'); assert.equal(small.result.status, 'done');
    assert.equal(c.health()[0].generation, generation); assert.equal(c.health()[0].ready, true);
    await sleep(150);
  }
  const summary = { durationMs: performance.now() - started, jobs, oversizedRefusals: checks, generation,
    finalGeneration: c.health()[0].generation, closes, backoffs: status.filter(s => s.state === 'backoff') };
  writeFileSync(join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log('AREA_CAP', summary);
  assert.ok(summary.durationMs >= duration); assert.deepEqual(closes, []); assert.deepEqual(summary.backoffs, []);
});
