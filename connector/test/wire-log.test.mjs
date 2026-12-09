import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { Connector } from '../index.mjs';
import { WireLog, validateRecord, traceRecords, compareActions as compareRaw, privatePayload, redactCredentials } from '../wire-log.mjs';
const compareActions = (rows, audit, options = { credentials: ['fixture-token'] }) => compareRaw(rows, audit, options);
import { endpoint, bodyId, until } from './endpoint.mjs';
const read = path => readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
function file(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wire-log-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'wire.jsonl');
}
async function setup(t, options = {}) {
  const e = await endpoint(t, options), path = file(t), wireLog = new WireLog(path);
  const c = new Connector({ servers: [e.config], wireLog, minIntervalMs: 1 });
  t.after(() => { c.stop(); wireLog.close(); });
  const events = []; c.on('notification', n => events.push(n)); c.start();
  await until(() => events.length);
  return { e, c, events, wireLog, path };
}

test('T-LOG-schema: real sockets record hello, trigger, decision, model, action and receipt; CLI joins id', async t => {
  const { e, c, events, wireLog, path } = await setup(t);
  const decision = wireLog.decision(events[0].trace, { reason: 'private owner words' });
  wireLog.modelCall(decision, { port: 'recorded', prompt: 'private prompt', reply: 'private reply' });
  const out = await c.act('mc.stop', bodyId(1), {}, { trace: decision });
  assert.equal(out.source, 'adapter');
  const rows = read(path);
  assert.ok(rows.every(row => validateRecord(row).ok));
  assert.deepEqual(rows.map(r => r.seq), rows.map((_, i) => i + 1));
  assert.deepEqual(rows.map(r => r.logical_time), rows.map(r => r.seq));
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const chain = traceRecords(rows, out.id);
  assert.deepEqual(chain.map(r => r.kind), ['wire', 'decision', 'model_call', 'wire', 'wire']);
  assert.equal(chain[0].payload.message.method, 'body.appeared');
  assert.equal(chain[3].payload.cause_seq, decision.seq);
  assert.equal(chain[4].payload.cause_seq, chain[3].seq);
  assert.equal(chain[4].correlation_id, events[0].trace.correlation_id);
  assert.deepEqual(chain[4].payload.message.result, privatePayload(out.result));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/trace.mjs', import.meta.url)), path, out.id], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); assert.equal(run.stdout.trim().split('\n').length, 5);
  for (const secret of ['fixture-token', 'private owner words', 'private prompt', 'private reply']) assert.ok(!readFileSync(path, 'utf8').includes(secret));
  assert.equal(e.applications.length, 1);
});

test('T-LOG-complete oracle: exact multisets reject omitted, extra, duplicate, changed and uncertain results', async t => {
  const { c, path } = await setup(t);
  const out = await c.act('mc.stop', bodyId(1));
  const rows = read(path), audit = [{ id: out.id, result: out.result }];
  assert.deepEqual(compareActions(rows, audit), { actions: 1, results: 1, audit: 1 });
  assert.throws(() => compareActions(rows, []), /mismatch/);
  assert.throws(() => compareActions(rows, [...audit, ...audit]), /mismatch/);
  assert.throws(() => compareActions(rows.slice(0, -1), audit), /mismatch/);
  assert.throws(() => compareActions([...rows, rows.at(-1)], audit), /mismatch|sequence/);
  assert.throws(() => compareActions(rows, [{ id: out.id, result: { ...out.result, code: 'changed' } }]), /mismatch/);
});

test('current and historical full-length bearers in helper IDs fail closed before envelope writes', async t => {
  for (const historical of [false, true]) {
    const token = randomBytes(32).toString('base64url');
    const { c, e, path } = await setup(t, { token });
    if (historical) {
      const next = randomBytes(32).toString('base64url');
      e.tokens.add(next);
      c.reconcileServers([{ ...e.config, token: next }]);
      // hello readiness precedes the replacement's ordinary body.appeared.
      // Drain that authorized frame before measuring the hostile frame's writes.
      await until(() => e.connections === 2 && c.health()[0].ready &&
        c.routes.get(bodyId(1))?.generation === c.health()[0].generation);
    }
    const before = read(path).length;
    e.announce(e.latest, `h_${token}`);
    await until(() => c.health()[0].disabled);
    assert.equal(read(path).length, before);
    assert.ok(!readFileSync(path, 'utf8').includes(token));
    assert.equal(c.routes.size, 0);
    assert.equal(e.applications.length, 0);
  }
});

