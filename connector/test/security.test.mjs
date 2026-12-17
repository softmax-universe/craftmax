import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { readFileSync } from 'node:fs';
import { decodeFrame, parseFrame, redactor, IngressBudget } from '../security.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

test('wire lexical depth, decoded strings/keys, nodes, UTF8 and binary limits', () => {
  for (const raw of [Buffer.alloc(1024 * 1024 + 1), Buffer.from([0xff]), Buffer.from('['.repeat(33) + '0' + ']'.repeat(33)),
    Buffer.from(JSON.stringify({x: 'x'.repeat(16385)})), Buffer.from(JSON.stringify({['x'.repeat(16385)]: 1})),
    Buffer.from(JSON.stringify(Array(65537).fill(0)))]) assert.throws(() => parseFrame(raw));
  assert.throws(() => parseFrame(Buffer.from('{}'), true));
  assert.deepEqual(parseFrame(Buffer.from('{"x":"[\\\"{}]"}')), {x: '["{}]'});
});

test('redaction covers keys, arrays, overlapping tokens and metadata without altering source', () => {
  const input = {'short-long': ['short-long', {short: 'short'}]};
  const safe = redactor(['short', 'short-long'])(input);
  assert.equal(JSON.stringify(safe), '{"[REDACTED]":["[REDACTED]",{"[REDACTED]":"[REDACTED]"}]}');
  assert.equal(input['short-long'][0], 'short-long');
});

test('primitive and serialized representation redaction fails closed', () => {
  for (const [token, value] of [['729087310456', 729087310456], ['true', true], ['null', null], ['1e+21', 1e21]]) {
    assert.equal(redactor([token])(value), '[REDACTED]');
  }
  assert.throws(() => redactor(['\"'])({safe: 1}), /unsafe diagnostic encoding/);
});

test('numeric credential reflected through an accepted event stays out of wire sink', async t => {
  const secret = '729087310456';
  const e = await endpoint(t, {token: secret});
  const rows = [];
  const c = new Connector({servers: [e.config], log: x => rows.push(x)});
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  const event = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
  Object.assign(event.params, {body: bodyId(1), seq: ++e.latest.seq, at: Number(secret)});
  assert.deepEqual(decodeFrame(Buffer.from(JSON.stringify(event))), event);
  let received; c.on('notification', x => { received = x.message; });
  e.latest.send(JSON.stringify(event));
  await until(() => received?.params.at === Number(secret));
  assert.ok(c.health()[0].ready);
  assert.ok(rows.some(row => row.message?.params?.at === '[REDACTED]'));
  assert.ok(!JSON.stringify(rows).includes(secret));
});

test('ingress bucket has bounded burst, elapsed refill, no backward-clock credit', () => {
  let at = 0; const b = new IngressBudget(2, 2, () => at);
  assert.ok(b.accept()); assert.ok(b.accept()); assert.ok(!b.accept());
  at = 500; assert.ok(b.accept()); assert.ok(!b.accept());
  at = 400; assert.ok(!b.accept());
});

test('redaction marker and its substrings cannot be configured as bearer credentials', () => {
  assert.equal(redactor(['[REDACTED]'])('[REDACTED]'), '');
  assert.equal(redactor(['x[REDACTED]'])('xx[REDACTED]'), '');
  for (const token of ['[REDACTED]', 'REDACTED', '[', ']', '\n', 'a b', 'a\t']) {
    assert.throws(() => new Connector({servers: [{id:'a', url:'ws://127.0.0.1:1', token}]}), /invalid server config/);
  }
});

test('URL credentials/query/fragment rejected before any socket or log', () => {
  for (const url of ['ws://u:p@localhost/', 'ws://localhost/?token=secret', 'ws://localhost/#secret']) {
    assert.throws(() => new Connector({servers: [{id: 'a', url, token: 'test'}]}));
  }
});

for (const kind of ['deep', 'string', 'nodes', 'oversize', 'utf8', 'rate', 'ping', 'routes']) {
  test(`real WebSocket ${kind} attack fences routes/pending and never logs hostile bytes`, async t => {
    const e = await endpoint(t, {hold: true});
    const logs = [];
    const c = new Connector({servers: [e.config], maxRoutes: 1, ingressRate: 1, ingressBurst: 20, log: x => logs.push(x)});
    t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
    const pending = c.act('mc.stop', bodyId(1));
    await until(() => e.applications.length === 1);
    const before = logs.length;
    if (kind === 'deep') e.latest.send('{"hostile":' + '['.repeat(100) + '0' + ']'.repeat(100) + '}');
    if (kind === 'string') e.latest.send(JSON.stringify({hostile: 'x'.repeat(16385)}));
    if (kind === 'nodes') e.latest.send(JSON.stringify({hostile: Array(8193).fill(0)}));
    if (kind === 'oversize') e.latest.send('x'.repeat(65537));
    if (kind === 'utf8') e.latest.send(Buffer.from([0xff]), {binary: false});
    if (kind === 'routes') e.announce(e.latest, bodyId(2));
    if (kind === 'rate') for (let i = 0; i < 30; i++) e.announce(e.latest, bodyId(1));
    if (kind === 'ping') for (let i = 0; i < 30; i++) e.latest.ping();
    await until(() => !c.health()[0].ready);
    assert.equal(c.routes.size, 0); assert.equal(c.health()[0].pending, 0);
    assert.equal((await pending).result.code, 'disconnected');
    if (!['rate','ping'].includes(kind)) assert.equal(logs.length, before);
    assert.ok(!JSON.stringify(logs).includes('fixture-token'));
  });
}

test('T-BOUNDARY-secrets: accepted reflected error and server ID stay out of wire sink', async t => {
  const secret = 'canary-credential-72908';
  const e = await endpoint(t, {id: secret, token: secret, hold: true});
  const rows = [];
  const c = new Connector({servers: [e.config], log: x => rows.push(x)});
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  const p = c.act('mc.stop', bodyId(1)); await until(() => e.applications.length === 1);
  e.latest.send(JSON.stringify({jsonrpc:'2.0', id:e.applications[0].id, error:{code:-32602, message:secret, data:{code:'bad_args'}}}));
  const outcome = await p;
  assert.equal(outcome.source, 'protocol');
  assert.equal(outcome.error.message, secret);
  assert.ok(c.health()[0].ready);
  assert.ok(rows.some(row => row.message?.error?.message === '[REDACTED]'));
  assert.ok(!JSON.stringify(rows).includes(secret));
  assert.ok(e.messages.some(m => m.method === 'hello' && m.params.token === secret), 'authentication actually used canary');
});
