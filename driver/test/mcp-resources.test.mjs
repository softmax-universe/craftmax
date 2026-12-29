import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ajv2020Module from 'ajv/dist/2020.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/mcp.mjs';
import { AgentSession } from '../src/agent-session.mjs';
import { actionSchema, opNames } from '../src/schema.mjs';

const Ajv = Ajv2020Module.default ?? Ajv2020Module;
const manualUri = 'craftmax://manual', stateUri = 'craftmax://state';
const appeared = (body = 'h_unit') => ({ method: 'body.appeared', params: {
  body, data: { capabilities: { ops: opNames() } },
} });
const state = (body, data) => ({ method: 'mc.state', params: { body, data } });

function fixture() {
  const calls = {};
  const spy = name => () => { calls[name]++; throw Error(`unexpected ${name}`); };
  const connector = { ops: new Map(), close() {} };
  for (const name of ['act', 'query', 'pull', 'connect', 'reconnect', 'next', 'send', 'request']) {
    calls[`connector.${name}`] = 0;
    connector[name] = spy(`connector.${name}`);
  }
  const session = new AgentSession(connector);
  for (const name of ['act', 'query', 'pull', 'connect', 'reconnect', 'request', 'events']) {
    calls[`session.${name}`] = 0;
    session[name] = spy(`session.${name}`);
  }
  const quiet = () => assert.deepEqual(calls, Object.fromEntries(Object.keys(calls).map(k => [k, 0])));
  // Each individual request, including rejected requests, must be local and must
  // not mutate helper projection, event cursor/ring, listeners or connector ops.
  const local = async run => {
    const before = structuredClone({ helpers: session.helpers, history: session.history,
      cursor: session.cursor, ops: connector.ops });
    const listeners = [...session.listeners];
    try { return await run(); }
    finally {
      quiet();
      assert.deepEqual({ helpers: session.helpers, history: session.history,
        cursor: session.cursor, ops: connector.ops }, before);
      assert.deepEqual([...session.listeners], listeners);
    }
  };
  return { session, connector, quiet, local };
}
async function clientFor(t, f) {
  const server = createMcpServer(f.session);
  const client = new Client({ name: 'resource-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  t.after(async () => { f.session.close(); await client.close(); await server.close(); });
  return client;
}
async function read(f, client, uri) {
  const response = await f.local(() => client.readResource({ uri }));
  assert.deepEqual(Object.keys(response), ['contents']);
  assert.equal(response.contents.length, 1);
  const content = response.contents[0];
  assert.equal(content.uri, uri);
  assert.equal(content.mimeType, 'application/json');
  assert.deepEqual(Object.keys(content).sort(), ['mimeType', 'text', 'uri']);
  return JSON.parse(content.text);
}
async function parity(f, client, expected) {
  const resource = await read(f, client, stateUri);
  const tool = await f.local(() => client.callTool({ name: 'helpers', arguments: {} }));
  assert.ok(!tool.isError);
  assert.deepEqual(resource, tool.structuredContent);
  assert.deepEqual(resource, JSON.parse(tool.content[0].text));
  assert.deepEqual(resource, expected);
}

test('SDK discovers exactly two JSON resources; manual exactly matches current tools/list', async t => {
  const f = fixture(), client = await clientFor(t, f);
  assert.deepEqual(client.getServerCapabilities().resources, {});
  const discovery = await f.local(() => client.listResources());
  assert.deepEqual(discovery.resources.map(r => r.uri), [manualUri, stateUri]);
  for (const resource of discovery.resources) {
    assert.equal(resource.mimeType, 'application/json');
    assert.ok(resource.name); assert.ok(resource.description);
  }
  const wireBefore = JSON.stringify(actionSchema('mc.preview'));
  const manual = await read(f, client, manualUri);
  const listed = await f.local(() => client.listTools());
  assert.deepEqual(manual, listed);
  assert.deepEqual(manual.tools.map(t => t.name), [...opNames().map(n => n.replaceAll('.', '_')), 'helpers', 'events']);
  assert.ok(!JSON.stringify(manual).includes('$ref'));
  const preview = manual.tools.find(t => t.name === 'mc_preview').inputSchema;
  assert.deepEqual(preview.properties.op.enum, ['show', 'begin', 'append', 'commit', 'status']);
  assert.deepEqual(preview.oneOf.map(b => b.properties.op.const), preview.properties.op.enum);
  for (const key of ['approval', 'digest', 'lease']) {
    assert.equal(preview.properties[key], undefined);
    assert.ok(preview.oneOf.every(b => !Object.hasOwn(b.properties, key)));
  }
  const ajv = new Ajv({ strict: false });
  const validatePreview = ajv.compile(preview);
  assert.equal(validatePreview({ op: 'status' }), true);
  for (const input of [{ op: 'consume' }, { op: 'check' }, { op: 'cancel' },
    { op: 'status', lease: 'private' }, { op: 'status', approval: 'private' },
    { op: 'status', extra: 1 }, { op: 'status', cursor: 4097 }]) assert.equal(validatePreview(input), false);
  const goto = ajv.compile(manual.tools.find(t => t.name === 'mc_goto').inputSchema);
  assert.equal(goto({ x: 1, y: 2, z: 3, body: 'h_unit', deadline_s: 60 }), true);
  for (const input of [{ x: 1, y: 2 }, { x: 1.5, y: 2, z: 3 },
    { player: 'p_owner', extra: 1 }, { player: 'p_owner', deadline_s: 61 }]) assert.equal(goto(input), false);
  assert.equal(JSON.stringify(actionSchema('mc.preview')), wireBefore);
  await parity(f, client, { helpers: [] });
  for (const uri of ['craftmax://unknown', 'craftmax://state/h_unit', `${stateUri}?refresh=true`, 'file:///private']) {
    await assert.rejects(f.local(() => client.readResource({ uri })), error => error.code === -32002);
  }
});

test('state stays live and equals helpers through empty/unknown/fresh/multiple/gone/reappeared states', async t => {
  const f = fixture(), client = await clientFor(t, f), { session } = f;
  await parity(f, client, { helpers: [] });
  session.observe(state('h_unknown', { task: 'must not invent a helper' }));
  await parity(f, client, { helpers: [] });
  session.observe(appeared());
  const helper = { body: 'h_unit', capabilities: { ops: opNames() }, state: null };
  await parity(f, client, { helpers: [helper] });
  const fresh = { task: null, position: { x: 1, y: 78, z: 2 }, owner: null };
  session.observe(state('h_unit', fresh));
  await parity(f, client, { helpers: [{ ...helper, state: fresh }] });
  session.observe(appeared('h_second'));
  const second = { ...helper, body: 'h_second' };
  await parity(f, client, { helpers: [{ ...helper, state: fresh }, second] });
  session.observe({ method: 'body.gone', params: { body: 'h_unit' } });
  await parity(f, client, { helpers: [second] });
  session.observe(state('h_unit', { task: 'late stale state' }));
  await parity(f, client, { helpers: [second] });
  session.observe(appeared());
  await parity(f, client, { helpers: [second, helper] });
  session.observe(state('h_unit', { task: null }));
  await parity(f, client, { helpers: [second, { ...helper, state: { task: null } }] });
  session.observe({ method: 'body.departed', params: { body: 'h_unit', data: { server: 'peer' } } });
  await parity(f, client, { helpers: [second] });
});

for (const mode of ['closed', 'disconnected']) test(`state fails closed after ${mode}; discovery/manual remain local`, async t => {
  const f = fixture(), { session, connector } = f;
  session.observe(appeared()); session.observe(state('h_unit', { task: null }));
  const client = await clientFor(t, f);
  await parity(f, client, { helpers: [...session.helpers.values()] });
  if (mode === 'disconnected') {
    // Exercise the real event-pump failure path, not just setting a fake fault.
    let disconnect;
    const { connect, next } = connector;
    connector.connect = async () => {};
    connector.next = () => new Promise((resolve, reject) => { disconnect = reject; });
    await AgentSession.prototype.connect.call(session);
    disconnect(Error('adapter disconnected'));
    await session.pump;
    assert.equal(session.fault.message, 'adapter disconnected');
    // Arm all transport spies again before making resource requests.
    connector.connect = connect;
    connector.next = next;
  } else session.close();
  assert.equal(session.closed, true);
  const message = mode === 'closed' ? /adapter session closed/ : /adapter disconnected/;
  await assert.rejects(f.local(() => client.readResource({ uri: stateUri })), /State unavailable/);
  const tool = await f.local(() => client.callTool({ name: 'helpers', arguments: {} }));
  assert.equal(tool.isError, true); assert.match(tool.content[0].text, message);
  assert.deepEqual(await read(f, client, manualUri), await client.listTools());
  assert.equal((await f.local(() => client.listResources())).resources.length, 2);
  await assert.rejects(f.local(() => client.readResource({ uri: 'craftmax://unknown' })), e => e.code === -32002);
});

test('resources do not add connector config, environment, private authority, raw events or chat', async t => {
  const f = fixture(), { session, connector } = f;
  const secrets = ['CONFIG_SENTINEL_91', 'ENV_SENTINEL_92', 'AUTHORITY_SENTINEL_93', 'CHAT_SENTINEL_94', 'EVENT_SENTINEL_95'];
  connector.config = { endpoint: secrets[0], token: secrets[0], credentialFile: secrets[0] };
  session.privateAuthority = { approval: secrets[2], lease: secrets[2] };
  const old = process.env.CRAFTMAX_RESOURCE_TEST_SECRET;
  process.env.CRAFTMAX_RESOURCE_TEST_SECRET = secrets[1];
  t.after(() => { if (old === undefined) delete process.env.CRAFTMAX_RESOURCE_TEST_SECRET; else process.env.CRAFTMAX_RESOURCE_TEST_SECRET = old; });
  session.observe(appeared());
  session.observe(state('h_unit', { task: null }));
  session.observe({ method: 'mc.heard', params: { body: 'h_unit', data: { text: secrets[3] } } });
  session.observe({ method: 'private.event', params: { data: secrets[4] } });
  const client = await clientFor(t, f);
  const outputs = [await f.local(() => client.listResources()), await read(f, client, manualUri), await read(f, client, stateUri)];
  try { await f.local(() => client.readResource({ uri: 'craftmax://unknown' })); }
  catch (error) { outputs.push(error.message); }
  for (const secret of secrets) assert.ok(!JSON.stringify(outputs).includes(secret));
  await parity(f, client, { helpers: [{ body: 'h_unit', capabilities: { ops: opNames() }, state: { task: null } }] });
});

test('state failure hides raw pump faults without returning a stale snapshot', async t => {
  const f = fixture(), { session, connector } = f;
  session.observe(appeared()); session.observe(state('h_unit', { task: null }));
  const client = await clientFor(t, f);
  const secret = 'REJECTED_WIRE_FRAME_PRIVATE_SENTINEL_96';
  const { connect, next } = connector;
  connector.connect = async () => {};
  connector.next = async () => { throw Error(`invalid adapter frame: ${secret}`); };
  await AgentSession.prototype.connect.call(session);
  await session.pump;
  connector.connect = connect; connector.next = next;
  assert.equal(session.closed, true);
  assert.ok(session.fault.message.includes(secret));
  await assert.rejects(f.local(() => client.readResource({ uri: stateUri })), error => {
    assert.equal(error.code, -32002);
    assert.match(error.message, /State unavailable/);
    assert.ok(!JSON.stringify(error).includes(secret));
    assert.ok(!error.message.includes(secret));
    return true;
  });
});