test('current and historical credentials in endpoint IDs fail closed before any file row', async t => {
  for (const historical of [false, true]) {
    const secret = randomBytes(32).toString('base64url');
    const e = await endpoint(t, { id: `endpoint_${secret}`, token: historical ? randomBytes(32).toString('base64url') : secret });
    const path = file(t), wireLog = new WireLog(path);
    const c = new Connector({ servers: [], wireLog });
    t.after(() => { c.stop(); wireLog.close(); });
    if (historical) {
      c.reconcileServers([{ ...e.config, id: 'old', token: secret }]);
      c.reconcileServers([]);
      await until(() => c.servers.size === 0);
    }
    c.reconcileServers([e.config]);
    c.start();
    await until(() => c.health()[0].disabled || c.health()[0].ready);
    assert.equal(c.health()[0].disabled, true);
    assert.equal(readFileSync(path, 'utf8'), '');
    assert.equal(c.routes.size, 0);
    assert.equal(e.applications.length, 0);
  }
});

test('primitive credential reflections are redacted in wire files for current and historical tokens', async t => {
  for (const historical of [false, true]) {
    const token = '729081234567';
    const { c, e, path } = await setup(t, { token });
    if (historical) {
      const next = randomBytes(32).toString('base64url');
      e.tokens.add(next);
      c.reconcileServers([{ ...e.config, token: next }]);
      await until(() => e.connections === 2 && c.health()[0].ready);
    }
    const before = read(path).length;
    const event = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
    Object.assign(event.params, { body: bodyId(2), seq: ++e.latest.seq, at: Number(token) });
    e.latest.send(JSON.stringify(event));
    await until(() => read(path).length > before);
    assert.equal(c.health()[0].ready, true);
    assert.ok(!readFileSync(path, 'utf8').includes(token));
    assert.ok(read(path).every(row => validateRecord(row).ok));
    assert.deepEqual(read(path).at(-1).payload.message.params.at, privatePayload('[REDACTED]'));
  }
});

test('numeric, boolean and null credential representations are removed recursively', () => {
  for (const value of [729081234567, 1e30, true, false, null]) {
    const token = JSON.stringify(value);
    const message = { jsonrpc: '2.0', id: 'action-12345678-1234-1234-1234-123456789abc', result: {
      status: 'done', code: 'stopped', note: '', evidence: { primitive: value, nested: [value] }
    } };
    const safe = redactCredentials(message, [token]);
    assert.equal(safe.id, message.id);
    assert.equal(safe.result.evidence.primitive, '[REDACTED]');
    assert.deepEqual(safe.result.evidence.nested, ['[REDACTED]']);
    assert.ok(!JSON.stringify(privatePayload(safe)).includes(token));
  }
});

test('new credential matching a pending receipt body fences inherited envelope scope', async t => {
  const { c, e, path } = await setup(t, { hold: true });
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  c.reconcileServers([{ ...e.config, token: bodyId(1) }]);
  const before = readFileSync(path, 'utf8');
  e.respond(e.latest, e.applications[0]);
  const out = await pending;
  assert.equal(out.source, 'local');
  c.stop(); // rotation may already have installed its replacement endpoint
  assert.equal(c.routes.size, 0);
  assert.equal(readFileSync(path, 'utf8'), before, 'unsafe receipt adds no row (old public scope is not rewritten)');
});

test('wrong-stage trace is rejected before admission without disabling healthy endpoint', async t => {
  const { c, e, wireLog, events } = await setup(t);
  const outbound = wireLog.wire({ server: e.config.id, generation: 1, direction: 'to_adapter', message: {
    jsonrpc: '2.0', id: 'action-12345678-1234-1234-1234-123456789abc', method: 'mc.stop', params: { body: bodyId(1), args: {}, deadline_s: 10 }
  } }, events[0].trace);
  const out = await c.act('mc.stop', bodyId(1), {}, { trace: outbound });
  assert.equal(out.result.code, 'bad_trace');
  assert.equal(c.health()[0].ready, true);
  assert.equal(c.health()[0].disabled, false);
  assert.equal(e.applications.length, 0);
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
});

