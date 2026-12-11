// Real walking excavation and loaded handoffs through the shipped product mesh
// controller. No reducer dispatch loop, synthetic ingress, or runtime terrain edits.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {productGol01Fixture,migrateGol01Owner} from './product-gol01-fixture.mjs';
import {gol01Cells,gradeProductGol01,validateProductGol01Story,joinGol01CrossingArrival} from './product-gol01-contract.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
const xyz=p=>`${p.x} ${p.y} ${p.z}`;
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
const cp=structuredClone;
async function readChest(r,p){
 const found=[];
 for(let slot=0;slot<27;slot++){
  const raw=await r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}]`);
  if(/Found no elements|No elements/.test(raw))continue;
  const item=raw.match(/id: "([a-z0-9_:]+)"/)?.[1],count=Number(raw.match(/count: (\d+)/)?.[1]);
  assert.ok(item&&Number.isSafeInteger(count)&&count>0,raw);found.push({slot,item,count});
 }
 return found;
}
export async function collectProductGol01({dataClass='minor',signal=AbortSignal.timeout(900000)}={}){
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-gol01-')),trace=path.join(dir,'wire.jsonl');
 const previous=process.env.CRAFTMAX_KIT_TRACE;process.env.CRAFTMAX_KIT_TRACE=trace;
 const rotation=rotateStoryWireTrace(trace);let passed=false,host;
 try{
  const f=await productGol01Fixture({after:fn=>cleanup.push(fn)},{dataClass,cells:gol01Cells,signal});
  const params={origin:{x:2,y:78,z:0},staging:{x:3,y:78,z:5},drops_to:{x:8,y:78,z:5}};
  // Separate native capacity round trip: 138 excavated blocks fill only three
  // stacks, not the current golem's nine slots. Stock remains fixture-owned.
  // Keep capacity stock clear of the owner's final +X follow corridor at z=2.
  const capacityChest={x:4,y:78,z:-2};
  for(const [side,r] of Object.entries(f.rcons)){
   for(const line of ['fill -6 73 -8 9 77 7 stone','fill -6 78 -8 9 85 7 air','fill -4 73 -3 9 77 3 dirt',`setblock ${xyz(params.staging)} chest`,`setblock ${xyz(params.drops_to)} chest`])assert.match(await r.run(line),/Successfully|No blocks were filled|Changed the block/);
   if(side==='b'){
    await r.run(`setblock ${xyz(capacityChest)} chest`);
    const items=Array.from({length:9},(_,slot)=>`{Slot:${slot}b,id:"minecraft:dirt",count:64}`).join(',');
    await r.run(`data merge block ${xyz(capacityChest)} {Items:[${items}]}`);
   }
   assert.match(await r.run('clone -6 73 -8 9 85 7 -6 110 -8 replace force'),/cloned/);
   for(const p of gol01Cells)await r.run(`setblock ${p.x} ${p.y+37} ${p.z} air`);
   if(side==='b')await r.run('data merge block 8 115 5 {Items:[{Slot:0b,id:"minecraft:dirt",count:64},{Slot:1b,id:"minecraft:dirt",count:64},{Slot:2b,id:"minecraft:dirt",count:10}]}');
  }
  const auditFiles=Object.fromEntries(['a','b'].map(side=>[`demo-${side}`,path.join(f.cfg[side].state,'paper/plugins/CraftmaxAdapter/actions.jsonl')]));
  const baselines=Object.fromEntries(Object.entries(auditFiles).map(([s,file])=>[s,rows(file).length]));
  const session=f.sessions['demo-b'];
  const capacityProof={chest:capacityChest,beforeChest:await readChest(f.r,capacityChest),actions:[]};
  const capacityAct=async(method,args)=>{
   signal.throwIfAborted();
   const response=await session.request(method,f.body,args);
   assert.equal(response.result?.status,'done',JSON.stringify(response));
   capacityProof.actions.push(response.id);return response.result;
  };
  capacityProof.before=(await capacityAct('mc.query',{what:'inventory'})).evidence.inventory;
  assert.deepEqual(capacityProof.before,[]);
  for(let i=0;i<9;i++)assert.equal((await capacityAct('mc.take',{...capacityChest,item:'minecraft:dirt',count:64})).evidence.count,64);
  capacityProof.loaded=(await capacityAct('mc.query',{what:'inventory'})).evidence.inventory;
  for(let i=0;i<9;i++)assert.equal((await capacityAct('mc.store',{...capacityChest,item:'minecraft:dirt',count:64})).evidence.count,64);
  capacityProof.after=(await capacityAct('mc.query',{what:'inventory'})).evidence.inventory;
  capacityProof.afterChest=await readChest(f.r,capacityChest);
  assert.deepEqual(capacityProof.after,[]);assert.deepEqual(capacityProof.afterChest,capacityProof.beforeChest);
  await f.r.run('tp Owner 5 78 -6');
  let modelCalls=0,progress,followStarted=false,ownerStart,helperStart;
  const crossings=[],arrivalSequences=new Map();
  const recorded=createModelPort({backend:recordedBackend({directory:new URL('../recordings/basement-owner/',import.meta.url)})});
  host=await AgentSession.createBasementMeshHost(f.sessions,f.body,{source:'demo-b',params,
   claim:{min:{x:-6,y:-64,z:-8},max:{x:9,y:319,z:7}},
   port:{async dispatch(action){modelCalls++;const event=await recorded.dispatch(action);assert.ok(event.payload.reply,JSON.stringify(event.payload.error));return event;}},
   observeTransition:(event,before,out)=>{
    if(event.kind==='owner.instruction'&&event.payload.line==='Pip, status'){
     progress={cleared:before.inner.core.job.cleared,moved:before.inner.core.haul?.job?.moved??0,
      successfulDigs:readStoryWireTrace(trace).filter(r=>r.direction==='in'&&r.message.result?.code==='broken').length};
    }
    if(event.kind==='body.arrived'&&out.memory.transit?.arrived&&!before.transit?.arrived){
     const t=out.memory.transit,id=t.effect.action.correlation_id;
     assert.ok(!arrivalSequences.has(id),'one accepted native arrival per crossing');
     arrivalSequences.set(id,out.memory.observed[t.destination]);
    }
    if(before.phase==='reconciling'&&out.memory.phase==='active'){
     const t=before.transit;
     const id=t.effect.action.correlation_id,arrivalSeq=arrivalSequences.get(id),reconciledSeq=before.observed[t.destination];
     crossings.push({source:t.source,destination:t.destination,arrivalSeq,reconciledSeq,cargo:cp(t.cargo),destinationInventory:cp(event.payload.evidence.inventory),departed:t.departed,arrived:t.arrived,ownerOnline:t.ownerOnline});
     arrivalSequences.delete(id);
    }
   }});
  // Nearby non-owner speech must not ground a job or cause any effect.
  f.observers[1].bot.chat('Pip, dig out a 5 x 5 basement under the house.');await sleep(500);assert.equal(modelCalls,0);
  f.o.bot.chat('Pip, dig out a 5 x 5 basement under the house.');
  const deadline=Date.now()+480000;let statusAsked=false;
  while(true){
   signal.throwIfAborted();for(const s of Object.values(f.sessions))s.check();
   const m=host.snapshot();assert.notEqual(m.phase,'failed',m.failure);assert.notEqual(m.inner.status,'needs-help','native basement needs help');
   if(m.phase==='transit'&&m.transit.arrived){
    const target=m.transit.destination==='demo-a'?'a':'b';if(f.side!==target)await migrateGol01Owner(f,target,signal);
   }
   if(!statusAsked&&m.phase==='active'&&m.inner.core.job?.cleared>=10&&m.inner.core.job.cleared<138){statusAsked=true;f.o.bot.chat('Pip, status');}
   if(m.inner.status==='following'&&!followStarted){
    followStarted=true;ownerStart=cp(f.o.bot.entity.position);helperStart=await f.r.run('data get entity @e[type=iron_golem,limit=1] Pos');
    await f.o.bot.look(-Math.PI/2,0,true);f.o.bot.setControlState('forward',true);
    try{await sleep(950);}finally{f.o.bot.clearControlStates();}
   }
   if(m.inner.status==='idle-follow')break;
   assert.ok(Date.now()<deadline,`GOL01 excavation deadline: ${JSON.stringify({phase:m.phase,status:m.inner.status,cleared:m.inner.core.job?.cleared})}`);
   await sleep(25);
  }
  await host.flush();await sleep(500);signal.throwIfAborted();
  const final=host.snapshot();assert.equal(final.inner.core.job.cleared,138);assert.equal(final.inner.core.haul.job.moved,138);assert.ok(progress);assert.ok(followStarted);
  const ownerWalked=f.o.bot.entity.position.x-ownerStart.x,helperMoved=(await f.r.run('data get entity @e[type=iron_golem,limit=1] Pos'))!==helperStart;
  const stopped=await f.sessions[final.server].request('mc.stop',f.body,{});
  assert.equal(stopped.result?.code,'stopped');
  host.close();await host.flush();
  const worlds=[];
  for(const [side,r] of Object.entries(f.rcons)){
   const exact=await r.run('execute if blocks -6 73 -8 9 85 7 -6 110 -8 all');assert.match(exact,/Test passed/);
   const drops=await r.run('execute if entity @e[type=item]');assert.match(drops,/Test failed/);
   const entities=await r.run('execute as @e[type=iron_golem] run data get entity @s UUID');
   const identities=await r.run('execute as @e[type=iron_golem] run data get entity @s BukkitValues."craftmaxadapter:helper_id"');
   const entityUuids=[...entities.matchAll(/\[I;[^\]]+\]/g)].map(m=>m[0]);
   const bodyIds=[...identities.matchAll(/"(h_[^"]+)"/g)].map(m=>m[1]);
   assert.equal(bodyIds.length,entityUuids.length,'every physical golem has a native helper ID');
   worlds.push({server:`demo-${side}`,exactWorld:/Test passed/.test(exact),noDrops:/Test failed/.test(drops),bodies:entityUuids.length,entityUuids,bodyIds});
  }
  let ownerAirCells=0;
  for(const p of gol01Cells){await until(()=>{signal.throwIfAborted();return f.o.blockAt(p.x,p.y,p.z)==='air';});ownerAirCells++;}
  const destinationChest=await readChest(f.r,params.drops_to),stagingChest=await readChest(f.r,params.staging);
  await ownerChest(f,params.drops_to,destinationChest);await ownerChest(f,params.staging,stagingChest);
  const finalInventory=(await f.sessions[final.server].request('mc.query',f.body,{what:'inventory'})).result.evidence.inventory;
  await sleep(250);rotation.poll();
  const all=readStoryWireTrace(trace),audit=Object.entries(auditFiles).flatMap(([server,file])=>rows(file).slice(baselines[server]).map(row=>({server,...row})));
  const actions=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body).map(row=>{
   const records=audit.filter(a=>a.id===row.message.id);assert.equal(records.length,1,'exact endpoint audit join');
   return {server:records[0].server,message:row.message,receipts:all.filter(r=>r.direction==='in'&&r.message.id===row.message.id&&r.message.result).map(r=>r.message.result),audit:records.map(r=>r.result)};
  });
  const crossingActions=actions.filter(a=>a.receipts[0]?.code==='crossing');
  for(const [i,c] of crossings.entries()){
   c.wireId=crossingActions[i]?.message.id;
   const session=f.sessions[c.destination],history=await session.events({cursor:0});assert.equal(history.truncated,false);
   Object.assign(c,joinGol01CrossingArrival(history.events,{...c,body:f.body}));
  }
  const evidence={dataClass,productEntry:'AgentSession.createBasementMeshHost',modelCalls,body:f.body,identity:f.identity,actions,crossings,capacityProof,
   journal:JSON.parse(fs.readFileSync(f.terrainFile,'utf8')),finalInventory,progress,replyLimits:Object.fromEntries(Object.entries(f.sessions).map(([s,session])=>[s,session.connector.hello.limits.reply_chars])),
   ownerMessages:f.ownerLines,foreignMessages:f.foreign,ownerAirCells,ownerWalked,helperMoved,worlds,finalServer:final.server,destinationChest,stagingChest,
   violations:Object.values(f.sessions).flatMap(s=>s.connector.violations)};
  // Retain actual evidence even if the independent grader rejects it.
  if(process.env.CRAFTMAX_GOL01_EVIDENCE)fs.writeFileSync(process.env.CRAFTMAX_GOL01_EVIDENCE,JSON.stringify(evidence,null,2)+'\n',{mode:0o600});
  const views=gradeProductGol01(evidence);
  f.passed=true;passed=true;return {views};
 }finally{
  host?.close();const errors=[];
  for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  try{rotation.close();}catch(e){errors.push(e);}
  if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`GOL01 private trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'GOL01 cleanup failed');
 }
}
export function productGol01Session(story,{dataClass='minor'}={}){
 validateProductGol01Story(story);let preparation;
 return {async collect(step,{signal}){preparation??=collectProductGol01({dataClass,signal});return (await preparation).views[step.view];},async close(){try{await preparation;}catch{}}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductGol01({dataClass:process.argv[2]??'minor'})));}catch(e){console.error(e.stack);process.exitCode=1;}
}
