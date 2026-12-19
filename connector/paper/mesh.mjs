// Owned disposable Paper proof for membership + bearer rotation. No model calls.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import WebSocket from 'ws';
import { createServer } from 'node:net';
async function freePort() {
  const s = createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const p = String(s.address().port); await new Promise(r => s.close(r)); return p;
}
import { Connector } from '../index.mjs';
import { MeshDiscovery } from '../mesh.mjs';
import { credentialCommand } from '../credentials.mjs';
import { readSecret } from '../mesh.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
import { command, until, sleep } from '../../driver/conformance/fixture.mjs';
import { FaultProxy } from '../../driver/src/faultproxy.mjs';
const exec = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const state = mkdtempSync(resolve(tmpdir(), 'connector-mesh-'));
const out = resolve(process.env.CRAFTMAX_MESH_OUT ?? `${state}/evidence`);
mkdirSync(out, { recursive: true });
const env = { ...process.env, BIND: '127.0.0.1', CRAFTMAX_STATE: `${state}/server`, SERVER_NAME: 'mesh-paper',
  MC_PORT: await freePort(), RCON_PORT: await freePort(), ADAPTER_PORT: await freePort(), PAPER_XMX: '1G', JAVA_TOOL_OPTIONS: '-XX:ActiveProcessorCount=2' };
