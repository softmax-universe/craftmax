import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Connector } from '../src/client.mjs';
import { MeshRoutes } from '../src/mesh.mjs';
import { Rcon } from '../src/rcon.mjs';
import { joinOwner } from '../src/owner.mjs';
import { command, until, sleep } from './fixture.mjs';
import { once } from 'node:events';
async function ownerChest(f,p,expected) {
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
  try {await Promise.all([once(f.o.bot,'forcedMove',{signal:abort.signal}),f.r.run(`tp Owner ${p.x}.0 78.0 -2.0`)]);}
  finally {clearTimeout(timer);abort.abort();}
  const bot=f.o.bot;
  await until(()=>Math.abs(bot.entity.position.x-p.x)<0.1 && Math.abs(bot.entity.position.y-78)<0.1 && Math.abs(bot.entity.position.z+2)<0.1);
  const Vec=bot.entity.position.constructor;
  const block=await until(()=>{const b=bot.blockAt(new Vec(p.x,p.y,p.z));return b?.name==='chest'&&b;});
  const win=await bot.openContainer(block);
  try {await until(()=>JSON.stringify(win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})))===JSON.stringify(expected));}
  finally {await win.close();}
}

// A portable run supplies a two-server manifest. In this repository only, the
// default fixture starts its own disposable loopback mesh, not the caller's server.
async function mesh(t) {
  const f={connections:new Map(),rcons:{},routes:new MeshRoutes(),side:'a'};
  let stopOwned;
  // One hook owns reverse-order teardown, including startup failures. Stop
  // client traffic before terminating Paper/Velocity to avoid EPIPE races.
  t.after(async()=>{
    try {if(f.o&&!f.o.bot._client.ended){f.o.bot.chat('/helper dismiss');await sleep(200);}}
    finally {
      for(const c of f.connections.values())c.close();
      await Promise.all([...f.connections.values()].map(c=>c.whenClosed({timeoutMs:2000}).catch(()=>{})));
      if(f.o&&!f.o.bot._client.ended) {
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),2000);
        const ended=once(f.o.bot,'end',{signal:abort.signal}).catch(()=>{});
        f.o.quit();await ended;clearTimeout(timer);abort.abort();
      }
      for(const r of Object.values(f.rcons))r.close();
      stopOwned?.();
    }
  });
  let manifest=process.env.CRAFTMAX_MESH_MANIFEST;
  if (!manifest) {
    const state=mkdtempSync(join(tmpdir(),'craftmax-border-'));
    const root=new URL('../../',import.meta.url).pathname;
    const env={...process.env,CRAFTMAX_STATE:state,CRAFTMAX_MESH_STATE:state,MESH_BASE_PORT:process.env.BORDER_BASE_PORT??'27665',BIND:'127.0.0.1'};
    stopOwned=()=>{
      const r=spawnSync('bash',['demo/server.sh','down','--mesh'],{cwd:root,env,encoding:'utf8',timeout:100000});
      assert.equal(r.status,0,r.stderr);
    };
    const r=spawnSync('bash',['demo/server.sh','up','--mesh'],{cwd:root,env,encoding:'utf8',timeout:540000});
    assert.equal(r.status,0,`mesh startup: ${r.stdout}\n${r.stderr}`);
    manifest=join(state,'mesh.json');
  }
  const cfg=JSON.parse(readFileSync(manifest,'utf8'));
  for (const side of ['a','b']) {
    const s=cfg[side];
    assert.equal(s.host,'127.0.0.1','reference manifest must be loopback');
    const r=await Rcon.connect({host:s.host,port:s.rcon,password:readFileSync(s.rcon_password_file,'utf8').trim()});
    f.rcons[side]=r;
    const c=new Connector({url:`ws://${s.host}:${s.adapter}`,token:readFileSync(s.token_file,'utf8').trim(),pace:true});
    f.connections.set(`demo-${side}`,c);
    await c.connect(); assert.equal(c.hello.server,`demo-${side}`);
    await r.run('gamerule doMobSpawning false');
    await r.run('forceload add -16 -16 16 16');
    // Collision boxes straddle x=0 before their centres cross. Both reference
    // worlds need the whole small test claim loaded, including the peer half.
    for (const x of [-8,8]) for (const z of [-4,4])
      await until(async()=>/Test passed/.test(await r.run(`execute if loaded ${x} 79 ${z}`)));
    for (const line of ['fill -8 77 -4 8 77 4 stone','fill -8 78 -4 8 85 4 air'])
      assert.match(await r.run(line),/Successfully|No blocks were filled/);
  }
  f.o=await joinOwner({host:cfg.proxy.host,port:cfg.proxy.port});
  await f.rcons.a.run('gamemode creative Owner');await f.rcons.a.run('tp Owner 0 78 0');
  await command(f.o,'/helper claim','claimed');
  await f.rcons.a.run('tp Owner -6 78 0');
  await command(f.o,'/helper spawn Pip','spawned');
  f.c=f.connections.get('demo-a');
  const appeared=await f.c.next(m=>m.method==='body.appeared');
  f.body=appeared.params.body;f.identity=appeared.params.data;
  assert.equal(f.identity.capabilities.handoff,true);f.routes.observe('demo-a',appeared);
  await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)==='[AI] Pip'));
  return f;
}
async function inventory(f) {
  const r=await f.routes.act(f.connections,'mc.query',f.body,{what:'inventory'});
  assert.equal(r.result.status,'done');return r.result.evidence.inventory;
}
async function move(f,x) {
  const r=await f.routes.act(f.connections,'mc.goto',f.body,{x,y:79,z:0,r:1});
  assert.equal(r.result.status,'done',JSON.stringify(r));return r;
}
async function chestCount(r,x) {
  const text=await r.run(`data get block ${x} 78 0 Items[{Slot:0b}]`);
  if (/Found no elements|No elements/.test(text)) return 0;
  assert.match(text,/minecraft:dirt/);return Number(text.match(/count: (\d+)/)?.[1]);
}
async function countAllays(r) {
  const text=await r.run('execute if entity @e[type=allay]');
  return /Test failed/.test(text)?0:Number(text.match(/count: (\d+)/)?.[1]??1);
}
async function conserve(f,total=16) {
  const held=await inventory(f), a=await chestCount(f.rcons.a,-4), b=await chestCount(f.rcons.b,4);
  assert.equal(a+b+held.reduce((n,s)=>n+s.count,0),total);
  for(const side of ['a','b']){
    assert.match(await f.rcons[side].run('execute if entity @e[type=item]'),/Test failed/);
    assert.equal(await countAllays(f.rcons[side]),side===f.side?1:0);
  }
  const entity=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)==='[AI] Pip'));
  await until(()=>{
    const item=f.o.entityByUuid(entity.uuid)?.equipment?.[0];
    return held.length ? item?.name==='dirt' && item.count===held[0].count : !item;
  });
  const server=await f.rcons[f.side].run(`data get entity ${entity.uuid} equipment.mainhand`);
  if(held.length){assert.match(server,/minecraft:dirt/);assert.match(server,new RegExp(`count: ${held[0].count}(?:[, }])`));}
  else assert.match(server,/\{\}|air|Found no elements/);
  for(const c of f.connections.values())assert.deepEqual(c.violations,[]);
  return {a,b,held};
}
async function cross(f,target) {
  const source=f.side, old=f.connections.get(`demo-${source}`), next=f.connections.get(`demo-${target}`);
  const before=await inventory(f);
  const response=await f.routes.act(f.connections,'mc.goto',f.body,{x:target==='b'?4:-4,y:79,z:0,r:1},{id:`border-${source}-${++f.crossings}`,deadline_s:15});
  assert.equal(response.result.status,'cancelled');assert.equal(response.result.code,'crossing');
  const departed=await old.next(m=>m.method==='body.departed'&&m.params.body===f.body);
  assert.equal(departed.params.data.server,`demo-${target}`);f.routes.observe(`demo-${source}`,departed);
  const arrived=await next.next(m=>m.method==='body.arrived'&&m.params.body===f.body);
  assert.equal(arrived.params.data.server,`demo-${target}`);
  f.routes.observe(`demo-${target}`,arrived);
  const appeared=await next.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
  for(const key of ['name','kind'])assert.deepEqual(appeared.params.data[key],f.identity[key]);
  for(const key of ['player','data_class','away_work'])assert.deepEqual(appeared.params.data.owner[key],f.identity.owner[key]);
  assert.equal(appeared.params.data.owner.online,false,'owner has not followed the helper to this server yet');
  const stale=await old.act('mc.query',f.body,{what:'inventory'});
  assert.equal(stale.result.status,'rejected');assert.equal(stale.result.code,'not_here');
  const staleWrite=await old.act('mc.store',f.body,{x:source==='a'?-4:4,y:78,z:0,item:'minecraft:dirt',count:8});
  assert.equal(staleWrite.result.code,'not_here');
  // Replayed old crossing is a stored terminal, not a second transfer.
  const replay=await old.act('mc.goto',f.body,{x:target==='b'?4:-4,y:79,z:0,r:1},{id:`border-${source}-${f.crossings}`,deadline_s:15});
  assert.deepEqual(replay.result,response.result);
  const absent=await f.routes.act(f.connections,'mc.query',f.body,{what:'inventory'});
  assert.equal(absent.result.code,'owner_away','default off prevents dispatch before the owner follows');
  // The same vanilla player connection goes through Velocity, not a second login.
  // Mineflayer delays its first post-respawn position acknowledgement. Await
  // THAT forcedMove before a new teleport, or its delayed old position can
  // overwrite the new server position and invalidate container observations.
  const switched=new AbortController(),switchTimer=setTimeout(()=>switched.abort(),15000);
  try {
    const ready=once(f.o.bot,'forcedMove',{signal:switched.signal});
    f.o.bot.chat(`/server ${target}`);
    await ready;
    // Velocity's configuration/login transfer does not emit Mineflayer's
    // death/respawn path. Re-acknowledge client readiness just as a vanilla
    // 1.21.8 client does; health.js otherwise sends player_loaded only once.
    if (f.o.bot.supportFeature('sendsPlayerLoadedPacket')) f.o.bot._client.write('player_loaded',{});
    await until(async()=>/Owner/.test(await f.rcons[target].run('list')));
  } finally {clearTimeout(switchTimer);switched.abort();}
  await f.rcons[target].run('gamemode creative Owner');
  const teleported=new AbortController(),timer=setTimeout(()=>teleported.abort(),10000);
  try {await Promise.all([once(f.o.bot,'forcedMove',{signal:teleported.signal}),f.rcons[target].run(`tp Owner ${target==='b'?3:-3}.0 78.0 2.0`)]);}
  finally {clearTimeout(timer);teleported.abort();}
  await until(()=>Math.abs(f.o.bot.entity.position.x-(target==='b'?3:-3))<0.1 && Math.abs(f.o.bot.entity.position.z-2)<0.1);
  f.side=target;f.c=next;f.r=f.rcons[target];
  assert.deepEqual(await inventory(f),before,'handoff preserves exact held stack after owner return');
  await move(f,target==='b'?3:-3);
  await conserve(f);
  assert.equal(old.inbox.filter(m=>m.method==='body.departed'&&m.params.body===f.body).length,0);
}

