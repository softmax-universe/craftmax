import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Connector } from '../../../connector/index.mjs';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { configFromEnv, createCommandDeck } from '../server.mjs';
import { CommandDeck } from '../sidecar.mjs';

const body = bodyId(1);
const stop = { op: 'mc.stop', body, args: {}, deadline_s: 1 };
async function setup(t, options = {}) {
  const e = await endpoint(t, options);
  const connector = new Connector({ servers: [e.config], minIntervalMs: 1, resultGraceMs: 20, random: () => 0 });
  const host = createCommandDeck({ connector, secrets: [e.config.token], bridge: options.bridge });
  t.after(() => host.close());
  const url = await host.listen(0);
  await until(() => host.deck.snapshot().bodies.length === 1);
  const post = (path, data, headers = {}) => fetch(url + path, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data),
  });
  return { e, connector, host, url, post };
}
const raw = (url, { method = 'GET', headers = {}, body = '' } = {}) => new Promise((resolve, reject) => {
  const req = request(url, { method, headers }, res => {
    let text = ''; res.on('data', b => { text += b; });
    res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
  });
  req.on('error', reject); req.end(body);
});

test('import-safe host serves assets, live discovery, exact adapter receipts and bounded Stop', async t => {
  const { e, url, post } = await setup(t);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await page.text(), /CraftMax Command Deck/);
  assert.match(await (await fetch(url + '/ui.js')).text(), /EventSource/);
  const state = await (await fetch(url + '/api/overview')).json();
  assert.equal(state.paper_version, '1.21.8');
  assert.equal(state.bodies[0].body, body);
  assert.equal(state.relay.configured, false);
  const response = await post('/api/action', stop);
  const receipt = await response.json();
  assert.equal(response.status, 200);
  assert.equal(receipt.source, 'adapter');
  assert.equal(receipt.result.code, 'stopped');
  assert.equal(e.applications.length, 1);
  assert.equal(receipt.id, e.applications[0].id);
  const overview = await (await fetch(url + '/api/overview')).json();
  assert.deepEqual(overview.events.find(e => e.type === 'action.receipt').data.receipt, receipt);
});

test('Stop has a bounded reserved slot while an earlier action is awaiting its receipt', async t => {
  const { e, post } = await setup(t, { hold: true });
  const first = post('/api/action', { ...stop, op: 'mc.query', args: { what: 'inventory' } });
  await until(() => e.applications.length === 1);
  const stopping = post('/api/action', stop);
  await until(() => e.applications.length === 2);
  assert.equal(e.applications[1].method, 'mc.stop');
  // A repeated Stop cannot consume another reserved slot while this one is pending.
  const duplicate = await (await post('/api/action', stop)).json();
  assert.equal(duplicate.source, 'local'); assert.equal(duplicate.result.code, 'paced');
  assert.equal(e.applications.length, 2);
  e.respond(e.latest, e.applications[1]);
  assert.equal((await (await stopping).json()).source, 'adapter');
  e.latest.terminate(); await first;
});

test('local schema/capability dispositions remain local, never synthesized success', async t => {
  const { e, post } = await setup(t);
  const r = await post('/api/action', { ...stop, op: 'mc.goto', args: { x: 'bad' } });
  const receipt = await r.json();
  assert.equal(receipt.source, 'local');
  assert.equal(receipt.result.code, 'bad_args');
  assert.equal(e.applications.length, 0);
});

