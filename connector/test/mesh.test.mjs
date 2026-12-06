import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Connector } from '../index.mjs';
import { MeshDiscovery, readSecret } from '../mesh.mjs';
import { credentialCommand } from '../credentials.mjs';
import { WireLog, validateRecord } from '../wire-log.mjs';
import { createHash } from 'node:crypto';
import { endpoint, until, bodyId } from './endpoint.mjs';

async function files(t) {
  const root = await mkdtemp(join(tmpdir(), 'mesh-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'servers.json');
  const active = join(root, 'active');
  await writeFile(active, 'fixture-token', { mode: 0o600 });
  const publish = servers => writeFile(source, JSON.stringify({ version: 1, servers }));
  return { root, source, active, publish };
}
function entry(e, tokenFile = 'active') { return { id: e.id, url: e.config.url, tokenFile }; }

test('T-CONN-discovery: poll add works <30s; remove waits for all receipts, zero cancellations', async t => {
  const a = await endpoint(t, { hold: true });
  const f = await files(t); await f.publish([]);
  const c = new Connector({ servers: [], minIntervalMs: 1 });
  const d = new MeshDiscovery(c, { source: f.source, secretRoot: f.root, pollMs: 10 });
  t.after(() => { d.stop(); c.stop(); }); c.start(); await d.start();
  const at = performance.now(); await f.publish([entry(a)]);
  await until(() => c.routes.size === 1);
  assert.ok(performance.now() - at < 30000);
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 1);
  const ws = a.latest;
  await f.publish([]); await until(() => c.health()[0]?.draining);
  assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'draining');
  assert.equal(ws.readyState, 1);
  a.respond(ws, a.applications[0]);
  assert.equal((await pending).source, 'adapter');
  await until(() => c.health().length === 0);
  assert.equal(a.applications.length, 1);
  t.diagnostic(`add_ms=${performance.now() - at}; applied=1; adapter_results=1; cancelled=0`);
});