test('pre-dispatch root response is not an action receipt; post-dispatch duplicates remain visible', t => {
  const path = file(t), writer = new WireLog(path);
  t.after(() => writer.close());
  const id = 'action-12345678-1234-1234-1234-123456789abc';
  const scope = { server: 'a', generation: 1 };
  const result = { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
  writer.wire({ ...scope, direction: 'to_runtime', message: { jsonrpc: '2.0', id, result } });
  writer.wire({ ...scope, direction: 'to_adapter', message: { jsonrpc: '2.0', id, method: 'mc.stop', params: { body: bodyId(1), args: {}, deadline_s: 10 } } });
  const before = read(path);
  // Reader adversary: restore a forged early root ID to the later issued ID.
  before[0].payload.message.id = id; before[0].correlation_id = id;
  assert.deepEqual(traceRecords(before, id).map(r => r.seq), [2]);
  assert.throws(() => compareActions(before, [{ id, result }]), /receipt before dispatch/);
  writer.wire({ ...scope, direction: 'to_runtime', message: { jsonrpc: '2.0', id, result } });
  const after = [...before, read(path).at(-1)];
  assert.deepEqual(traceRecords(after, id).map(r => r.seq), [2, 3]);
  assert.throws(() => compareActions(after, [{ id, result }]), /receipt before dispatch/);
});

test('local decision/model data scrubs current and historical credentials before hashing', async t => {
  const token = randomBytes(32).toString('base64url');
  const { c, e, path, wireLog, events } = await setup(t, { token });
  const next = randomBytes(32).toString('base64url'); e.tokens.add(next);
  c.reconcileServers([{ ...e.config, token: next }]);
  await until(() => e.connections === 2 && c.health()[0].ready);
  const expected = createHash('sha256').update(JSON.stringify('[REDACTED]')).digest('hex');
  for (const secret of [token, next]) {
    const decision = wireLog.decision(events.at(-1).trace, secret);
    wireLog.modelCall(decision, secret);
    assert.ok(read(path).slice(-2).every(r => r.payload.data.sha256 === expected));
  }
});

test('unsolicited UUID-shaped IDs are hashed; protocol-error duplicates fail completeness', async t => {
  const { c, e, path } = await setup(t);
  for (const id of ['action-12345678-1234-1234-1234-123456789abc', 'hello-------------------------------------']) {
    const before = read(path).length;
    e.respond(e.latest, { id });
    await until(() => read(path).length > before);
    assert.ok(read(path).at(-1).payload.message.id.startsWith('unmatched-'));
    assert.ok(!readFileSync(path, 'utf8').includes(id));
  }
  // Use a clean session for exact completeness; unknown replies are extra data.
  const clean = await setup(t);
  const out = await clean.c.act('mc.stop', bodyId(1));
  clean.e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: out.id, error: { code: -32600, message: 'bad request', data: { code: 'bad_message' } } }));
  await until(() => read(clean.path).some(r => r.payload.message.error));
  assert.throws(() => compareActions(read(clean.path), [{ id: out.id, result: out.result }]), /mismatch/);
  assert.equal(traceRecords(read(clean.path), out.id).filter(r => r.direction === 'to_runtime').length, 2);
});

test('bare-ID audit rejects same-ID requests across endpoint or generation scopes', t => {
  for (const other of [{ server: 'b', generation: 1 }, { server: 'a', generation: 2 }]) {
    const path = file(t), writer = new WireLog(path); t.after(() => writer.close());
    const scope = { server: 'a', generation: 1 }, id = 'same-action';
    const request = { jsonrpc: '2.0', id, method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } };
    const result = { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
    writer.wire({ ...scope, direction: 'to_adapter', message: request });
    writer.wire({ ...other, direction: 'to_adapter', message: request });
    writer.wire({ ...scope, direction: 'to_runtime', message: { jsonrpc: '2.0', id, result } });
    writer.wire({ ...scope, direction: 'to_runtime', message: { jsonrpc: '2.0', id, result } });
    assert.throws(() => compareActions(read(path), [{ id, result }, { id, result }]), /ambiguous action ID/);
  }
});

