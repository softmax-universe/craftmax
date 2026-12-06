import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import http2 from 'node:http2';
import dns from 'node:dns';
import dgram from 'node:dgram';
import Ajv2020 from 'ajv/dist/2020.js';
import { createModelPort, scriptedBackend, recordedBackend, modelPortFromConfig, recordingKey, canonicalJSON, MissingRecordingError } from '../model-port/index.js';

const schema = { type: 'object', required: ['kind'], additionalProperties: false, properties: { kind: { const: 'stop' } } };
const request = { purpose: 'test-plan', prompt: 'Stop and wait for the owner.', schema };
const action = (correlation_id = 'plan-1') => ({ kind: 'llm.complete', correlation_id, payload: structuredClone(request) });
const reply = { kind: 'stop' }; // coworld-minecraft act name, not a new gameplay verb.
async function temporary(t) {
  const directory = await mkdtemp(join(tmpdir(), 'craftmax-model-port-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// Pure step: only supplied event/memory determine the emitted action and next memory.
function step(event, memory) {
  if (event.kind === 'start') return { memory: { waiting: 'plan-1' }, actions: [action()] };
  if (event.kind === 'llm.reply' && event.correlation_id === memory.waiting) {
    return { memory: { done: !event.payload.error, result: event.payload }, actions: [] };
  }
  return { memory, actions: [] };
}
async function exchange(port) {
  let memory = {};
  let seq = 0;
  const log = [];
  const append = (source, frame) => log.push(canonicalJSON({ source, seq: ++seq, logical_time: seq, ...frame }) + '\n');
  const events = [{ kind: 'start', correlation_id: 'start', payload: {} }];
  while (events.length) {
    const event = events.shift();
    append('event', event);
    const result = step(event, memory);
    assert.equal(result instanceof Promise, false);
    memory = result.memory;
    for (const emitted of result.actions) {
      append('action', emitted);
      events.push(await port.dispatch(emitted)); // Only the host waits, then delivers a later event.
    }
  }
  assert.equal(memory.done, true);
  return Buffer.from(log.join(''));
}

test('T-MIND-modelport: recorded hit and two full pure-step runs have byte-identical JSONL', async () => {
  const first = await exchange(createModelPort());
  const second = await exchange(createModelPort());
  assert.deepEqual(first, second);
  const frames = first.toString().trim().split('\n').map(JSON.parse);
  assert.deepEqual(frames.map(f => f.kind), ['start', 'llm.complete', 'llm.reply']);
  assert.equal(frames[1].correlation_id, frames[2].correlation_id);
  assert.deepEqual(frames[2].payload, { reply });
});

test('scripted backend runs the same exchange without clock, network or model', async () => {
  const make = () => createModelPort({ backend: scriptedBackend(async supplied => {
    assert.deepEqual(supplied, request);
    return reply;
  }) });
  assert.deepEqual(await exchange(make()), await exchange(make()));
});

test('reply is asynchronous and input mutation cannot alter the request', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const port = createModelPort({ backend: scriptedBackend(() => pending) });
  const input = action();
  let delivered = false;
  const result = port.dispatch(input).then(value => { delivered = true; return value; });
  input.payload.schema = false;
  input.correlation_id = 'mutated';
  await Promise.resolve();
  assert.equal(delivered, false);
  finish(reply);
  const event = await result;
  assert.deepEqual(event.payload, { reply });
  assert.equal(event.correlation_id, 'plan-1');
});

test('recording hash includes schema, ignores object key order and correlation id', () => {
  assert.equal(recordingKey(request), recordingKey({ schema, prompt: request.prompt, purpose: request.purpose }));
  assert.notEqual(recordingKey(request), recordingKey({ ...request, schema: false }));
  assert.notEqual(recordingKey(request), recordingKey({ ...request, purpose: 'other' }));
  assert.notEqual(recordingKey(request), recordingKey({ ...request, prompt: 'other' }));
});

test('missing recording rejects fatally and uncaught test prints the exact prompt', async t => {
  const directory = await temporary(t);
  await assert.rejects(createModelPort({ backend: recordedBackend({ directory }) }).dispatch(action()), error => {
    assert.ok(error instanceof MissingRecordingError);
    assert.ok(error.message.includes(request.prompt));
    return true;
  });
  const program = `import { createModelPort, recordedBackend } from './model-port/index.js'; await createModelPort({backend:recordedBackend({directory:${JSON.stringify(directory)}})}).dispatch(${JSON.stringify(action())});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '--import', './test-support/no-network.cjs', '-e', program], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(child.status, 1);
  assert.ok(child.stderr.includes(request.prompt), child.stderr);
});

test('schema-violating replies become error events with no unvalidated reply', async () => {
  for (const invalid of [{ kind: 'dig' }, {}, { kind: 'stop', extra: true }, 'raw prose', null]) {
    const event = await createModelPort({ backend: scriptedBackend(() => invalid) }).dispatch(action());
    assert.equal(event.kind, 'llm.reply');
    assert.equal(event.correlation_id, 'plan-1');
    assert.equal(event.payload.error.code, 'SCHEMA_VIOLATION');
    assert.ok(!Object.hasOwn(event.payload, 'reply'));
  }
});

test('nested schema constraints and local references are actually enforced', async () => {
  const input = action();
  input.payload.schema = { $defs: { count: { type: 'integer', minimum: 1 } }, type: 'array', minItems: 1, items: { $ref: '#/$defs/count' } };
  const port = value => createModelPort({ backend: scriptedBackend(() => value) }).dispatch(input);
  assert.deepEqual((await port([1])).payload.reply, [1]);
  assert.equal((await port([0])).payload.error.code, 'SCHEMA_VIOLATION');
  assert.equal((await port([])).payload.error.code, 'SCHEMA_VIOLATION');
});

test('async schemas fail closed before backend use and never write recordings', async t => {
  const directory = await temporary(t);
  const input = action();
  input.payload.schema = { ...schema, $async: true };
  const port = await modelPortFromConfig({ env: {}, config: { backend: 'live', record: true, recordings: directory }, adapter: { complete: () => assert.fail('backend must not run') } });
  await assert.rejects(port.dispatch(input), /Async JSON Schemas are not supported/);
  assert.deepEqual(await readdir(directory), []);
});

test('one port can reuse a schema with an id across multiple requests', async () => {
  const port = createModelPort({ backend: scriptedBackend(() => reply) });
  const input = action();
  input.payload.schema = { ...schema, $id: 'urn:test:model-schema' };
  assert.deepEqual((await port.dispatch(input)).payload, { reply });
  input.correlation_id = 'plan-2';
  assert.deepEqual(await port.dispatch(input), { kind: 'llm.reply', correlation_id: 'plan-2', payload: { reply } });
});

test('same-schema invalid replies reuse one validator and keep the Ajv cache constant', async t => {
  const compile = Ajv2020.prototype.compile;
  const compilations = [];
  t.mock.method(Ajv2020.prototype, 'compile', function (value) {
    const validate = compile.call(this, value);
    compilations.push({ ajv: this, validate });
    return validate;
  });
  const port = createModelPort({ backend: scriptedBackend(() => ({ kind: 'dig' })) });
  const input = action();
  const first = await port.dispatch(input);
  const { ajv } = compilations.at(-1);
  const initialSize = ajv._cache.size;
  const initialCompilations = compilations.length;
  for (let i = 0; i < 30; i++) {
    // Alternate caller identity, clones, key order, and unrelated prompt fields.
    const next = i % 2 === 0 ? input : action(`clone-${i}`);
    next.payload.schema = i % 2 === 0 ? input.payload.schema : Object.fromEntries(Object.entries(schema).reverse());
    next.payload.prompt = `Prompt ${i}`;
    next.payload.purpose = `purpose-${i}`;
    const event = await port.dispatch(next);
    assert.equal(event.payload.error.code, 'SCHEMA_VIOLATION');
    assert.deepEqual(event.payload.error.details, first.payload.error.details);
    assert.equal(ajv._cache.size, initialSize, `cache grew on reply ${i}`);
    assert.equal(compilations.length, initialCompilations, `recompiled on reply ${i}`);
  }
  // Caches belong to the port, not a module-global validator/engine.
  const other = createModelPort({ backend: scriptedBackend(() => reply) });
  assert.deepEqual((await other.dispatch(action())).payload, { reply });
  assert.notEqual(compilations.at(-1).ajv, ajv);
  assert.notEqual(compilations.at(-1).validate, compilations[initialCompilations - 1].validate);
});

test('schema cache distinguishes mutations and content even when $id is shared', async () => {
  let value = reply;
  const port = createModelPort({ backend: scriptedBackend(() => value) });
  const input = action();
  input.payload.schema.$id = 'urn:test:mutable-schema';
  assert.deepEqual((await port.dispatch(input)).payload, { reply });
  input.payload.schema.properties.kind.const = 'dig';
  assert.equal((await port.dispatch(input)).payload.error.code, 'SCHEMA_VIOLATION');
  value = { kind: 'dig' };
  assert.deepEqual((await port.dispatch(input)).payload, { reply: value });
  const original = action();
  original.payload.schema.$id = input.payload.schema.$id;
  assert.equal((await port.dispatch(original)).payload.error.code, 'SCHEMA_VIOLATION');
  input.payload.schema.madeUpKeyword = true;
  await assert.rejects(port.dispatch(input), /unknown keyword/);
  await assert.rejects(port.dispatch(input), /unknown keyword/);
});

test('cached validators retain their snapshot during overlapping requests', async () => {
  const finishes = [];
  const port = createModelPort({ backend: scriptedBackend(() => new Promise(resolve => finishes.push(resolve))) });
  const input = action();
  const first = port.dispatch(input);
  input.payload.schema.properties.kind.const = 'dig';
  const second = port.dispatch(input);
  finishes[1]({ kind: 'dig' });
  finishes[0](reply);
  assert.deepEqual((await first).payload, { reply });
  assert.deepEqual((await second).payload, { reply: { kind: 'dig' } });
});

test('boolean schemas are cached without changing validation', async () => {
  const port = createModelPort({ backend: scriptedBackend(() => reply) });
  for (const allowed of [true, false, true, false]) {
    const input = action();
    input.payload.schema = allowed;
    const event = await port.dispatch(input);
    if (allowed) assert.deepEqual(event.payload, { reply });
    else assert.equal(event.payload.error.code, 'SCHEMA_VIOLATION');
  }
});

test('recorded replies are schema-validated too', async t => {
  const directory = await temporary(t);
  await writeFile(join(directory, `${recordingKey(request)}.json`), JSON.stringify({ version: 1, request, reply: { kind: 'dig' } }));
  const port = createModelPort({ backend: recordedBackend({ directory }) });
  assert.equal((await port.dispatch(action())).payload.error.code, 'SCHEMA_VIOLATION');
});

test('provider exceptions and non-JSON values fail without leaking provider text', async () => {
  for (const fn of [() => { throw new Error('secret provider details'); }, () => undefined, () => ({ n: Infinity })]) {
    const event = await createModelPort({ backend: scriptedBackend(fn) }).dispatch(action());
    assert.equal(event.payload.error.code, 'MODEL_FAILURE');
    assert.ok(!canonicalJSON(event).includes('secret provider details'));
  }
});

test('invalid actions, schemas and unsupported keywords fail closed before backend use', async () => {
  const port = createModelPort({ backend: scriptedBackend(() => assert.fail('backend must not run')) });
  for (const input of [{}, { ...action(), correlation_id: '' }, { ...action(), payload: {} }, { ...action(), payload: { ...request, schema: { madeUpKeyword: true } } }]) {
    await assert.rejects(port.dispatch(input));
  }
});

test('configuration selects recorded by default, scripted explicitly, and rejects unknown backend', async () => {
  assert.deepEqual((await (await modelPortFromConfig({ env: {} })).dispatch(action())).payload, { reply });
  const port = await modelPortFromConfig({ env: { CRAFTMAX_MODEL_BACKEND: 'scripted' }, scripted: () => reply });
  assert.deepEqual((await port.dispatch(action())).payload, { reply });
  await assert.rejects(modelPortFromConfig({ env: {}, config: { backend: 'typo' } }), /Unknown model backend/);
  await assert.rejects(modelPortFromConfig({ env: {}, config: { backend: 'live' } }), /adapter.complete/);
  await assert.rejects(modelPortFromConfig({ env: {}, config: { record: true } }), /record requires/);
  await assert.rejects(modelPortFromConfig({ env: {}, config: { record: 'yes' } }), /record must/);
});

test('external live adapter selected by configuration records and replays validated JSON only', async t => {
  const directory = await temporary(t);
  const adapter = join(directory, 'adapter.mjs');
  const recordings = join(directory, 'recordings');
  await writeFile(adapter, `export default { async complete(request) { return { kind: 'stop' }; } };`);
  const live = await modelPortFromConfig({ env: { CRAFTMAX_MODEL_BACKEND: 'live', CRAFTMAX_MODEL_ADAPTER: adapter, CRAFTMAX_MODEL_RECORD: '1', CRAFTMAX_MODEL_RECORDINGS: recordings } });
  const event = await live.dispatch(action());
  const path = join(recordings, `${recordingKey(request)}.json`);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { version: 1, request, reply });
  const recorded = await modelPortFromConfig({ env: {}, config: { recordings } });
  assert.deepEqual(await recorded.dispatch(action()), event);
  assert.deepEqual(await exchange(live), await exchange(recorded));
});

test('live without record does not write; schema failures are never recorded', async t => {
  const directory = await temporary(t);
  for (const [record, value] of [[false, reply], [true, { kind: 'dig' }]]) {
    const port = await modelPortFromConfig({ env: {}, config: { backend: 'live', recordings: directory, record }, adapter: { complete: () => value } });
    await port.dispatch(action());
    assert.deepEqual(await readdir(directory), []);
  }
});

test('network guard rejects fetch, sockets, TLS, HTTP, HTTP2, UDP, DNS and WebSocket', () => {
  for (const attempt of [() => fetch('https://example.invalid'), () => net.connect(80), () => new net.Socket().connect(80), () => tls.connect(443), () => http.get('http://example.invalid'), () => https.request('https://example.invalid'), () => http2.connect('https://example.invalid'), () => dgram.createSocket('udp4'), () => dns.lookup('example.invalid'), () => dns.promises.resolve('example.invalid'), () => new WebSocket('ws://example.invalid')]) {
    assert.throws(attempt, /Networking disabled/);
  }
});