test('T-OPS-token-rotate: drain held result, rotate file, reannounce <10s, redact historical secrets', async t => {
  const a = await endpoint(t, { hold: true });
  const f = await files(t); await f.publish([entry(a)]);
  const logs = [];
  const logPath = join(f.root, 'wire.jsonl');
  const wireLog = new WireLog(logPath);
  const c = new Connector({ servers: [], wireLog, minIntervalMs: 1, log: m => logs.push(m) });
  const d = new MeshDiscovery(c, { source: f.source, secretRoot: f.root });
  t.after(() => { d.stop(); c.stop(); wireLog.close(); }); c.start(); await d.poll();
  await until(() => c.routes.size === 1);
  const pending = c.act('mc.stop', bodyId(1));
  await until(() => a.applications.length === 1);
  const ws = a.latest;
  // Fixture supports a mutable accepted ring, like the real adapter TokenFile.
  a.tokens.add('fixture-new-token');
  await writeFile(f.active, 'fixture-new-token');
  const at = performance.now(); await d.poll();
  assert.equal(c.health()[0].rotating, true);
  assert.equal(c.health()[0].draining, false);
  a.respond(ws, a.applications[0]);
  assert.equal((await pending).source, 'adapter');
  await until(() => a.connections === 2 && c.routes.size === 1 && c.health()[0].ready);
  const outage = performance.now() - at; assert.ok(outage < 10000);
  a.tokens.delete('fixture-token'); a.hold = false;
  await sleep(60);
  assert.equal((await c.act('mc.stop', bodyId(1))).source, 'adapter');
  assert.equal(a.applications.length, 2);
  // Echo both credentials in a legitimate result, after removing OLD from membership.
  await sleep(60); a.hold = true;
  const next = c.act('mc.stop', bodyId(1)); await until(() => a.applications.length === 3);
  a.latest.send(JSON.stringify({ jsonrpc: '2.0', id: a.applications[2].id,
    result: { status: 'done', code: 'stopped', note: 'fixture-token fixture-new-token', evidence: { cancelled: null } } }));
  assert.equal((await next).source, 'adapter');
  assert.ok(!JSON.stringify(logs).includes('fixture-token'));
  assert.ok(!JSON.stringify(logs).includes('fixture-new-token'));
  const rows = (await readFile(logPath, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.ok(rows.every(row => validateRecord(row).ok));
  // Scrub historical credentials before privacy hashing, not merely the current ring.
  assert.equal(rows.at(-1).payload.message.result.note.sha256,
    createHash('sha256').update(JSON.stringify('[REDACTED] [REDACTED]')).digest('hex'));
  assert.equal(rows.filter(row => row.payload.message.method === 'mc.stop').length, 3);
  assert.equal(a.messages.filter(m => m.method === 'hello').at(-1).params.token, 'fixture-new-token');
  t.diagnostic(`rotation_ms=${outage}; applied=3; adapter_results=3; cancelled=0; log_token_matches=0`);
});

test('invalid membership/secret snapshots preserve last good sessions and log no input', async t => {
  const a = await endpoint(t); const f = await files(t); await f.publish([entry(a)]);
  const c = new Connector({ servers: [] }); const errors = [];
  const d = new MeshDiscovery(c, { source: f.source, secretRoot: f.root, onError: e => errors.push(e) });
  t.after(() => c.stop()); c.start(); assert.equal(await d.poll(), true);
  await until(() => c.routes.size === 1);
  for (const bad of [[entry(a), entry(a)], [entry(a), { ...entry(a), id: 'b', tokenFile: '../escape' }],
    [{ ...entry(a), token: 'never-accept-inline' }], [{ ...entry(a), url: 'ws://example.com' }]]) {
    await f.publish(bad); assert.equal(await d.poll(), false); assert.equal(c.health()[0].ready, true);
  }
  await chmod(f.active, 0o644); assert.equal(await d.poll(), false);
  assert.equal(a.connections, 1); assert.deepEqual(errors, Array(5).fill({ code: 'discovery_failed' }));
});

test('membership ABA increments generation; removal can be withdrawn before last receipt', async t => {
  const a = await endpoint(t, { hold: true });
  const c = new Connector({ servers: [a.config] }); t.after(() => c.stop()); c.start();
  await until(() => c.routes.size === 1);
  const p = c.act('mc.stop', bodyId(1)); await until(() => a.applications.length);
  c.reconcileServers([]); c.reconcileServers([a.config]);
  a.respond(a.latest, a.applications[0]); assert.equal((await p).source, 'adapter');
  assert.equal(a.connections, 1); c.reconcileServers([]); await until(() => c.servers.size === 0);
  c.reconcileServers([a.config]); await until(() => c.routes.size === 1);
  assert.equal(c.health()[0].generation, 2);
});

test('reentrant logger cannot dispatch onto a newly draining session', async t => {
  const a = await endpoint(t); let c; let armed = false;
  c = new Connector({ servers: [a.config], log: m => {
    if (armed && m.direction === 'to_adapter') { armed = false; c.reconcileServers([]); }
  } }); t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  armed = true; assert.equal((await c.act('mc.stop', bodyId(1))).source, 'local');
  assert.equal(a.applications.length, 0);
});

test('withdrawing removal during backoff restores the cancelled reconnect', async t => {
  const a = await endpoint(t);
  const c = new Connector({servers:[a.config],random:()=>0}); let withdrawn=false;
  c.on('status', s=>{
    if(s.state==='backoff' && !withdrawn) {
      withdrawn=true; c.reconcileServers([]); c.reconcileServers([a.config]);
    }
  });
  t.after(()=>c.stop()); c.start(); await until(()=>c.routes.size===1);
  a.latest.terminate(); await until(()=>withdrawn && a.connections===2 && c.routes.size===1);
  await sleep(1100); assert.equal(a.connections,2); assert.equal(c.health()[0].generation,2);
});

test('rotation keeps healthy helpers available while a valid receipt is held beyond ten seconds', async t => {
  const a=await endpoint(t,{hold:true,bodies:[bodyId(1),bodyId(2)]});
  const c=new Connector({servers:[a.config],minIntervalMs:1}); t.after(()=>c.stop()); c.start();
  await until(()=>c.routes.size===2);
  const old=c.act('mc.stop',bodyId(1),{},{deadline_s:20}); await until(()=>a.applications.length===1);
  a.tokens.add('fixture-new-token'); c.reconcileServers([{...a.config,token:'fixture-new-token'}]);
  await sleep(10200);
  assert.equal(c.health()[0].ready,true); assert.equal(c.health()[0].draining,false);
  assert.equal(c.health()[0].rotating,true); assert.equal(c.health()[0].pending,1);
  const fresh=c.act('mc.stop',bodyId(2)); await until(()=>a.applications.length===2);
  a.respond(a.latest,a.applications[1]); assert.equal((await fresh).source,'adapter');
  assert.equal(c.health()[0].pending,1, 'OLD receipt still owns its original socket');
  a.respond(a.latest,a.applications[0]); assert.equal((await old).source,'adapter');
  await until(()=>c.health()[0].generation===2 && c.routes.size===2);
  assert.equal(a.applications.length,2); assert.equal(new Set(a.applications.map(m=>m.id)).size,2);
});

test('shared mesh token file supports two independent servers without coupling drains', async t => {
  const a = await endpoint(t);
  const b = await endpoint(t, { id: 'b', bodies: [bodyId(2)] });
  const f = await files(t); await f.publish([entry(a), entry(b)]);
  const c = new Connector({ servers: [] }); const d = new MeshDiscovery(c, {source: f.source, secretRoot: f.root});
  t.after(() => c.stop()); c.start(); assert.equal(await d.poll(), true);
  await until(() => c.routes.size === 2);
  const generation = c.servers.get('b').generation;
  await f.publish([entry(b)]); await d.poll(); await until(() => c.servers.size === 1);
  assert.equal(c.servers.get('b').generation, generation);
  assert.equal((await c.act('mc.stop', bodyId(2))).source, 'adapter');
});

test('HTTPS request is bounded, rejects bad snapshots, and cannot apply after stop', async t => {
  const f = await files(t); const snapshots = [];
  const d = new MeshDiscovery({reconcileServers: s => snapshots.push(s)}, {source:'https://ck.example/mesh.json',secretRoot:f.root});
  let response = () => new Response(JSON.stringify({version:1,servers:[]}));
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://ck.example/mesh.json'); assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal); return response();
  });
  assert.equal(await d.poll(), true); assert.deepEqual(snapshots, [[]]);
  response = () => new Response('x'.repeat(65537)); assert.equal(await d.poll(), false);
  response = () => new Response('oops', {status:503}); assert.equal(await d.poll(), false);
  let release; response = () => new Promise(r => {release = r;});
  const pending = d.poll(); await until(() => release); d.stop();
  release(new Response(JSON.stringify({version:1,servers:[]})));
  assert.equal(await pending, false); assert.deepEqual(snapshots, [[]]);
  for (const source of ['http://example.com/list','https://user:pass@example.com/list'])
    assert.throws(() => new MeshDiscovery({}, {source,secretRoot:f.root}));
});