test('writer is exclusive to one Connector and enforces credentials at its public boundary', async t => {
  const secret = randomBytes(32).toString('base64url');
  const { wireLog, path } = await setup(t, { token: secret });
  const e = await endpoint(t, { id: secret, token: randomBytes(32).toString('base64url') });
  const before = readFileSync(path, 'utf8');
  assert.throws(() => new Connector({ servers: [e.config], wireLog }), /already belongs to another Connector/);
  assert.throws(() => wireLog.wire({ server: secret, generation: 1, direction: 'to_runtime',
    message: { jsonrpc: '2.0', id: 'unknown', result: {} } }), /credential in envelope identity/);
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.ok(!before.includes(secret));
});

test('audit comparison uses the same credential projection as received wire results', async t => {
  const token = randomBytes(32).toString('base64url');
  const { c, e, path } = await setup(t, { token, hold: true });
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => e.applications.length === 1);
  const id = e.applications[0].id;
  const result = { status: 'done', code: 'stopped', note: token, evidence: { cancelled: null } };
  e.latest.send(JSON.stringify({ jsonrpc: '2.0', id, result }));
  assert.deepEqual((await pending).result, result);
  assert.throws(() => compareActions(read(path), [{ id, result }], { credentials: [token] }), /equality indeterminate/);
  assert.throws(() => compareActions(read(path), [{ id, result }]), /equality indeterminate/);
  const markerResult = { ...result, note: '[REDACTED]' };
  for (const options of [{}, { credentials: [token] }]) {
    assert.throws(() => compareActions(read(path), [{ id, result: markerResult }], options), /equality indeterminate/);
  }
  assert.equal(read(path).at(-1).payload.credential_redacted, true);
  assert.ok(!readFileSync(path, 'utf8').includes(token));
});

test('credential-redacted coordinates cannot turn changed audit evidence into equality', t => {
  const path = file(t), writer = new WireLog(path); t.after(() => writer.close());
  writer.addCredentials(['12']);
  const scope = { server: 'a', generation: 1 }, id = 'test-position';
  writer.wire({ ...scope, direction: 'to_adapter', message: { jsonrpc: '2.0', id, method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } } });
  const result = { status: 'done', code: 'arrived', note: '', evidence: { pos: { x: 12, y: 78, z: 0 } } };
  writer.wire({ ...scope, direction: 'to_runtime', message: { jsonrpc: '2.0', id, result } });
  for (const x of [12, 123]) {
    const audit = structuredClone(result); audit.evidence.pos.x = x;
    assert.throws(() => compareActions(read(path), [{ id, result: audit }], { credentials: ['12'] }), /equality indeterminate/);
  }
});

test('verification rejects missing credentials, malformed audit rows and contradictory helper envelopes', async t => {
  const { c, path } = await setup(t);
  const out = await c.act('mc.stop', bodyId(1));
  const rows = read(path), audit = [{ id: out.id, result: out.result }];
  assert.throws(() => compareRaw(rows, audit), /credentials required/);
  assert.throws(() => compareRaw(rows, audit, { credentials: [] }), /credentials required/);
  for (const extra of [{ id: 'extra', result: null }, { id: 'extra' }, null]) {
    assert.throws(() => compareActions(rows, [...audit, extra]), /malformed audit row/);
  }
  const bad = structuredClone(rows);
  for (const row of bad) if (row.body === bodyId(1)) row.body = bodyId(9);
  assert.throws(() => traceRecords(bad, out.id), /helper identity mismatch/);
  assert.throws(() => compareActions(bad, audit), /helper identity mismatch/);
});