const source = `${state}/servers.json`, active = `${state}/active`, next = `${state}/next`;
const ring = `${env.CRAFTMAX_STATE}/adapter.token`;
// Optional qualification mode consumes externally generated disposable canaries.
// Ordinary mesh behavior is unchanged; values/paths never enter the receipt.
const qualifyOld = process.env.CRAFTMAX_MESH_OLD;
const qualifyNew = process.env.CRAFTMAX_MESH_NEW;
if (Boolean(qualifyOld) !== Boolean(qualifyNew)) throw Error('both canary files required');
const startedMs = Date.now();
const sha256 = p => `sha256:${hash(p)}`;
const stamp = () => ({ at: new Date().toISOString(), ms: performance.timeOrigin + performance.now() });
const record = (kind, data) => appendFileSync(`${out}/events.jsonl`, JSON.stringify({ ...stamp(), kind, ...data }) + '\n');
const audit = () => readFileSync(`${env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
let c, d, proxy, r, o, heldId;
const wire = [], actions = [];
const server = verb => exec('bash', ['demo/server.sh', verb], { cwd: root, env, timeout: 300000 });
const publish = rows => writeFileSync(source, JSON.stringify({ version: 1, servers: rows }));
async function act(body, op, args = {}) {
  await sleep(120);
  const value = await c.act(op, body, args);
  assert.equal(value.source, 'adapter'); assert.equal(value.result.status, 'done');
  actions.push(value); record('outcome', value); return value;
}
async function observe(line) {
  const response = await r.run(line); record('world', { line, response });
  assert.match(response, /Test passed/);
}
async function deniedOld(url, token) {
  const ws = new WebSocket(url);
  try {
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { ws.terminate(); reject(Error('old-token probe timeout')); }, 5000);
      ws.on('open', () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'old-probe', method: 'hello', params: { version: '0.1', token } })));
      ws.on('message', raw => { clearTimeout(timer); resolve(JSON.parse(raw)); });
      ws.on('error', e => { clearTimeout(timer); reject(e); });
    });
    assert.equal(result.error?.data?.code, 'unauthorized');
  } finally { ws.terminate(); }
}
try {
  record('provenance', { revision: (await exec('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim(),
    node: process.version, adapterJarSha256: hash(`${root}/adapter/build/libs/craftmax-adapter.jar`),
    sourceHashes: Object.fromEntries(['connector/index.mjs','connector/mesh.mjs','connector/credentials.mjs','connector/paper/mesh.mjs'].map(p => [p,hash(`${root}/${p}`)])) });
  if (qualifyOld) {
    mkdirSync(env.CRAFTMAX_STATE, { recursive: true, mode: 0o700 });
    const old = await readSecret(qualifyOld), fresh = await readSecret(qualifyNew);
    assert.notEqual(old, fresh);
    writeFileSync(ring, `${old}\n`, { mode: 0o600 });
  }
  await server('up');
  r = await Rcon.connect({ host: '127.0.0.1', port: Number(env.RCON_PORT), password: readFileSync(`${env.CRAFTMAX_STATE}/rcon.secret`, 'utf8').trim() });
  o = await joinOwner({ host: '127.0.0.1', port: Number(env.MC_PORT), username: 'MeshOwner' });
  await r.run('gamemode creative MeshOwner');
  await r.run('fill 0 77 0 8 77 8 stone'); await r.run('fill 0 78 0 8 82 8 air');
  const moved = new Promise((res, rej) => {
    const timer = setTimeout(() => rej(Error('teleport ACK timeout')),5000);
    o.bot.once('forcedMove', () => { clearTimeout(timer); res(); });
  });
  await r.run('tp MeshOwner 0.0 78.0 0.0'); await moved;
  await command(o, '/helper claim', 'claimed'); await command(o, '/helper spawn Pip', 'spawned');
  const entity = await until(() => o.entities('allay').find(e => o.customName(e) === '[AI] Pip'));
  const uuid = entity.uuid;
  await r.run(`item replace entity ${uuid} weapon.mainhand with minecraft:dirt 2`);
  proxy = await new FaultProxy({ upstream: `ws://127.0.0.1:${env.ADAPTER_PORT}` }).start();
  const old = readFileSync(ring, 'utf8').trim(); writeFileSync(active, `${old}\n`, { mode: 0o600 });
  const row = { id: 'mesh-paper', url: proxy.url, tokenFile: 'active' };
  publish([]);
  c = new Connector({ servers: [], log: e => { wire.push(e); record('wire',e); } });
  c.on('status', e => record('status', e));
  d = new MeshDiscovery(c, { source, secretRoot: state, pollMs: 50, onError: e => record('discovery-error',e) });
  c.start(); await d.start();
  const added = performance.now(); publish([row]);
  const body = await until(() => [...c.routes.keys()][0], 30000);
  await act(body, 'mc.query', { what: 'inventory' });
  const addMs = performance.now() - added; assert.ok(addMs < 30000);
  // Mix real query results with a physically applied place whose receipt is held.
  for (let i=0; i<10; i++) await act(body, 'mc.query', { what: 'inventory' });
  proxy.rules = [{ direction: 'down', action: 'hold', key: 'rotation', match: m => typeof m.id === 'string' && m.id === heldId }];
  await sleep(120);
  const placed = c.act('mc.place',body,{x:3,y:78,z:0,block:'minecraft:dirt'});
  heldId = wire.filter(w => w.direction === 'to_adapter' && w.message.method === 'mc.place').at(-1).message.id;
  await until(() => audit().some(a => a.id === heldId && a.result?.code === 'placed'));
  assert.equal(c.health()[0].pending,1);
  if (qualifyNew) writeFileSync(next, `${await readSecret(qualifyNew)}\n`, { mode: 0o600 });
  else await credentialCommand('issue',[next]);
  await credentialCommand('overlap',[ring,next]);
  const rotated = performance.now();
  await credentialCommand('activate',[next,active]);
  await until(() => c.health()[0]?.rotating === true);
  assert.equal(c.health()[0].rotating,true);
  assert.equal(c.health()[0].draining,false);
  assert.ok(c.routes.has(body), 'long receipts must not disable a healthy helper');
  assert.equal(c.health()[0].pending,1, 'rotation must keep the applied receipt');
  proxy.release('rotation');
  const placement = await placed; assert.equal(placement.source,'adapter'); assert.equal(placement.result.code,'placed');
  actions.push(placement); record('outcome',placement);
  await until(() => c.health()[0]?.generation === 2 && c.routes.has(body),10000);
  await act(body,'mc.query',{what:'inventory'});
  const rotateMs = performance.now() - rotated; assert.ok(rotateMs < 10000);
  await credentialCommand('revoke',[next,ring]);
  await deniedOld(`ws://127.0.0.1:${env.ADAPTER_PORT}`,old);
  assert.equal(c.health()[0].generation,2);
  for(let i=0;i<10;i++) await act(body,'mc.query',{what:'inventory'});
  // Independent owner/server views of the placement; this was not a fake handler.
  await observe('execute if block 3 78 0 minecraft:dirt');
  await until(() => o.blockAt(3,78,0) === 'dirt');
  await observe(`execute if data entity ${uuid} equipment.mainhand{id:"minecraft:dirt",count:1}`);
  await until(() => o.entityByUuid(uuid)?.equipment?.[0]?.count === 1);
  record('client', { phase: 'rotation', uuid, block: o.blockAt(3,78,0), handCount: o.entityByUuid(uuid).equipment[0].count });
  // Removal also preserves an actual in-flight mutation result.
  proxy.rules = [{direction:'down',action:'hold',key:'removal',match:m=>m.id===heldId}];
  await sleep(120);
  const removed = c.act('mc.place',body,{x:2,y:78,z:2,block:'minecraft:dirt'});
  heldId = wire.filter(w=>w.direction==='to_adapter' && w.message.method==='mc.place').at(-1).message.id;
  await until(() => audit().some(a=>a.id===heldId && a.result?.code==='placed'));
  publish([]);
  await until(() => c.health()[0]?.draining === true);
  assert.equal(c.health()[0].draining,true);
  proxy.release('removal');
  const removal = await removed; assert.equal(removal.source,'adapter'); assert.equal(removal.result.code,'placed');
  actions.push(removal); record('outcome',removal);
  await until(() => c.health().length===0);
  await observe('execute if block 2 78 2 minecraft:dirt');
  await until(() => o.blockAt(2,78,2)==='dirt');
  await observe(`execute unless data entity ${uuid} equipment.mainhand.id`);
  await until(() => o.entityByUuid(uuid) && !o.entityByUuid(uuid).equipment?.[0]);
  record('client', { phase: 'removal', uuid, block: o.blockAt(2,78,2), hand: o.entityByUuid(uuid).equipment[0] ?? null });
  const rows = audit();
  assert.equal(new Set(actions.map(a=>a.id)).size,actions.length);
  for(const a of actions) {
    assert.equal(rows.filter(r=>r.id===a.id).length,1);
    assert.equal(wire.filter(w=>w.direction==='to_adapter' && w.message.id===a.id).length,1);
  }
  const fresh=readFileSync(next,'utf8').trim();
  // Build artifact/log scan, NOT an image scan (runtime image belongs to #46).
  for(const p of [`${out}/events.jsonl`,`${env.CRAFTMAX_STATE}/paper.log`,`${env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`]) {
    const bytes=readFileSync(p); assert.ok(!bytes.includes(old)); assert.ok(!bytes.includes(fresh));
  }
  writeFileSync(`${out}/actions.jsonl`,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const summary={...stamp(),status:'passed',helpers:1,servers:1,addMs,rotateMs,adapterResults:actions.length,
    uniqueActionIds:new Set(actions.map(a=>a.id)).size,cancelled:0,mutations:2,oldTokenRefused:true,logTokenMatches:0,
    imageScan:'not-run: runtime image not built by this item'};
  writeFileSync(`${out}/summary.json`,JSON.stringify(summary,null,2)+'\n'); console.log(JSON.stringify(summary,null,2));
} catch(error) { record('failure',{error:error.stack}); console.error(error); process.exitCode=1; }
finally {
  d?.stop(); c?.stop(); o?.quit(); r?.close(); await proxy?.close();
  try { await server('down'); } catch(e) { console.error(e); process.exitCode=1; }
  try {
    copyFileSync(`${env.CRAFTMAX_STATE}/paper.log`,`${out}/paper.log`);
    if (qualifyOld && !process.exitCode) {
      const files = ['events.jsonl', 'actions.jsonl', 'paper.log', 'summary.json'];
      const sources = ['connector/index.mjs', 'connector/mesh.mjs', 'connector/credentials.mjs',
        'connector/paper/mesh.mjs', 'connector/paper/verify-mesh.mjs'];
      const values = await Promise.all([qualifyOld, qualifyNew].map(readSecret));
      const receipt = { schema: 1, kind: 'owned-paper-mesh', status: 'passed', startedMs, finishedMs: Date.now(),
        canarySha256: values.map(v => `sha256:${createHash('sha256').update(v).digest('hex')}`),
        files: Object.fromEntries(files.map(p => [p, sha256(`${out}/${p}`)])),
        sourceSha256: Object.fromEntries(sources.map(p => [p, sha256(`${root}/${p}`)])) };
      writeFileSync(`${out}/qualification.json`, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    }
  } catch { process.exitCode = 1; }
  console.log(`Raw evidence: ${out}`);
}
