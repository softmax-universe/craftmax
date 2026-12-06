// Narrow opt-in haul proof. JSON rollback is NOT a durable runtime SIGKILL.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {FaultProxy} from '../../driver/src/faultproxy.mjs';
import {endpointConfig} from '../../driver/src/client.mjs';
import {fixture,connector,until,rcon,owner} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {blockViews,handViews,xyz} from '../../driver/conformance/blocks-fixture.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
const enabled=process.env.CRAFTMAX_HAUL_RESUME_PAPER==='1';
const from={x:-6,y:78,z:0},to={x:6,y:78,z:0},dirt='minecraft:dirt',stone='minecraft:stone',glass='minecraft:glass';
const clone=v=>JSON.parse(JSON.stringify(v));
const totals=slots=>{const out={};for(const s of slots)out[s.item]=(out[s.item]??0)+s.count;return out;};
async function slots(f,p){const out=[];for(let slot=0;slot<27;slot++){
 const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);if(/Found no elements|No elements/.test(text))continue;
 const item=text.match(/id: "([^"]+)"/)?.[1],count=Number(text.match(/count: (\d+)/)?.[1]);assert.ok(item&&count,text);out.push({slot,item,count});
}return out;}
for(const scenario of ['uninterrupted','drop-take','drop-store','restart-store'])test(`haul recovery Paper: ${scenario}`,{skip:!enabled,timeout:180000},async t=>{
 const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??new URL('../../driver/conformance/config.demo.json',import.meta.url),'utf8'));
 const ep=endpointConfig(config),proxy=await new FaultProxy({upstream:ep.url,tls:ep.tls}).start();t.after(()=>proxy.close());
 const f=await fixture(t,{url:proxy.url});
 await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
 for(const [p,items] of [[from,[{item:dirt,count:64},{item:dirt,count:2},{item:stone,count:3}]],[to,[{item:dirt,count:5},{item:glass,count:7}]]]){
  await f.r.run(`setblock ${xyz(p)} chest`);await f.r.run(`data merge block ${xyz(p)} {Items:[${items.map((s,i)=>`{Slot:${i}b,id:"${s.item}",count:${s.count}}`).join(',')}]}`);await blockViews(f,p,'minecraft:chest');
 }
 let memory=initialMemory(f.body),queue=[],interrupted=false,calls=0;const transferred={taken:0,stored:0},ids=new Set();
 const feed=e=>{const input=clone(memory),out=step(e,input);assert.deepEqual(out,step(clone(e),clone(memory)));memory=out.memory;queue.push(...out.actions);};
 const event=(kind,payload={})=>feed({kind,body:f.body,payload});
 // The owned fixture supplies continuous exclusive access to two distinct single
 // chests. No player automation/container writer runs while this job is active.
 const binding={createdAtMs:100,claimRevision:'disposable-owner-claim-1',custodyRevision:'owned-two-single-chests-1'};
 event('haul.context',{...binding,session:'initial'});event('job.start',{id:`resume-${scenario}`,kind:'haul',params:{from,to,item:dirt,count:65}});
 while(queue.length){
  const a=queue.shift();assert.ok(++calls<=180);assert.ok(a.kind.startsWith('mc.'));assert.ok(!ids.has(a.correlation_id));ids.add(a.correlation_id);
  const fault=!interrupted&&scenario!=='uninterrupted'&&a.kind===(scenario==='drop-take'?'mc.take':'mc.store');
  if(fault){
   proxy.rules.push({direction:'down',id:a.correlation_id,action:'drop'});
   await assert.rejects(f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10}),/closed/);
   assert.equal(proxy.events.filter(e=>e.action==='drop').length,1);
   // Independently observe the committed count; reconciliation receives no
   // such fact, just its pre-result checkpoint and fresh ordinary queries.
   assert.equal(a.payload.count,64);
   assert.equal(totals(await slots(f,from))[dirt],2);
   assert.equal(totals(await slots(f,to))[dirt],a.kind==='mc.take'?5:69);
   transferred[a.kind==='mc.take'?'taken':'stored']+=64;
   const saved=clone(memory);queue=[];event('transport.disconnected');memory=saved;interrupted=true;proxy.rules=[];
   if(scenario==='restart-store'){
    const ended=once(f.o.bot,'end',{signal:AbortSignal.timeout(10000)});f.o.quit();await ended;f.c.close();f.r.close();
    for(const cmd of ['down','up'])await promisify(execFile)('bash',['demo/server.sh',cmd],{timeout:120000,env:process.env});
    f.r=await rcon();f.o=await owner();f.c=await connector();f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
   }else f.c=await connector({url:proxy.url});
   await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
   event('body.appeared',{claimRevision:binding.claimRevision,custodyRevision:binding.custodyRevision,session:`recover-${scenario}`,nowMs:200,maxAgeMs:1000});
   // Only fields in the admission contract; createdAtMs belongs to binding.
   if(memory.haulRecovery?.phase==='invalid-context')throw new Error('malformed test recovery admission');
   assert.deepEqual(queue.map(a=>a.kind),['mc.stop']);continue;
  }
  const response=await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id,deadline_s:10});assert.equal(response.result?.status,'done',JSON.stringify(response));
  if(a.kind==='mc.take')transferred.taken+=response.result.evidence.count;if(a.kind==='mc.store')transferred.stored+=response.result.evidence.count;
  feed({kind:'mc.result',body:f.body,correlation_id:a.correlation_id,payload:response.result});
 }
 assert.equal(memory.job.status,'done',JSON.stringify(memory.job));assert.equal(memory.job.moved,65);assert.equal(memory.job.total,65);assert.equal(interrupted,scenario!=='uninterrupted');
 assert.deepEqual(transferred,{taken:65,stored:65},'no double transfer after a lost receipt');
 const source=await slots(f,from),dest=await slots(f,to);
 assert.deepEqual(totals(source),{[dirt]:1,[stone]:3});assert.deepEqual(totals(dest),{[dirt]:70,[glass]:7});
 await ownerChest(f,from,source);await ownerChest(f,to,dest);await handViews(f,null);
 assert.deepEqual((await f.c.act('mc.query',f.body,{what:'inventory'})).result.evidence.inventory,[]);
 assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);
 await until(()=>f.o.entities('item').length===0);assert.deepEqual(f.c.violations,[]);
 // No block work is emitted. Both chests and the entire plot floor survive.
 for(const p of [from,to])await blockViews(f,p,'minecraft:chest');
 assert.match(await f.r.run('execute if block 0 77 0 stone'),/Test passed/);
 t.diagnostic(`${scenario}: fixed goal65, actual take65/store65; source dirt1/stone3 + destination dirt70/glass7 + empty hand/no drops = original81; independent owner/RCON agree. JSON rollback, not runtime SIGKILL.`);
});