test('opaque quest resource-shaped fields and schema-key credentials are hashed, not promoted to public fields', async t => {
  const { c, e, path } = await setup(t, { token: 'expectedBlock' });
  const event = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.villager.clicked.json', import.meta.url))).message;
  Object.assign(event.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
  event.params.data.quest_state = { block: 'minecraft:alice_private_house',
    nested: { item: 'minecraft:private_diary', expectedBlock: 'minecraft:private_location' } };
  e.latest.send(JSON.stringify(event));
  await until(() => read(path).some(row => row.payload.message.method === 'villager.clicked'));
  const raw = readFileSync(path, 'utf8');
  assert.ok(!raw.includes('expectedBlock'));
  assert.equal(read(path).find(r => r.payload.message.method === 'villager.clicked').payload.credential_redacted, true);
  for (const value of ['alice_private_house', 'private_diary', 'private_location']) assert.ok(!raw.includes(value));
  assert.equal(c.health()[0].ready, true);
  assert.ok(read(path).every(row => validateRecord(row).ok));
});

test('T-LOG-schema: unknown fields, versions, kinds, source mismatches and missing ids fail', async t => {
  const { c, path } = await setup(t); await c.act('mc.stop', bodyId(1));
  const row = read(path).at(-1);
  for (const changed of [{...row, surprise: true}, {...row, version: 2}, {...row, seq: 0}, {...row, kind: 'fake'}, {...row, source: 'mind'}, {...row, correlation_id: ''}]) assert.equal(validateRecord(changed).ok, false);
});

test('privacy defaults hash text, notes, menu/model content and unknown strings, preserving structural receipt fields', () => {
  const payload = { text: 'secret chat', title: 'private title', note: 'free form', nested: { mystery: 'private' }, status: 'done', code: 'stopped', id: 'action-1' };
  const safe = privatePayload(payload);
  assert.match(safe.text.sha256, /^[a-f0-9]{64}$/); assert.equal(safe.id, 'action-1');
  assert.equal(safe.status, 'done'); assert.equal(safe.code, 'stopped');
  assert.ok(!JSON.stringify(safe).includes('secret chat'));
});

test('trace provenance: no foreign, cloned, cross-body or old-generation context may dispatch', async t => {
  const { c, wireLog, events, e } = await setup(t);
  const decision = wireLog.decision(events[0].trace, {});
  assert.equal((await c.act('mc.stop', bodyId(1), {}, { trace: { ...decision } })).result.code, 'bad_trace');
  const other = new WireLog(file(t)); t.after(() => other.close());
  assert.throws(() => other.decision(decision, {}), /foreign/);
  e.latest.terminate();
  await until(() => !c.routes.has(bodyId(1)));
  // Reconnect only for this fixture; use the actual new generation.
  c.stop(); c.start(); await until(() => c.routes.has(bodyId(1)));
  assert.equal((await c.act('mc.stop', bodyId(1), {}, { trace: decision })).result.code, 'bad_trace');
  assert.equal(e.applications.length, 0);
});

test('log write failure fences dispatch and file creation never overwrites or follows symlinks', async t => {
  const { c, e, wireLog, path } = await setup(t);
  assert.throws(() => new WireLog(path), /EEXIST/);
  const link = path + '.link'; symlinkSync(path, link); assert.throws(() => new WireLog(link), /EEXIST/);
  wireLog.close(); const out = await c.act('mc.stop', bodyId(1));
  assert.equal(out.source, 'local'); assert.equal(out.result.code, 'disconnected');
  assert.equal(e.applications.length, 0); assert.equal(c.health()[0].disabled, true);
});

test('local refusals and reentrant legacy log callbacks do not create phantom wire actions', async t => {
  const { c, e, path } = await setup(t);
  assert.equal((await c.act('mc.dig', bodyId(1), {})).source, 'local');
  c.options.log = entry => { if (entry.message.method === 'mc.stop') c.stop(); };
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
  assert.equal(e.applications.length, 0);
  assert.equal(read(path).filter(r => r.direction === 'to_adapter' && r.payload.message.method !== 'hello').length, 0);
});

test('missing action ids fail lookup, and local uncertainty never becomes a received result', async t => {
  const { c, path } = await setup(t, { hold: true });
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => read(path).some(r => r.payload.message?.method === 'mc.stop'));
  c.stop(); const out = await pending;
  assert.equal(out.source, 'local');
  assert.equal(traceRecords(read(path), out.id).length, 1);
  assert.throws(() => traceRecords(read(path), 'absent'), /absent/);
});

test('receipt-triggered decisions retain the exact causal ancestor, excluding sibling decisions', async t => {
  const { c, path, wireLog, events } = await setup(t);
  const first = await c.act('mc.stop', bodyId(1), {}, { trace: wireLog.decision(events[0].trace, { turn: 1 }) });
  wireLog.decision(events[0].trace, { unrelated: true });
  const secondDecision = wireLog.decision(first.trace, { turn: 2 });
  await new Promise(r => setTimeout(r, 120));
  const second = await c.act('mc.stop', bodyId(1), {}, { trace: secondDecision });
  assert.equal(second.source, 'adapter');
  const rows = traceRecords(read(path), second.id);
  assert.equal(rows.filter(r => r.kind === 'decision').length, 2);
  assert.ok(rows.some(r => r.payload.message?.id === first.id && r.direction === 'to_runtime'));
  assert.ok(rows.some(r => r.payload.message?.id === first.id && r.direction === 'to_adapter'));
  const corrupt = read(path); corrupt.at(-1).payload.cause_seq = 999;
  assert.throws(() => traceRecords(corrupt, second.id), /causal/);
  assert.throws(() => traceRecords(read(path).slice(1), second.id), /sequence/);
});

