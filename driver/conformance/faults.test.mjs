import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { FaultProxy } from '../src/faultproxy.mjs';
import { endpointConfig } from '../src/client.mjs';
import { fixture, connector, until, serverPos, agree, distance } from './fixture.mjs';
import { setBlock, blockViews, setHand, inventory, running, result } from './blocks-fixture.mjs';

const config = JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json', import.meta.url), 'utf8'));
const logPath = (process.env.CRAFTMAX_ACTION_LOG ?? (process.env.CRAFTMAX_STATE ? `${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl` : null) ?? config.action_log ?? '~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl').replace(/^~(?=\/)/, homedir());
const rows = () => readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const target = {x:4,y:78,z:0};
async function setup(t) {
  const ep = endpointConfig(config);
  const proxy = await new FaultProxy({upstream:ep.url, tls:ep.tls}).start();
  // Registered before fixture cleanup: close only the test-owned proxy.
  t.after(() => proxy.close());
  const f = await fixture(t, {url:proxy.url});
  f.proxy = proxy; f.baseline = rows().length;
  return f;
}
async function audit(f, id, expected) {
  const selected = () => rows().slice(f.baseline).filter(r => (r.id ?? r.action?.id) === id && r.result);
  await until(() => selected().length > 0);
  assert.equal(selected().length, 1, 'exactly one authoritative terminal audit row');
  assert.equal(selected()[0].result.status, expected);
  return selected()[0].result;
}
function send(f, id, method, args, deadline_s=20) {
  f.c.ops.set(id, method);
  f.c.sendRaw({jsonrpc:'2.0',id,method,params:{body:f.body,deadline_s,args}});
}

test('T-FAULT-dup: proxy duplicates mc.place but one block and one item change, one audit result', async t => {
  const f = await setup(t), id = 'fault-place';
  await setHand(f, 'minecraft:dirt', 2);
  f.proxy.rules.push({method:'mc.place', action:'duplicate', copies:2});
  const first = await f.c.act('mc.place', f.body, {...target,block:'minecraft:dirt'}, {id});
  // In-flight duplicates are coalesced; completed-ID replay must be identical.
  const second = await f.c.act('mc.place', f.body, {...target,block:'minecraft:dirt'}, {id});
  assert.deepEqual(second, first); result(first,'done','placed');
  await blockViews(f,target,'minecraft:dirt');
  await inventory(f,[{item:'minecraft:dirt',count:1}]);
  assert.deepEqual(await audit(f,id,'done'), first.result);
  assert.equal(first.result.evidence.changed.length,1);
  assert.equal(f.proxy.events.filter(e=>e.action==='duplicate').length,1);
});

test('T-FAULT-drop: drop a running dig, reconcile world and inventory on a fresh session without replay', async t => {
  const f = await setup(t), id = 'fault-drop-dig';
  await setBlock(f,target,'minecraft:stone');
  send(f,id,'mc.dig',{...target,expectedBlock:'minecraft:stone'});
  await running(f,id);
  f.proxy.rules.push({direction:'up',method:'mc.query',action:'drop'});
  await assert.rejects(f.c.act('mc.query',f.body,{what:'inventory'}),/closed/);
  const terminal = await audit(f,id,'cancelled');
  assert.equal(terminal.code,'disconnected');
  f.proxy.rules = [];
  f.c = await connector({url:f.proxy.url});
  await blockViews(f,target,'minecraft:stone');
  assert.equal((await inventory(f,[])).task,null);
  await assert.rejects(f.c.next(m=>m.id===id,{timeoutMs:200}),/no matching message/);
  assert.equal(f.proxy.events.filter(e=>e.action==='drop').length,1);
});