test('T-CONF-border: real two-Paper/Velocity four-crossing haul', {timeout:720000}, async t=>{
  const f=await mesh(t);f.crossings=0;
  for(const [side,x,n] of [['a',-4,16],['b',4,0]]){
    await f.rcons[side].run(`setblock ${x} 78 0 chest`);
    await f.rcons[side].run(`data merge block ${x} 78 0 {Items:[${n?`{Slot:0b,id:"minecraft:dirt",count:${n}}`:''}]}`);
  }
  await t.test('initial inventory/containers/physical body conserve 16 dirt',async()=>{await conserve(f);});
  for(let trip=0;trip<2;trip++) {
    await move(f,-3);
    const take=await f.routes.act(f.connections,'mc.take',f.body,{x:-4,y:78,z:0,item:'minecraft:dirt',count:8});
    assert.equal(take.result.code,'taken');await conserve(f);
    await t.test(`crossing ${trip*2+1}: cancel, identity/hand preserved, stale action refused, fresh task succeeds`,async()=>{await cross(f,'b');});
    assert.equal(f.side,'b','crossing subtest must complete before haul continues');
    const store=await f.routes.act(f.connections,'mc.store',f.body,{x:4,y:78,z:0,item:'minecraft:dirt',count:8});
    assert.equal(store.result.code,'stored');await conserve(f);
    await ownerChest(f,{x:4,y:78,z:0},[{slot:0,item:'minecraft:dirt',count:(trip+1)*8}]);
    await t.test(`crossing ${trip*2+2}: return with empty hand and no duplicate inventory`,async()=>{await cross(f,'a');});
    assert.equal(f.side,'a','return subtest must complete before haul continues');
  }
  await t.test('haul completes with 16 delivered, four crossings, no drops/duplicate bodies',async()=>{
    assert.equal(f.crossings,4);assert.deepEqual(await conserve(f),{a:0,b:16,held:[]});
    assert.equal(f.o.lastError,null);
    await ownerChest(f,{x:-4,y:78,z:0},[]);
  });
  t.diagnostic('4 crossings; 16/16 dirt delivered; ID/name/owner/held stack preserved; stale server not_here; 0 dropped items');
});
