// Real Node Connector against Java Endpoint; game behavior remains a test handler.
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';
import { Connector } from '../index.mjs';
import { MeshDiscovery } from '../mesh.mjs';
import { credentialCommand } from '../credentials.mjs';
import { until } from '../test/endpoint.mjs';
const [url, root] = process.argv.slice(2);
const source = join(root, 'servers.json'), active = join(root, 'active'), ring = join(root, 'ring'), next = join(root, 'next');
await writeFile(active, 'fixture-old\n', { mode: 0o600 });
const row = { id: 'mesh-java', url, tokenFile: 'active' };
const publish = servers => writeFile(source, JSON.stringify({ version: 1, servers }));
await publish([]);
const logs = [], c = new Connector({ servers: [], minIntervalMs: 1, log: x => logs.push(x) });
const d = new MeshDiscovery(c, { source, secretRoot: root, pollMs: 10 });
const call = async () => {
  const r = await c.act('mc.stop', 'h_00000001');
  assert.equal(r.source, 'adapter'); assert.equal(r.result.status, 'done');
  return r;
};
try {
  c.start(); await d.start();
  const start = performance.now(); await publish([row]);
  await until(() => c.routes.size === 1);
  const addMs = performance.now() - start; assert.ok(addMs < 30000);
  await call();
  for (let i=0; i<20; i++) {
    await sleep(60);
    const pending = call();
    await until(() => c.health()[0].pending === 1);
    if (i === 9) {
      await credentialCommand('issue', [next]);
      await credentialCommand('overlap', [ring, next]);
      const at = performance.now();
      await credentialCommand('activate', [next, active]);
      // poll() may join a snapshot started before activate(). Observe the
      // published state instead; Java holds this request until we acknowledge it.
      await until(() => c.health()[0]?.rotating === true);
      assert.equal(c.health()[0].draining, false);
      await writeFile(join(root, 'rotate-release'), 'release');
      await pending;
      await until(() => c.health()[0]?.generation === 2 && c.routes.size === 1);
      const rotateMs = performance.now() - at; assert.ok(rotateMs < 10000);
      await credentialCommand('revoke', [next, ring]);
      // Old token is refused without replacing the healthy NEW session.
      const ws = new WebSocket(url);
      const denied = new Promise((resolve,reject) => {
        const timer = setTimeout(() => {ws.terminate();reject(Error('auth timeout'));},5000);
        ws.on('open', () => ws.send(JSON.stringify({jsonrpc:'2.0',id:'old-probe',method:'hello',params:{version:'0.1',token:'fixture-old'}})));
        ws.on('message', b => { const m=JSON.parse(b); clearTimeout(timer); ws.terminate(); resolve(m.error?.data?.code); });
        ws.on('error', reject);
      });
      assert.equal(await denied, 'unauthorized');
      assert.equal(c.health()[0].generation, 2);
      console.log(`T-OPS-token-rotate rotate_ms=${rotateMs} old_hello=unauthorized`);
    } else await pending;
  }
  await sleep(60);
  const last = call(); await until(() => c.health()[0].pending === 1);
  await publish([]);
  await until(() => c.health()[0]?.draining === true);
  await writeFile(join(root, 'drain-release'), 'release');
  await last; await until(() => !c.health().length);
  await publish([row]); await d.poll(); await until(() => c.routes.size === 1);
  assert.equal(c.health()[0].generation, 3); await call();
  const fresh = (await readFile(next,'utf8')).trim();
  assert.ok(!JSON.stringify(logs).includes(fresh)); assert.ok(!JSON.stringify(logs).includes('fixture-old'));
  console.log(`T-CONN-discovery add_ms=${addMs} adapter_results=23 cancelled=0 log_token_matches=0`);
} finally { d.stop(); c.stop(); }
