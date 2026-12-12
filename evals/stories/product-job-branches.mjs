// Useful refusal/help/clip branches via actual shipped product factories.
// Operator staging/assertions only; no reducer events or fixture dispatch loop.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep,command} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {ownerChest} from '../../driver/conformance/haul-owner-fixture.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {jobBranchCases,gradeJobBranch,gradeJobBranches} from './product-job-branches-contract.mjs';
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
const xyz=p=>`${p.x} ${p.y} ${p.z}`;
export async function collectJobBranch(kind,{durable=false,dataClass='minor',signal=AbortSignal.timeout(120000)}={}){
 assert.ok(Object.hasOwn(jobBranchCases,kind));assert.equal(typeof durable,'boolean');assert.ok(['minor','adult'].includes(dataClass));signal.throwIfAborted();
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-branches-')),trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
 process.env.CRAFTMAX_KIT_TRACE=trace;const rotation=rotateStoryWireTrace(trace);let host,passed=false;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  const abort=()=>{host?.close();f.session.close();};signal.addEventListener('abort',abort,{once:true});cleanup.push(()=>signal.removeEventListener('abort',abort));signal.throwIfAborted();
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 -4');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  const source={x:-6,y:78,z:7},destination={x:6,y:78,z:7},drop={x:-3,y:78,z:0},target={x:0,y:78,z:0};
  let params;
  if(kind==='clip'){
   await f.r.run('fill 6 78 0 9 79 1 dirt');await f.r.run('setblock -3 78 0 chest');
   // Legitimate respawn positions the native scan at the actual claim edge.
   // Teleporting an idle helper would fight its anchor; no state is fabricated.
   await command(f.o,'/helper dismiss','dismissed');await f.r.run('tp Owner 4.5 79.1 0.5');
   await command(f.o,'/helper spawn Pip','spawned');
   const a=await f.c.next(m=>m.method==='body.appeared');f.body=a.params.body;f.data=a.params.data;
   f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name));
   await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.pos.y===80);
   params={box:{min:{x:6,y:78,z:0},max:{x:9,y:79,z:1}},drops_to:drop};
  }else if(kind==='build'){
   await f.r.run('setblock 0 78 0 stone');await f.r.run('setblock -6 78 7 chest');
   await f.r.run('data merge block -6 78 7 {Items:[{Slot:0b,id:"minecraft:oak_planks",count:1}]}');
   params={source,shape:'pillar',origin:target,size:{height:1},block:'minecraft:oak_planks'};
  }else if(kind==='haul'){
   await f.r.run('setblock 6 78 7 chest');params={from:source,to:destination};
  }else{
   await f.r.run(`setblock 0 78 0 ${kind==='special'?'bedrock':'dirt'}`);
   if(kind==='hazard')await f.r.run('setblock 1 78 0 chest');
   params={box:{min:target,max:target}};
  }
  if(['hazard','special','held','build'].includes(kind))await blockViews(f,target,kind==='special'?'minecraft:bedrock':kind==='build'?'minecraft:stone':'minecraft:dirt');
  if(kind==='hazard')await blockViews(f,{x:1,y:78,z:0},'minecraft:chest');
  if(kind==='clip'){await blockViews(f,{x:6,y:79,z:0},'minecraft:dirt');await blockViews(f,{x:9,y:78,z:1},'minecraft:dirt');}
  await handViews(f,null);
  // Clone the ENTIRE staged envelope, including outside-claim requested cells.
  assert.match(await f.r.run('clone -8 77 -8 10 82 7 32 110 32 replace force'),/cloned/);
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const before=readStoryWireTrace(trace).length;
  host=await f.session.createMindHost(f.body,{durable,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},reach:4});
  if(durable)assert.deepEqual(host.recovery(),[]);
  const out=await host.start({kind:jobBranchCases[kind].kind,params});signal.throwIfAborted();
  assert.equal(out.disposition,'settled');assert.equal(out.status,jobBranchCases[kind].status);assert.equal(host.diagnostics().job.status,out.status);
  const speech=list=>list.filter(s=>s.startsWith(`${f.data.name}: `)).map(s=>s.slice(f.data.name.length+2));
  await until(()=>{signal.throwIfAborted();return speech(messages).length>=jobBranchCases[kind].texts.length;});await sleep(600);
  const all=readStoryWireTrace(trace).slice(before),actual=all.filter(r=>r.direction==='out'&&r.message.params?.body===f.body),audit=rows(auditFile).slice(baseline),texts=[];
  for(const frame of actual){
   const receipts=all.filter(r=>r.direction==='in'&&r.message.id===frame.message.id&&r.message.result),records=audit.filter(r=>r.id===frame.message.id);
   assert.equal(receipts.length,1,`receipt ${frame.message.method}`);assert.equal(records.length,1,`audit ${frame.message.method}`);assert.deepEqual(receipts[0].message.result,records[0].result);
   const r=receipts[0].message.result;
   if(kind==='haul'&&frame.message.method==='mc.view_container'){assert.equal(r.status,'rejected');assert.equal(r.code,'not_a_container');}
   else assert.equal(r.status,'done',JSON.stringify({method:frame.message.method,r}));
   if(frame.message.method==='mc.stop')assert.equal(r.code,'stopped');
   if(frame.message.method==='mc.reply')texts.push({id:frame.message.id,requested:frame.message.params.args.text,receipt:r,audit:records[0].result});
  }
  let stored=0;
  if(kind==='clip'){
   for(let x=6;x<=9;x++)for(let y=78;y<=79;y++)for(let z=0;z<=1;z++){
    const inside=x<=7;await blockViews(f,{x,y,z},inside?'minecraft:air':'minecraft:dirt');
    if(inside)await f.r.run(`setblock ${x+40} ${y+33} ${z+40} air`);
   }
   stored=8;await ownerChest(f,drop,[{slot:0,item:'minecraft:dirt',count:8}]);
   assert.match(await f.r.run('execute if data block -3 78 0 Items[{Slot:0b,id:"minecraft:dirt",count:8}]'),/Test passed/);
   await f.r.run('data merge block 37 111 40 {Items:[{Slot:0b,id:"minecraft:dirt",count:8}]}');
  }else if(kind==='held'){
   await blockViews(f,target,'minecraft:air');await f.r.run('setblock 40 111 40 air');
  }else if(kind==='build'){
   await blockViews(f,target,'minecraft:stone');await ownerChest(f,source,[{slot:0,item:'minecraft:oak_planks',count:1}]);
   assert.match(await f.r.run('execute if data block -6 78 7 Items[{Slot:0b,id:"minecraft:oak_planks",count:1}]'),/Test passed/);
  }else if(kind==='haul'){
   await blockViews(f,source,'minecraft:air');await ownerChest(f,destination,[]);assert.match(await f.r.run('data get block 6 78 7 Items'),/\[\]/);
  }else{await blockViews(f,target,kind==='special'?'minecraft:bedrock':'minecraft:dirt');if(kind==='hazard')await ownerChest(f,{x:1,y:78,z:0},[]);}
  const held=kind==='held'?{item:'minecraft:dirt',count:1}:null;await handViews(f,held);
  assert.match(await f.r.run('execute if blocks -8 77 -8 10 82 7 32 110 32 all'),/Test passed/,'entire expected world incl. outside claim and all NBT');
  assert.match(await f.r.run('execute if entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'),/Test failed/);assert.equal(f.o.entities('item').length,0);
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);if(durable)assert.deepEqual(host.recovery(),[]);
  const result=gradeJobBranch({case:kind,dataClass,producer:durable?'MemoryHost':'DirectMindHost',status:out.status,ownerTexts:speech(messages),witnessTexts:speech(foreign),texts,
   limit:f.c.hello.limits.reply_chars[dataClass],effects:actual.map(r=>({id:r.message.id,method:r.message.method,args:r.message.params.args})),
   wireAuditMatched:true,modelCalls:0,physical:{worldVerified:true,containersVerified:true,noDrops:true,held,dug:kind==='clip'?8:kind==='held'?1:0,stored}});
  passed=true;return result;
 }finally{
  host?.close();const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  try{rotation.close();}catch(e){errors.push(e);}if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private semantic branch trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'product semantic branch cleanup');
 }
}
export async function collectProductJobBranches({dataClass='minor',signal=AbortSignal.timeout(600000)}={}){
 const executions=[];for(const durable of [false,true])for(const kind of Object.keys(jobBranchCases))executions.push(await collectJobBranch(kind,{durable,dataClass,signal}));
 return gradeJobBranches(executions,dataClass);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductJobBranches({dataClass:process.argv[2]??'minor'})));}catch(e){console.error(e.stack);process.exitCode=1;}
}
