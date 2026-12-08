// Opt-in actual v4 Controller + AIDE interface + demo relay; no inference or Paper.
// All imported upstream sources remain unmodified at the pin below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connector } from '../index.mjs';
import { Aide2Bridge } from '../aide2.mjs';
import { endpoint, bodyId } from './endpoint.mjs';

async function until(predicate, timeout = 5000) {
  const end = performance.now() + timeout;
  while (!await predicate()) {
    if (performance.now() > end) throw Error('condition timed out');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

const harness = process.env.AIDE2_HARNESS_V4;
const pin = 'a95c88151e4b7ad1cbe33f611f37be59cb43a2a1';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
test('0.6.0 interop: unmodified v4 backend and demo relay round-trip CraftMax', { skip: !harness, timeout: 30000 }, async t => {
  const root = path.resolve(harness);
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  assert.equal(git('rev-parse', 'HEAD').stdout.trim(), pin);
  assert.equal(git('diff', '--exit-code', 'HEAD', '--').status, 0);
  const load = p => import(pathToFileURL(path.join(root, p)));
  const { DatabaseSync } = await import('node:sqlite');
  const { Controller } = await load('controller/controller.ts');
  const { workspace } = await load('controller/test/workspace.mjs');
  const { localRelay } = await load('demo/relay.mjs');
  const directory = workspace(['aide-interface', 'message-router'], { asker: {
    entrypoint: 'asker.mjs', mode: 'daemon',
    publishes: ['act', 'pull', 'subscribe', 'unsubscribe', 'message.post'],
    subscribes: ['test.ask', 'test.heard', 'frontend.answered', 'surface.event', 'message'],
  } });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const server = createServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.close());
  const workspaceId = randomUUID(), token = 'local-interop-fixture';
  const relay = localRelay(server, workspaceId, token); t.after(() => relay.close());
  const previous = process.env.AIDE_BOOTSTRAP;
  process.env.AIDE_BOOTSTRAP = path.join(directory, 'bootstrap.json');
  t.after(() => { if (previous === undefined) delete process.env.AIDE_BOOTSTRAP; else process.env.AIDE_BOOTSTRAP = previous; });
  const platformURL = `http://127.0.0.1:${server.address().port}`;
  writeFileSync(process.env.AIDE_BOOTSTRAP, JSON.stringify({ workspace_id: workspaceId, credential: token, aide_version: '2', platform_url: platformURL }));
  const controller = new Controller(directory); t.after(() => controller.stop());
  await until(() => relay.ready, 10000);
  const e = await endpoint(t);
  const ledger = mkdtempSync(path.join(tmpdir(), 'craftmax-v4-text-'));
  t.after(() => rmSync(ledger, { recursive: true, force: true }));
  const owner = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message.params.data.owner.player;
  const respond = e.respond;
  e.respond = (ws, m) => m.method === 'mc.reply' ? ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } } })) : respond(ws, m);
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, textSafety: {
    root: ledger, context: () => ({ owner, available: true,
      policy: { data_class: 'minor', owner_online: true, reply_allowed: true, reply_chars: { minor: 120, adult: 300 } } }),
  } });
  const b = new Aide2Bridge({ connector: c, platformURL, workspaceId, token, chatBody: bodyId(1), chatOwner: owner });
  t.after(() => b.stop()); b.start();
  const notices = [], outgoing = [];
  b.ws.on('message', data => {
    const m = JSON.parse(data);
    if (['aide.presence', 'chat.message', 'chat.state'].includes(m.method)) notices.push(m);
  });
  const send = b.ws.send.bind(b.ws);
  b.ws.send = (data, ...args) => { outgoing.push(JSON.parse(data)); return send(data, ...args); };
  await until(() => b.ready && b.bodies.size === 1 && !b.registering, 10000);
  const db = new DatabaseSync(path.join(directory, 'data/aide-interface/aide.sqlite'), { readOnly: true });
  t.after(() => db.close());
  const front = db.prepare('SELECT id FROM frontends WHERE live=1').get().id;
  const conversation_id = db.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(b.thread).conversation_id;
  const deliver = (type, params = {}) => controller.request({ id: randomUUID(), type, params });
  const ask = (type, params) => deliver('test.ask', { type, params: { frontend_id: front, params } });
  const heard = async type => (await deliver('test.heard')).result.heard.filter(e => e.type === type);
  async function request(method, params) {
    const before = (await heard('frontend.answered')).length;
    await ask(method, params);
    let answers;
    await until(async () => { answers = await heard('frontend.answered'); return answers.length > before; });
    const answer = answers.at(-1).params;
    assert.equal(answer.method, method); return answer;
  }
  assert.equal((await request('pull', { sensor: 'mc_bodies' })).result.value.bodies[0].body, bodyId(1));
  assert.equal((await request('act', { actuator: 'mc_stop', args: { body: bodyId(1) } })).result.result.result.code, 'stopped');
  assert.equal(e.applications.length, 1);
  const failure = await request('act', { actuator: 'mc_stop', args: {} });
  assert.equal(failure.error.code, -32000); assert.equal(failure.error.data.code, 'invalid');
  assert.equal((await request('subscribe', { sensor: 'mc_state', interval_ms: 50 })).result.interval_ms, 50);
  let readings;
  await until(async () => { readings = (await heard('surface.event')).filter(e => e.params.kind === 'sense'); return readings.length > 0; });
  assert.deepEqual(readings[0].params.value, { bodies: [] });
  assert.equal((await request('unsubscribe', { sensor: 'mc_state' })).result.constructor, Object);
  // Real backend chat.send idempotency: same UUID twice stores one user message.
  const id = randomUUID(), chat = { jsonrpc: '2.0', id, method: 'chat.send', params: { text: 'Pip, hello' } };
  b.ws.send(JSON.stringify(chat)); b.ws.send(JSON.stringify(chat));
  await until(() => notices.some(n => n.method === 'chat.message' && n.params.message.role === 'user'));
  await deliver('test.ask', { type: 'message.post', params: { conversation_id, messages: [{ role: 'assistant', content: 'Hello.' }] } });
  await until(() => notices.some(n => n.method === 'chat.message' && n.params.message.role === 'cogent'));
  await until(() => notices.some(n => n.method === 'chat.state'));
  await until(() => e.applications.some(m => m.method === 'mc.reply'));
  assert.equal(e.applications.at(-1).params.args.text, 'I can help with Minecraft jobs inside your claim.');
  await request('pull', { sensor: 'mc_bodies' }); // Processing barrier after notifications.
  assert.equal(e.applications.length, 2);
  for (const n of notices) assert.match(n.id, uuid);
  for (const m of outgoing.filter(m => m.method)) assert.match(m.id, uuid);
  assert.ok(outgoing.some(m => m.method === 'sense'));
  assert.equal(outgoing.some(m => notices.some(n => n.id === m.id)), false, 'no notification replies');
  assert.equal(outgoing.some(m => m.method === 'chat.history'), false);
  const user = db.prepare('SELECT count(*) AS n FROM requests WHERE session_id=?').get(b.thread);
  assert.equal(user.n, 1);
  // Bridge stop reaches the real relay and backend as UUID frontend.closed.
  b.stop();
  await until(() => db.prepare('SELECT live FROM frontends WHERE id=?').get(front).live === 0);
  console.log(JSON.stringify({ harness: pin, relay: 'unmodified demo', backend: 'actual Controller/AIDE interface', inference: false, paper: false }));
});
