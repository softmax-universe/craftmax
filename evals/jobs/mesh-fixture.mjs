// Disposable loopback-only Paper/Velocity fixture; no helper mutation via RCON.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
// Match the landed basement-owner fixture: reducer output passes OwnerReplyGate;
// this fixture-only transport leaves adapter moderation observable independently.
import { Connector } from '../../driver/test-support/fixture-client.mjs';
import { MeshRoutes } from '../../driver/src/mesh.mjs';
import { Rcon } from '../../driver/src/rcon.mjs';
import { joinOwner } from '../../driver/src/owner.mjs';
import { command, until, sleep } from '../../driver/conformance/fixture.mjs';
import { once } from 'node:events';
export async function ownedMesh(t,{kind='golem',start='a',terrainCells}={}) {
  assert.ok(['a','b'].includes(start));
  const f={connections:new Map(),rcons:{},routes:new MeshRoutes(),side:'a',observers:[]};
  let stopOwned;
  // One hook owns reverse-order teardown, including startup failures. Stop
  // client traffic before terminating Paper/Velocity to avoid EPIPE races.
  t.after(async()=>{
    try {if(f.o&&!f.o.bot._client.ended){f.o.bot.chat('/helper dismiss');await sleep(200);}}
    finally {
      for(const c of f.connections.values())c.close();
      await Promise.all([...f.connections.values()].map(c=>c.whenClosed({timeoutMs:2000}).catch(()=>{})));
      for(const o of [f.o,...f.observers].filter(Boolean))if(!o.bot._client.ended) {
        const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),2000);
        const ended=once(o.bot,'end',{signal:abort.signal}).catch(()=>{});
        o.quit();await ended;clearTimeout(timer);abort.abort();
      }
      for(const r of Object.values(f.rcons))r.close();
      stopOwned?.();
    }
  });
  let manifest=process.env.CRAFTMAX_MESH_MANIFEST;
  assert.ok(!terrainCells || !manifest,'terrain proof must own fresh single-use servers');
  if (!manifest) {
    const state=mkdtempSync(join(tmpdir(),'craftmax-border-'));
    const root=new URL('../../',import.meta.url).pathname;
    const env={...process.env,CRAFTMAX_STATE:state,CRAFTMAX_MESH_STATE:state,MESH_BASE_PORT:process.env.BORDER_BASE_PORT??'48665',BIND:'127.0.0.1'};
    if(terrainCells){
      f.terrainFile=join(state,'terrain.json');
      writeFileSync(f.terrainFile,JSON.stringify({version:1,fixture:randomUUID(),servers:['demo-a','demo-b'],cells:terrainCells.map(p=>[p.x,p.y,p.z]),poison:false,started:{'demo-a':false,'demo-b':false},ack:{'demo-a':0,'demo-b':0},rows:[]}),{mode:0o600});
      env.CRAFTMAX_FIXTURE_TERRAIN=f.terrainFile;
    }
    stopOwned=()=>{
      const r=spawnSync('bash',['demo/server.sh','down','--mesh'],{cwd:root,env,encoding:'utf8',timeout:100000});
      assert.equal(r.status,0,r.stderr);
    };
    const r=spawnSync('bash',['demo/server.sh','up','--mesh'],{cwd:root,env,encoding:'utf8',timeout:540000});
    assert.equal(r.status,0,`mesh startup: ${r.stdout}\n${r.stderr}`);
    manifest=join(state,'mesh.json');
  }
  const cfg=JSON.parse(readFileSync(manifest,'utf8'));
  f.cfg=cfg;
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
  if(start==='b')await transferOwner(f,'b');
  const source=f.rcons[start];
  await source.run('gamemode creative Owner');await source.run(`tp Owner ${start==='b'?2:0} 78 0`);
  await command(f.o,'/helper claim','claimed');
  await source.run(`tp Owner ${start==='b'?4:-6} 78 0`);
  await command(f.o,`/helper spawn Pip ${kind}`,'spawned');
  f.side=start;f.r=source;f.c=f.connections.get(`demo-${start}`);
  const appeared=await f.c.next(m=>m.method==='body.appeared');
  f.body=appeared.params.body;f.identity=appeared.params.data;
  assert.equal(f.identity.capabilities.handoff,true);f.routes.observe(`demo-${start}`,appeared);
  await until(()=>f.o.entities(kind==='golem'?'iron_golem':'allay').find(e=>f.o.customName(e)==='[AI] Pip'));
  f.cfg=cfg;return f;
}
export async function transferOwner(f,target) {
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
  f.side=target;f.c=f.connections.get(`demo-${target}`);f.r=f.rcons[target];
}