test('receipt-chain lookup bounds each decision model call at its dependent action dispatch', async t => {
  const { c, path, wireLog, events } = await setup(t);
  const firstDecision = wireLog.decision(events[0].trace, { turn: 1 });
  const firstModel = wireLog.modelCall(firstDecision, { recorded: 'before first' });
  const first = await c.act('mc.stop', bodyId(1), {}, { trace: firstDecision });
  const secondDecision = wireLog.decision(first.trace, { turn: 2 });
  const lateAncestorModel = wireLog.modelCall(firstDecision, { recorded: 'too late for first' });
  const secondModel = wireLog.modelCall(secondDecision, { recorded: 'before second' });
  await new Promise(r => setTimeout(r, 120));
  const second = await c.act('mc.stop', bodyId(1), {}, { trace: secondDecision });
  assert.equal(second.source, 'adapter');
  const rows = traceRecords(read(path), second.id);
  assert.deepEqual(rows.filter(r => r.kind === 'model_call').map(r => r.seq), [firstModel.seq, secondModel.seq]);
  assert.ok(!rows.some(r => r.seq === lateAncestorModel.seq));
  assert.equal(rows.filter(r => r.kind === 'decision').length, 2);
  assert.ok(rows.some(r => r.payload.message?.id === first.id && r.direction === 'to_adapter'));
  assert.ok(rows.some(r => r.payload.message?.id === first.id && r.direction === 'to_runtime'));
});

test('CLI rejects incomplete crash tails and cross-helper trace contexts cannot dispatch', async t => {
  const { c, events, path } = await setup(t, { bodies: [bodyId(1), bodyId(2)] });
  const trace = events.find(n => n.message.params.body === bodyId(1)).trace;
  assert.equal((await c.act('mc.stop', bodyId(2), {}, { trace })).result.code, 'bad_trace');
  const { writeFileSync } = await import('node:fs');
  const broken = path + '.partial'; writeFileSync(broken, readFileSync(path, 'utf8').trimEnd());
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/trace.mjs', import.meta.url)), broken, 'absent'], { encoding: 'utf8' });
  assert.equal(run.status, 1); assert.match(run.stderr, /incomplete/);
  const safe = JSON.stringify(privatePayload({ evidence: { id: 'private-chat', 'unknown-player-name': 'private-chat' }, text: 'private-chat' }));
  assert.ok(!safe.includes('private-chat')); assert.ok(!safe.includes('unknown-player-name'));
});

test('lookup excludes later model calls on reused decisions and retains every duplicate event-correlated receipt', async t => {
  const { c, e, events, wireLog, path } = await setup(t);
  const decision = wireLog.decision(events[0].trace, { turn: 1 });
  const out = await c.act('mc.stop', bodyId(1), {}, { trace: decision });
  const later = wireLog.modelCall(decision, { backend: 'recorded', turn: 2 });
  e.respond(e.latest, e.applications[0]);
  await until(() => read(path).filter(r => r.direction === 'to_runtime' && r.payload.message.id === out.id).length === 2);
  const rows = traceRecords(read(path), out.id);
  assert.equal(rows.some(r => r.seq === later.seq), false, 'a future call did not cause the already sent action');
  assert.equal(rows.filter(r => r.direction === 'to_runtime' && r.payload.message.id === out.id).length, 2);
  assert.equal(e.applications.length, 1, 'duplicate response never dispatches or replays work');
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/trace.mjs', import.meta.url)), path, out.id], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stdout.trim().split('\n').map(JSON.parse).filter(r => r.direction === 'to_runtime' && r.payload.message.id === out.id).length, 2);
});

