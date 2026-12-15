import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer, request } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { bodyId, endpoint, until } from '../../../connector/test/endpoint.mjs';
import stateEvent from '../../../spec/v0.1/examples/valid/event.mc.state.json' with { type: 'json' };
import appearance from '../../../spec/v0.1/examples/valid/event.body.appeared.json' with { type: 'json' };
import { helperSpawn } from '../helper-spawn.mjs';
import { configuredSpawn, launch } from '../test-support/legacy-launch.mjs';
import { createSidecarHandler, Sidecar } from '../sidecar.mjs';
import { fixture, harness, response, wait } from './ui-harness.mjs';

const owner = 'p_19c2b04d', pip = bodyId(1), dot = bodyId(2);
const session = '0bee5e00-b400-4262-9ec9-c286f20659e0';
const presence = 'a1ba70a9-8db5-424f-8fbb-19ccc7b13b02';
const nextPresence = 'ac7e107f-89de-460a-aa48-40b8987de896';
const custody = { selectedBody: () => pip, sessionFor: () => session, presenceFor: () => presence };
const password = 'fixture-operator-password';
const denied = { error: 'spawn_unavailable' };
const listen = async server => {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  return server.address().port;
};

function send(origin, { value = { kind: 'allay' }, raw, headers = {}, method = 'POST' } = {}) {
  return new Promise((resolve, reject) => {
    const payload = raw ?? JSON.stringify(value);
    const req = request(origin + '/api/helper/spawn', {
      method, headers: { Origin: origin, 'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload), ...headers },
    }, async res => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        assert.equal(res.headers['cache-control'], 'no-store');
        resolve([res.statusCode, JSON.parse(Buffer.concat(chunks))]);
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(payload);
  });
}

test('spawn route enforces exact headers, authority, bounded JSON and ASCII tokens', async t => {
  const sidecar = new Sidecar();
  let origin, enabled = false;
  const requests = [];
  const server = httpServer((req, res) => createSidecarHandler(sidecar, {
    origin, spawnHelper: enabled ? p => { requests.push(p); throw Error(password); } : undefined,
  })(req, res));
  origin = 'http://127.0.0.1:' + await listen(server);
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.deepEqual(await send(origin), [403, denied]);
  enabled = true;
  for (const headers of [
    { Origin: '' }, { Origin: 'null' }, { Origin: origin + '/' }, { Origin: 'https://evil.example' },
    { Origin: origin.replace('127.0.0.1','localhost') }, { Host: 'evil.example' },
    { Host: 'localhost:' + server.address().port }, { Origin: [origin, origin] },
    { 'Content-Type': 'text/plain' },
  ]) assert.deepEqual(await send(origin, { headers }), [403, denied]);
  assert.deepEqual(await send(origin, { method: 'GET' }), [403, denied]);
  const invalid = { error: 'invalid_spawn' };
  for (const name of ['', 'a'.repeat(17), ' Dot', 'Dot ', 'Döt', 'Dot\n', 'Dot\r', 'Dot\u0000', 'Dot;stop',
    '"Dot"', "'Dot'", '@a', '@e', 'Dot-Bolt', null, 3, []])
    assert.deepEqual(await send(origin, { value: { kind: 'allay', name } }), [400, invalid]);
  for (const value of [null, [], {}, { kind: 'ALLAY' }, { kind: ['allay'] }, { kind: 'dragon' },
    { kind: 'golem', owner }, { kind: 'allay', command: 'op' }])
    assert.deepEqual(await send(origin, { value }), [400, invalid]);
  for (const raw of ['{', '{"kind":"allay"}' + ' '.repeat(512), Buffer.from([0xff])])
    assert.deepEqual(await send(origin, { raw }), [400, invalid]);
  assert.deepEqual(requests, []);
  assert.deepEqual(await send(origin, { value: { kind: 'golem', name: 'Dot9' } }), [403, denied]);
  assert.deepEqual(requests, [{ kind: 'golem', name: 'Dot9' }]);
  assert.doesNotMatch(JSON.stringify(sidecar.snapshot()), /fixture-operator-password/);
});

test('RCON requires explicit local host authority and an exact wire owner', async () => {
  const env = { CRAFTMAX_DECK_SPAWN: '1', RCON_PORT: '25575', RCON_PASSWORD: password };
  assert.equal(typeof configuredSpawn(env, owner), 'function');
  for (const overrides of [{ CRAFTMAX_DECK_SPAWN: '0' }, { RCON_PASSWORD: '' },
    { RCON_PORT: '0' }, { RCON_PORT: '65536' }, { MC_HOST: 'outside.example' }, { ADAPTER_URL: 'ws://outside.example' }])
    assert.equal(configuredSpawn({ ...env, ...overrides }, owner), undefined);
  for (const id of ['David', 'p_a\n', 'p_a;stop', '@a', 'p_', 'p_a b'])
    assert.equal(configuredSpawn(env, id), undefined);
  assert.equal(await configuredSpawn(env, owner)({ kind: 'allay', name: 'Dot\n' }, () => {
    assert.fail('unsafe argument reached dispatch');
  }), undefined);
});

test('reservation requires fresh owned appearance and fences route or manual selection changes', async () => {
  const routes = new Map([[pip, { generation: 1 }]]);
  const anchor = { body: pip, capabilities: { max_helpers_per_owner: 2 } };
  const bodies = [anchor], locks = [];
  let selected = pip, reply, online = true;
  const spawn = helperSpawn({ ...custody, fleet: () => bodies, routeFor: id => routes.get(id),
    isOnline: () => online, selection: () => selected, select: async id => locks.push(id),
    timeoutMs: 20, send: (_request, admit) => new Promise(resolve => {
      assert.equal(admit(), true);
      reply = resolve;
    }),
  });
  const appear = (generation = 1) => {
    routes.set(dot, { generation });
    bodies.push({ body: dot, kind: 'golem', name: '[AI] Dot', capabilities: anchor.capabilities });
    spawn.observe(dot);
  };
  const remove = () => { bodies.pop(); routes.delete(dot); };
  const request = { kind: 'golem', name: 'Dot' };
  const unobserved = spawn.spawn(request);
  assert.equal(await spawn.spawn(request), undefined);
  reply(dot);
  assert.equal(await unobserved, undefined);
  const retired = spawn.spawn(request);
  appear(2);
  reply(dot);
  assert.equal(await retired, undefined);
  remove();
  const manual = spawn.spawn(request);
  appear();
  selected = 'h_manual';
  reply(dot);
  assert.deepEqual(await manual, { confirmed: true, selected: false });
  assert.deepEqual(locks, []);
  assert.equal(await spawn.spawn(request), undefined, 'full fleet sends nothing');
  remove();
  online = false;
  assert.equal(await spawn.spawn(request), undefined, 'offline owner sends nothing');
  online = true;
  delete anchor.capabilities.max_helpers_per_owner;
  assert.equal(await spawn.spawn(request), undefined, 'legacy capacity omission sends nothing');
});

test('owner loss during a pending spawn is latched and cannot be revived', async () => {
  const routes = new Map([[pip, { generation: 1 }]]);
  const anchor = { body: pip, capabilities: { max_helpers_per_owner: 2 } };
  const bodies = [anchor];
  let online = true, reply;
  const spawn = helperSpawn({ ...custody, fleet: () => bodies, routeFor: id => routes.get(id), isOnline: () => online,
    selection: () => pip, select: async () => assert.fail('lost attempt must not lock'), timeoutMs: 50,
    send: (_request, admit) => new Promise(resolve => { assert.equal(admit(), true); reply = resolve; }) });
  const result = spawn.spawn({ kind: 'golem' });
  online = false;
  spawn.reconcile(); // The loss is observed while the RCON reply is still pending.
  online = true;
  routes.set(dot, { generation: 1 });
  bodies.push({ body: dot, kind: 'golem', name: '[AI] Dot', capabilities: anchor.capabilities });
  spawn.observe(dot);
  reply(dot);
  assert.equal(await result, undefined);
});

test('dispatch admission rechecks online owner, route and capacity after transport setup', async () => {
  const route = { generation: 1 };
  const anchor = { body: pip, capabilities: { max_helpers_per_owner: 2 } };
  for (const revoke of [
    state => { state.online = false; },
    state => { state.presence = nextPresence; },
    state => { state.session = nextPresence; },
    state => { state.route = { generation: 2 }; },
    state => { state.fleet.push({ body: dot, capabilities: anchor.capabilities }); },
  ]) {
    const state = { online: true, route, presence, session, fleet: [anchor] };
    let dispatch;
    const spawn = helperSpawn({ ...custody, fleet: () => state.fleet, routeFor: () => state.route,
      isOnline: () => state.online, presenceFor: () => state.presence, sessionFor: () => state.session, selection: () => pip, send: (_request, admit) => new Promise(resolve => {
        dispatch = () => { assert.equal(admit(), false); resolve(); };
      }),
    });
    const result = spawn.spawn({ kind: 'allay' });
    revoke(state);
    dispatch();
    assert.equal(await result, undefined);
  }
});

test('online epoch change denies enrollment and selection', async () => {
  const route = { generation: 1 };
  const anchor = { body: pip, capabilities: { max_helpers_per_owner: 2 } };
  const candidate = { ...anchor, body: dot, kind: 'golem' };
  for (const changeDuringSelection of [false, true]) {
    let epoch = presence, reply, finishSelection, selected = false;
    const bodies = [anchor];
    const spawn = helperSpawn({ ...custody, fleet: () => bodies, routeFor: () => route,
      isOnline: () => true, presenceFor: () => epoch, selection: () => pip, timeoutMs: 50,
      send: (_request, admit, pin) => new Promise(resolve => {
        assert.equal(pin.presence, presence);
        assert.equal(admit(), true);
        reply = resolve;
      }),
      select: async (_target, admit) => {
        assert.equal(changeDuringSelection, true, 'revoked appearance must never reach selection');
        await new Promise(resolve => { finishSelection = resolve; });
        if (!admit()) throw Error('selection custody changed');
        selected = true;
      },
    });
    const pending = spawn.spawn({ kind: 'golem' });
    if (!changeDuringSelection) {
      epoch = nextPresence;
      spawn.reconcile();
    }
    bodies.push(candidate);
    spawn.observe(dot);
    reply(dot);
    if (changeDuringSelection) {
      await until(() => finishSelection);
      epoch = nextPresence;
      spawn.reconcile();
      finishSelection();
    }
    assert.deepEqual(await pending, changeDuringSelection ? { confirmed: true, selected: false } : undefined);
    assert.equal(selected, false);
  }
});

async function rconFixture(t, respond, closed) {
  const server = tcpServer(socket => {
    socket.once('close', closed);
    let data = Buffer.alloc(0);
    socket.on('data', chunk => {
      data = Buffer.concat([data, chunk]);
      while (data.length >= 4 && data.length >= data.readInt32LE() + 4) {
        const length = data.readInt32LE(), id = data.readInt32LE(4), type = data.readInt32LE(8);
        const text = data.toString('utf8', 12, length + 2);
        data = data.subarray(length + 4);
        if (type === 3) assert.equal(text, password);
        const bytes = Buffer.from(type === 2 ? respond(text) : '');
        const reply = Buffer.alloc(14 + bytes.length);
        reply.writeInt32LE(10 + bytes.length);
        reply.writeInt32LE(id, 4);
        bytes.copy(reply, 12);
        // Native spawn can outlast the HUD command budget.
        if (type === 2) setTimeout(() => socket.write(reply), 1100);
        else socket.write(reply);
      }
    });
  });
  const port = await listen(server);
  t.after(() => new Promise(resolve => server.close(resolve)));
  return port;
}

test('HTTP → pinned RCON → authenticated fleet stream → target lock', { timeout: 5000 }, async t => {
  const adapter = await endpoint(t, { bodies: [pip], session });
  const home = mkdtempSync(join(tmpdir(), 'deck-spawn-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const token = join(home, 'token'), commands = [], booted = [];
  writeFileSync(token, adapter.config.token);
  function announce(ws, id, { player = owner, name = '[AI] Pip', kind = 'allay', online = true, cap = 2 } = {}) {
    const event = structuredClone(appearance.message);
    Object.assign(event.params, { body: id, seq: ++ws.seq, at: Date.now() });
    Object.assign(event.params.data, { name, kind });
    Object.assign(event.params.data.owner, { player, online });
    event.params.data.capabilities.max_helpers_per_owner = cap;
    ws.send(JSON.stringify(event));
  }
  function observeOwner(ws, epoch) {
    const event = structuredClone(stateEvent.message);
    Object.assign(event.params, { body: pip, seq: ++ws.seq, at: Date.now() });
    Object.assign(event.params.data.owner, { player: owner, presence_epoch: epoch });
    ws.send(JSON.stringify(event));
  }
  adapter.announce = (ws, id) => {
    announce(ws, id);
    observeOwner(ws, presence);
  };
  let rconClosed = 0;
  const rconPort = await rconFixture(t, command => {
    commands.push(command);
    return 'helper: spawned ' + dot;
  }, () => { rconClosed++; });
  const runtime = await launch({ CRAFTMAX_OWNER: owner, CRAFTMAX_BODY: pip, CRAFTMAX_DECK_SPAWN: '1',
    RCON_PORT: String(rconPort), RCON_PASSWORD: password, ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url,
    COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: home, LLM_MODEL: 'fixture-model' }, {
    createHud: () => null,
    createHost: ({ stateRoot }) => ({ async boot() { booted.push(stateRoot); }, async event() {}, close() {}, trace: () => [] }),
    modelPort: { dispatch() { assert.fail('spawn does not dispatch a model'); } },
  });
  t.after(() => runtime.close());
  const overview = async () => (await fetch(runtime.origin + '/api/overview', { signal: t.signal })).json();
  await until(() => runtime.sidecar.view.status.spawn_available);
  const initial = await overview();
  assert.equal(initial.status.max_helpers_per_owner, 2);
  assert.deepEqual(initial.bodies.map(b => b.body), [pip]);
  assert.deepEqual(await send(runtime.origin, { value: { kind: 'villager' } }), [403, denied]);
  const revoked = send(runtime.origin, { value: { kind: 'golem', name: 'Dot' } });
  await until(() => commands.length === 1);
  observeOwner(adapter.latest, nextPresence);
  assert.deepEqual(await revoked, [403, denied]);
  assert.equal((await overview()).status.body, pip);
  const pending = send(runtime.origin, { value: { kind: 'golem', name: 'Dot' } });
  await until(() => rconClosed === 2);
  assert.deepEqual(commands, [presence, nextPresence].map(epoch =>
    ['helper', 'spawn-for', owner, pip, session, epoch, 'golem', 'Dot'].join(' ')));
  assert.deepEqual(await send(runtime.origin), [403, denied]);
  assert.deepEqual((await overview()).bodies.map(b => b.body), [pip]);
  assert.equal((await overview()).status.body, pip);
  assert.equal(booted.some(path => path.endsWith(dot)), false);
  announce(adapter.latest, dot, { player: 'p_other', name: '[AI] Dot', kind: 'golem' });
  await until(() => runtime.connector.routes.has(dot));
  assert.deepEqual((await overview()).bodies.map(b => b.body), [pip]);
  announce(adapter.latest, dot, { name: '[AI] Dot', kind: 'golem' });
  assert.deepEqual(await pending, [200, { confirmed: true, selected: true }]);
  const confirmed = await overview();
  assert.deepEqual(confirmed.bodies.map(b => b.body), [pip, dot]);
  assert.equal(confirmed.status.body, dot);
  assert.deepEqual(await send(runtime.origin), [403, denied]);
  assert.equal(commands.length, 2);
  for (const path of ['/api/overview', '/api/trace'])
    assert.doesNotMatch(await (await fetch(runtime.origin + path, { signal: t.signal })).text(),
      /fixture-operator-password|helper spawn-for/);
});

test('picker visibility, strict input and pending state follow streamed roster and lock', async () => {
  const boot = fixture();
  boot.status.max_helpers_per_owner = 3;
  const disabled = harness({ boot });
  assert.equal(disabled.$('helper-add').hidden, true);
  boot.status.spawn_available = true;
  const full = harness({ boot: { ...boot, status: { ...boot.status, max_helpers_per_owner: 2 } } });
  assert.equal(full.$('helper-add').hidden, true);
  let finish;
  const ui = harness({ boot, fetcher: req => req.path === '/api/helper/spawn'
    ? new Promise(resolve => { finish = resolve; }) : undefined });
  assert.equal(ui.$('helper-add').hidden, false);
  await ui.$('helper-add').fire('click');
  assert.equal(ui.$('helper-picker').hidden, false);
  assert.equal(ui.document.activeElement, ui.$('helper-name'));
  assert.equal(ui.$('helper-villager').getAttribute('title').includes('Unavailable'), true);
  await ui.key({ key: 'Escape' });
  assert.equal(ui.$('helper-picker').hidden, true);
  await ui.$('helper-add').fire('click');
  ui.$('helper-name').value = 'Dot;kill';
  await ui.$('helper-golem').fire('click');
  assert.equal(ui.$('helper-name-error').hidden, false);
  assert.equal(ui.calls.some(call => call.path === '/api/helper/spawn'), false);
  ui.$('helper-name').value = 'Dot';
  const posted = ui.$('helper-golem').fire('click');
  await wait();
  assert.deepEqual(ui.calls.find(call => call.path === '/api/helper/spawn').body, { kind: 'golem', name: 'Dot' });
  assert.equal(ui.$('helper-add').disabled, true);
  assert.match(ui.$('helper-spawn-status').textContent, /Waiting for helper confirmation/);
  assert.equal(ui.$('roster').children.length, 2);
  assert.equal(ui.$('roster').children[0].getAttribute('aria-pressed'), 'true');
  finish(response({ confirmed: true, selected: true }));
  await posted;
  assert.equal(ui.$('roster').children.length, 2, 'HTTP cannot create a roster entry');
  assert.equal(ui.$('roster').children[0].getAttribute('aria-pressed'), 'true');
  ui.event('state.update', { status: { body: 'h_c' }, bodies: [...boot.bodies, { body: 'h_c', name: 'Dot' }] });
  assert.equal(ui.$('roster').children[2].getAttribute('aria-pressed'), 'true');
  assert.equal(ui.$('helper-add').hidden, true);
  assert.equal(ui.calls.some(call => call.path === '/api/helper'), false);
});

test('picker omits a blank name and displays a fixed refusal message', async () => {
  const boot = fixture();
  Object.assign(boot.status, { spawn_available: true, max_helpers_per_owner: 3 });
  const ui = harness({ boot, fetcher: req => req.path === '/api/helper/spawn'
    ? response({ error: password }, false) : undefined });
  await ui.$('helper-add').fire('click');
  await ui.$('helper-allay').fire('click');
  assert.deepEqual(ui.calls.find(call => call.path === '/api/helper/spawn').body, { kind: 'allay' });
  assert.match(ui.$('helper-spawn-status').textContent, /unavailable or unconfirmed/);
  assert.doesNotMatch(ui.$('helper-spawn-status').textContent, /fixture-operator-password/);
  assert.equal(ui.$('helper-add').disabled, false);
  assert.equal(ui.$('roster').children.length, 2);
});