test('HTTP boundaries reject foreign authority, malformed/oversized/deep JSON and unknown routes', async t => {
  const { e, url, post } = await setup(t);
  for (const headers of [{ host: 'attacker.example' }, { origin: 'https://attacker.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await raw(url + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(stop) })).status, 403);
  }
  assert.equal((await post('/api/action', stop, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('/api/action', { ...stop, token: 'not-an-input' })).status, 400);
  assert.equal((await post('/api/action', { ...stop, op: 'mc.reply', args: { text: 'raw bypass' } })).status, 400);
  assert.equal((await post('/api/action', { ...stop, body: bodyId(99) })).status, 409);
  assert.equal((await post('/api/chat', { body, text: 'hello' })).status, 409);
  assert.equal((await fetch(url + '/missing')).status, 404);
  assert.equal((await fetch(url + '/api/overview', { method: 'DELETE' })).status, 405);
  for (const data of ['null', '[1]', '{bad', '['.repeat(40) + '0' + ']'.repeat(40)]) {
    assert.equal((await raw(url + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: data })).status, 400);
  }
  const large = await raw(url + '/api/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(16_385) });
  assert.equal(large.status, 413);
  assert.equal(e.applications.length, 0);
});

test('SSE starts with a snapshot, streams receipts, prunes disconnected routes and never replays', async t => {
  const { e, host, url, post } = await setup(t);
  const abort = new AbortController();
  t.after(() => abort.abort());
  const res = await fetch(url + '/api/stream', { signal: abort.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const reader = res.body.getReader();
  let text = new TextDecoder().decode((await reader.read()).value);
  assert.match(text, /event: snapshot/); assert.match(text, new RegExp(body));
  await post('/api/action', stop);
  while (!text.includes('action.receipt')) text += new TextDecoder().decode((await reader.read()).value);
  const count = e.applications.length;
  abort.abort();
  const other = new AbortController();
  const stream = await fetch(url + '/api/stream', { signal: other.signal, headers: { 'last-event-id': '0' } });
  assert.match(new TextDecoder().decode((await stream.body.getReader().read()).value), /action.receipt/);
  other.abort();
  assert.equal(e.applications.length, count);
  e.latest.terminate();
  await until(() => host.deck.snapshot().bodies.length === 0);
  assert.equal((await post('/api/action', stop)).status, 409);
});

test('unknown delivery is preserved after lost receipt, no command replay on reconnect', async t => {
  const { e, connector, host, post } = await setup(t, { hold: true });
  const pending = post('/api/action', stop);
  await until(() => e.applications.length === 1);
  e.latest.terminate();
  const receipt = await (await pending).json();
  assert.equal(receipt.source, 'local');
  assert.notEqual(receipt.result.status, 'done');
  await until(() => e.connections === 2 && connector.routes.has(body));
  assert.equal(e.applications.length, 1);
  assert.deepEqual(host.deck.snapshot().events.find(e => e.type === 'action.receipt').data.receipt, receipt);
});

test('chat HTTP only calls the host-pinned bridge, never accepts browser owner/context', async t => {
  class Bridge extends EventEmitter {
    ready = true; chatBody = body; chatOwner = 'fixture-owner';
    owners = new Map([[body, 'fixture-owner']]);
    calls = [];
    start() { this.connector.start(); }
    stop() {}
    async sendChat(text) { this.calls.push(text); return { seq: 1 }; }
    async cancelChat() { return { cancelled: true }; }
  }
  const bridge = new Bridge();
  const e = await endpoint(t);
  const connector = bridge.connector = new Connector({ servers: [e.config] });
  const host = createCommandDeck({ connector, bridge }); t.after(() => host.close());
  const url = await host.listen(0);
  await until(() => connector.routes.has(body));
  const post = (path, data) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  assert.equal((await post('/api/chat', { body: bodyId(2), text: 'hello' })).status, 409);
  assert.equal((await post('/api/chat', { body, text: 'hello', owner: 'forged' })).status, 400);
  assert.equal((await post('/api/chat', { body, text: ' '.repeat(4) })).status, 400);
  assert.deepEqual(await (await post('/api/chat', { body, text: 'hello' })).json(), { accepted: true, acknowledgement: { seq: 1 } });
  assert.deepEqual(bridge.calls, ['hello']);
  assert.equal((await post('/api/cancel', { body })).status, 400);
  assert.deepEqual(await (await post('/api/cancel', {})).json(), { acknowledgement: { cancelled: true } });
  assert.equal(e.applications.length, 0);
});

test('sidecar redacts nested credentials, bounds retained events and removes replaced route state', () => {
  const connector = new EventEmitter();
  connector.routes = new Map([[body, { generation: 1 }]]); connector.health = () => [];
  const deck = new CommandDeck({ connector, secrets: ['credential-canary'], limit: 2 });
  const event = JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
  event.params.body = body;
  connector.emit('notification', { server: 'paper', message: event });
  for (let i = 0; i < 4; i++) deck.publish('test', { 'credential-canary': ['credential-canary', { value: 'prefix-credential-canary' }] });
  assert.equal(deck.snapshot().events.length, 2);
  assert.ok(!JSON.stringify(deck.snapshot()).includes('credential-canary'));
  connector.routes.set(body, { generation: 2 });
  assert.deepEqual(deck.snapshot().bodies, []);
  deck.close(); assert.equal(connector.listenerCount('notification'), 0);
});

test('slow SSE clients and client-count overflow fail closed; close clears streams', () => {
  const connector = new EventEmitter(); connector.routes = new Map(); connector.health = () => [];
  const deck = new CommandDeck({ connector });
  class Response extends EventEmitter {
    frames = []; status = 0; slow = false; destroyed = false;
    writeHead(code) { this.status = code; }
    write(frame) { this.frames.push(frame); return !this.slow; }
    destroy() { this.destroyed = true; this.emit('close'); }
    end() { this.emit('close'); }
  }
  const slow = new Response(); deck.stream(slow); slow.slow = true; deck.publish('test', {});
  assert.equal(slow.destroyed, true); assert.equal(deck.clients.size, 0);
  for (let i = 0; i < 20; i++) deck.stream(new Response());
  const overflow = new Response(); deck.stream(overflow); assert.equal(overflow.status, 503);
  deck.close(); assert.equal(deck.clients.size, 0);
});

test('configuration uses credential files, complete relay settings and paired host pins', t => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-config-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'token'); writeFileSync(file, 'test-credential\n', { mode: 0o600 });
  const env = { ADAPTER_TOKEN_FILE: file };
  assert.equal(configFromEnv(env).servers[0].token, 'test-credential');
  assert.equal(configFromEnv(env).port, 25800);
  assert.throws(() => configFromEnv({ ...env, COMMAND_DECK_PORT: '0' }));
  assert.throws(() => configFromEnv({ ...env, AIDE_PLATFORM_URL: 'https://relay.example' }));
  assert.throws(() => configFromEnv({ ...env, COMMAND_DECK_BODY: body }));
  assert.throws(() => configFromEnv({}));
  const relay = configFromEnv({ ...env, AIDE_PLATFORM_URL: 'https://relay.example', AIDE_WORKSPACE_ID: 'fixture', AIDE_APP_TOKEN_FILE: file, COMMAND_DECK_BODY: body, COMMAND_DECK_OWNER: 'owner' });
  assert.equal(relay.relay.chatBody, body);
});
