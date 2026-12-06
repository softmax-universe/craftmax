// A narrow build-recovery slice, NOT the full T-MIND-resume fault matrix.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {fixture,connector,until,rcon,owner} from '../../driver/conformance/fixture.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {blockViews,handViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
const enabled=process.env.CRAFTMAX_BUILD_RESUME_PAPER==='1';
const source={x:-6,y:78,z:7},block='minecraft:oak_planks';
const params={source,shape:'floor',origin:{x:0,y:78,z:0},size:{width:4,depth:2},block};
const clone=v=>JSON.parse(JSON.stringify(v));
for(const scenario of ['uninterrupted','drop-take','drop-place','restart-place'])test(`build recovery Paper: ${scenario}`,{skip:!enabled,timeout:180000},async t=>{
 const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??new URL('../../driver/conformance/config.demo.json',import.meta.url),'utf8'));
 const ep=endpointConfig(config),proxy=await new FaultProxy({upstream:ep.url,tls:ep.tls}).start();
 t.after(()=>proxy.close());
 const f=await fixture(t,{url:proxy.url});
 await f.r.run('gamerule doMobSpawning false');await f.r.run('tp Owner -6 78 -6');
 await f.r.run(`setblock ${xyz(source)} chest`);
 await f.r.run(`data merge block ${xyz(source)} {Items:[{Slot:0b,id:"${block}",count:12}]}`);
 await blockViews(f,source,'minecraft:chest');
 let memory=initialMemory(f.body),queue=[],interrupted=false,calls=0;
 const placements=[],ids=new Set();
 const feed=e=>{const out=step(e,memory);memory=out.memory;queue.push(...out.actions);};
 const event=(kind,payload)=>feed({kind,body:f.body,payload});
 // The fixture owns the known unchanged claim. Production hosts must provide an
 // authoritative owner/world/claim revision, not infer it from these literals.
 event('build.context',{createdAtMs:100,claimRevision:'disposable-owner-claim-v1'});
 event('job.start',{id:`resume-${scenario}`,kind:'build',params});
 while(queue.length) {
  const a=queue.shift();assert.ok(++calls<=250,'bounded actual build');
  assert.ok(!ids.has(a.correlation_id));ids.add(a.correlation_id);
  assert.ok(a.kind.startsWith('mc.'),'no model/provider or operator helper actions');
  if(a.kind==='mc.place')placements.push(xyz(a.payload));
  const fault=!interrupted && scenario!=='uninterrupted' && a.kind===(scenario==='drop-take'?'mc.take':'mc.place');
  if(fault) {
   // Drop the actual committed terminal frame. No synthetic result and no retry.
   proxy.rules.push({direction:'down',id:a.correlation_id,action:'drop'});
   await assert.rejects(f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10}),/closed/);
   assert.equal(proxy.events.filter(e=>e.action==='drop').length,1);
   const saved=clone(memory);queue=[];interrupted=true;
   event('transport.disconnected',{});memory=saved; // restored pre-result checkpoint
   proxy.rules=[];
   if(scenario==='restart-place') {
    // Await the old owner socket before asynchronous server control; a sync
    // spawn would starve its keepalive/close callbacks during Paper startup.
    const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;
    f.c.close();f.r.close();
    for(const cmd of ['down','up'])await promisify(execFile)('bash',['demo/server.sh',cmd],{timeout:120000,env:process.env});
    f.r=await rcon();f.o=await owner();f.c=await connector();
    f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
   } else f.c=await connector({url:proxy.url});
   const appeared=await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
   assert.equal(appeared.params.body,f.body,'stable helper identity');
   event('body.appeared',{session:`recovered-${scenario}`,nowMs:200,maxAgeMs:1000,claimRevision:'disposable-owner-claim-v1'});
   assert.deepEqual(queue.map(a=>a.kind),['mc.stop']);
   continue;
  }
  const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});
  assert.equal(response.result?.status,'done',JSON.stringify(response));
  feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
 }
 assert.equal(memory.job.status,'done',JSON.stringify(memory.job));
 assert.equal(interrupted,scenario!=='uninterrupted');
 assert.equal(placements.length,8);assert.equal(new Set(placements).size,8,'no duplicate block attempts');
 assert.equal(memory.job.completed.length,8);
 // Independent owner block packets and RCON include a one-cell halo + floor.
 for(let x=-1;x<=4;x++)for(let z=-1;z<=2;z++)for(const y of [77,78])
  await blockViews(f,{x,y,z},y===77?'minecraft:stone':x>=0&&x<4&&z>=0&&z<2?block:'minecraft:air');
 await handViews(f,null);
 const inventory=await f.c.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(inventory.result.evidence.inventory,[]);
 const slots=[];
 for(let slot=0;slot<27;slot++){
  const text=await f.r.run(`data get block ${xyz(source)} Items[{Slot:${slot}b}]`);
  if(/Found no elements|No elements/.test(text))continue;
  const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);
  assert.equal(item,block);assert.ok(count>0);slots.push({item,count});
 }
 assert.equal(slots.reduce((n,s)=>n+s.count,0),4,'12 initial = 8 placed + 4 stored');
 const bot=f.o.bot,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try {const {once}=await import('node:events');await Promise.all([once(bot,'forcedMove',{signal:controller.signal}),f.r.run(`tp Owner ${source.x} 78 ${source.z-2}`)]);}finally{clearTimeout(timer);controller.abort();}
 const Vec=bot.entity.position.constructor,win=await bot.openContainer(bot.blockAt(new Vec(source.x,source.y,source.z)));
 try {await until(()=>win.containerItems().reduce((n,s)=>n+s.count,0)===4);assert.ok(win.containerItems().every(s=>s.name==='oak_planks'));}finally{await win.close();}
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
 assert.deepEqual(f.c.violations,[]);
 t.diagnostic(`${scenario}: eight unique placements; 8 world + 4 chest + 0 hand/drops = 12; owner/RCON agree; verified=${memory.job.completed.length}, observed_skips=${memory.job.skipped}; not full #56 acceptance`);
});