test('T-FAULT-slow: an actual timeout result held 70 seconds retains authoritative progress and is not fabricated', {timeout:90000}, async t => {
  const f = await setup(t), id = 'fault-slow', initial = await serverPos(f);
  f.proxy.rules.push({direction:'down',id,action:'delay',ms:70000});
  const started = Date.now();
  const pending = f.c.act('mc.goto',f.body,{x:22,y:100,z:22},{id,deadline_s:1,timeoutMs:85000});
  const terminal = await audit(f,id,'timed_out');
  assert.equal(terminal.code,'deadline');
  assert.ok(distance(terminal.evidence.pos, initial)>0.5,'timeout contains real movement progress');
  assert.ok(!f.c.inbox.some(m=>m.id===id),'terminal result is held, not immediately forwarded');
  await agree(f,terminal.evidence.pos,1.75); // wire positions are block coordinates
  const stopped = await serverPos(f);
  const response = await pending;
  assert.ok(Date.now()-started>=70000,'hold must be real wall time, not a scaled clock');
  assert.deepEqual(response.result,terminal);
  await agree(f,stopped,0.15);
  assert.equal(f.proxy.events.filter(e=>e.action==='delay').length,1);
});

test('T-FAULT-reorder: swap two mc.state notifications without altering query truth or world', async t => {
  const f = await setup(t), at = await serverPos(f);
  // Distinct inventories make order observable, rather than swapping identical idle states.
  f.c.inbox = [];
  f.proxy.rules.push({direction:'down',method:'mc.state',action:'reorder',match:m=>m.params.body===f.body});
  result(await f.c.act('mc.query',f.body,{what:'inventory'},{id:'reorder-before'}),'done','queried');
  await audit(f,'reorder-before','done');
  await until(()=>f.proxy.events.length===1);
  await setHand(f,'minecraft:dirt',1);
  result(await f.c.act('mc.query',f.body,{what:'inventory'},{id:'reorder-after'}),'done','queried');
  await audit(f,'reorder-after','done');
  await until(()=>f.proxy.events.length===2);
  const a = await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body);
  const b = await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body);
  assert.ok(a.params.seq > b.params.seq, 'seq detects the deliberate notification inversion');
  assert.deepEqual(a.params.data.inventory,[{item:'minecraft:dirt',count:1}]);
  assert.deepEqual(b.params.data.inventory,[]);
  await inventory(f,[{item:'minecraft:dirt',count:1}]); await agree(f,at,0.15);
});

test('T-FAULT-killmid: held cancellation cannot let a running dig mutate after operator kill', async t => {
  const f = await setup(t), id = 'fault-killed-dig';
  t.after(async()=>{ const r=await import('./fixture.mjs').then(m=>m.rcon()); try {await r.run('helper release all');await r.run('helper release Pip');} finally {r.close();} });
  await setBlock(f,target,'minecraft:stone');
  send(f,id,'mc.dig',{...target,expectedBlock:'minecraft:stone'});
  await running(f,id);
  f.proxy.rules.push({direction:'down',id,action:'hold',key:'killed'});
  await f.r.run('helper kill Pip');
  const terminal = await audit(f,id,'cancelled'); assert.equal(terminal.code,'killed');
  await f.c.next(m=>m.method==='body.gone' && m.params.body===f.body);
  await blockViews(f,target,'minecraft:stone'); await inventoryKilled(f);
  f.proxy.release('killed');
  assert.deepEqual((await f.c.next(m=>m.id===id)).result,terminal);
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'}),'rejected','killed');
  await f.r.run('helper release Pip');
  await inventory(f,[]); await blockViews(f,target,'minecraft:stone');
});
async function inventoryKilled(f) {
  // A killed helper refuses mc.query: prove equipment directly on server and owner.
  const {handViews} = await import('./blocks-fixture.mjs'); await handViews(f,null);
}

test('T-FAULT-truncate: incomplete request frame cannot place or consume an item', async t => {
  const f=await setup(t), id='fault-truncated-place';
  await setHand(f,'minecraft:dirt',1);
  f.proxy.rules.push({method:'mc.place',action:'truncate',bytes:12});
  await assert.rejects(f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt'},{id}),/closed/);
  f.c=await connector({url:f.proxy.url});
  await blockViews(f,target,'minecraft:air'); await inventory(f,[{item:'minecraft:dirt',count:1}]);
  assert.equal(rows().slice(f.baseline).filter(r=>(r.id ?? r.action?.id)===id).length,0,'incomplete frame never admitted');
});