test('a joined poll can apply an older snapshot; observe state on the next automatic poll', async t => {
  const f = await files(t);
  const seen = [];
  const d = new MeshDiscovery({ reconcileServers: s => seen.push(s) }, {
    source: 'https://ck.example/mesh.json', secretRoot: f.root, pollMs: 10,
  });
  t.after(() => d.stop());
  let release;
  let published = [{ id: 'a', url: 'ws://127.0.0.1:1', tokenFile: 'active' }];
  t.mock.method(globalThis, 'fetch', async () => {
    const snapshot = JSON.stringify({ version: 1, servers: published });
    if (!release) return new Promise(resolve => { release = () => resolve(new Response(snapshot)); });
    return new Response(snapshot);
  });
  const starting = d.start();
  await until(() => release);
  published = []; // removal happens after the in-flight read captured membership
  const joined = d.poll();
  release();
  await joined; await starting;
  assert.equal(seen.length, 1);
  assert.equal(seen[0].length, 1, 'awaiting poll does not guarantee post-publication membership');
  await until(() => seen.at(-1).length === 0);
});

test('credential issue/overlap/activate/revoke only use private external files; no overwrite on issue', async t => {
  const f = await files(t); const ring = join(f.root, 'ring'); const next = join(f.root, 'next');
  await credentialCommand('issue', [ring]); await credentialCommand('issue', [next]);
  const old = await readSecret(ring); const fresh = await readSecret(next);
  assert.notEqual(old, fresh); assert.equal(old.length, 43);
  await assert.rejects(credentialCommand('issue', [ring]));
  assert.equal(await readSecret(ring), old);
  await credentialCommand('overlap', [ring, next]);
  assert.deepEqual((await readFile(ring, 'utf8')).trim().split('\n'), [old, fresh]);
  await credentialCommand('activate', [next, f.active]); assert.equal(await readSecret(f.active), fresh);
  await credentialCommand('revoke', [next, ring]); assert.equal(await readSecret(ring), fresh);
  await assert.rejects(credentialCommand('issue', [new URL('../bad-secret', import.meta.url).pathname]));
});