test('tiny synthetic bearer preserves schema framing and original action IDs without logging auth', async t => {
  const { c, e, path } = await setup(t, { id: 'b', token: 'a' });
  const out = await c.act('mc.stop', bodyId(1));
  assert.equal(out.source, 'adapter');
  assert.equal(e.applications[0].id, out.id);
  const rows = read(path), request = rows.find(r => r.payload.message.id === out.id && r.direction === 'to_adapter');
  assert.equal(request.payload.message.method, 'mc.stop');
  assert.equal(request.payload.message.params.body, bodyId(1));
  assert.deepEqual(traceRecords(rows, out.id).map(r => r.payload.message.id), [out.id, out.id]);
  const hello = rows.find(r => r.payload.message.method === 'hello');
  assert.notEqual(hello.payload.message.params.token, 'a');
});

test('lookup cannot substitute a foreign-endpoint or new-generation unmatched receipt for missing work', async t => {
  const a = await endpoint(t, { id: 'a', hold: true });
  const b = await endpoint(t, { id: 'b', bodies: [bodyId(2)], hold: true });
  const path = file(t), wireLog = new WireLog(path);
  const c = new Connector({ servers: [a.config, b.config], wireLog, minIntervalMs: 1 });
  t.after(() => { c.stop(); wireLog.close(); });
  c.start(); await until(() => c.routes.size === 2);
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 1);
  const id = a.applications[0].id;
  b.respond(b.latest, a.applications[0]);
  await until(() => read(path).some(r => r.server === 'b' && r.payload.message.id?.startsWith('unmatched-')));
  c.stop(); assert.equal((await pending).source, 'local');
  const rows = read(path);
  assert.equal(traceRecords(rows, id).filter(r => r.direction === 'to_runtime').length, 0);
  const foreign = rows.find(r => r.server === 'b' && r.payload.message.id?.startsWith('unmatched-'));
  assert.throws(() => compareActions(rows, [{ id, result: foreign.payload.message.result }]), /foreign receipt/);
  const stale = structuredClone(rows.find(r => r.server === 'b' && r.payload.message.id?.startsWith('unmatched-')));
  stale.seq = rows.length + 1; stale.logical_time = stale.seq; stale.server = 'a'; stale.generation++;
  assert.equal(traceRecords([...rows, stale], id).filter(r => r.direction === 'to_runtime').length, 0);
});

test('reader rejects wrong-ID receipts and decision/model edges with impossible parent roles', async t => {
  const { c, wireLog, events, path } = await setup(t);
  const decision = wireLog.decision(events[0].trace, {});
  wireLog.modelCall(decision, { recorded: true });
  const out = await c.act('mc.stop', bodyId(1), {}, { trace: decision });
  const rows = read(path), badId = structuredClone(rows);
  badId.at(-1).payload.message.id = 'other-action';
  assert.throws(() => traceRecords(badId, out.id), /receipt cause/);
  const wrongDecision = structuredClone(rows);
  const d = wrongDecision.find(r => r.kind === 'decision');
  wrongDecision.find(r => r.seq === d.payload.cause_seq).direction = 'to_adapter';
  // The role-invalid parent is independently rejected, not accepted as a cause.
  assert.throws(() => traceRecords(wrongDecision, out.id));
  const wrongModel = structuredClone(rows);
  wrongModel.find(r => r.kind === 'model_call').payload.cause_seq = events[0].trace.seq;
  assert.throws(() => traceRecords(wrongModel, out.id), /model cause/);
  const requestShapedReceipt = structuredClone(rows);
  requestShapedReceipt.at(-1).payload.message = structuredClone(rows.find(r => r.direction === 'to_adapter' && r.payload.message.id === out.id).payload.message);
  assert.equal(validateRecord(requestShapedReceipt.at(-1)).ok, false);
  assert.throws(() => traceRecords(requestShapedReceipt, out.id), /invalid wire log/);
});

test('arbitrary unmatched response IDs are hashed in payload and correlation, not retained as private text', async t => {
  const { c, e, path } = await setup(t);
  const privateId = 'a private sentence from a player';
  e.respond(e.latest, { id: privateId });
  await until(() => read(path).some(r => r.payload.message.id?.startsWith('unmatched-')));
  const text = readFileSync(path, 'utf8');
  assert.ok(!text.includes(privateId));
  const row = read(path).find(r => r.payload.message.id?.startsWith('unmatched-'));
  assert.equal(row.correlation_id, row.payload.message.id);
  assert.equal(c.health()[0].ready, true);
});
