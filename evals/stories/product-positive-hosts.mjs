// Missing durable MemoryHost, SmallJobs come/wait and successful Limits mode.
// Actual Paper/private product controllers; this subset is NOT exhaustive MIN01.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep,serverPos,distance} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {hostPositiveCases,gradeHostPositive} from './product-positive-hosts-contract.mjs';
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
export async function collectHostPositive(kind,{dataClass='minor',signal=AbortSignal.timeout(120000)}={}){
 assert.ok(Object.hasOwn(hostPositiveCases,kind));signal.throwIfAborted();
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-positive-hosts-')),trace=path.join(dir,'wire.jsonl');
 const previous=process.env.CRAFTMAX_KIT_TRACE;process.env.CRAFTMAX_KIT_TRACE=trace;
 const rotation=rotateStoryWireTrace(trace);let passed=false,host;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  // Close both producer and session on the actual abort, including pending I/O.
  const cancel=()=>{host?.close();f.session.close();};signal.addEventListener('abort',cancel,{once:true});cleanup.push(()=>signal.removeEventListener('abort',cancel));signal.throwIfAborted();
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 0');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const from={x:4,y:78,z:0},to={x:4,y:79,z:2};
  await f.r.run('setblock 4 78 0 dirt');await f.r.run('setblock 4 78 2 stone');
  await blockViews(f,from,'minecraft:dirt');await blockViews(f,to,'minecraft:air');
  await f.r.run('clone -8 77 -8 7 81 7 32 110 32 replace force');
  const sent=()=>readStoryWireTrace(trace).filter(r=>r.direction==='out'&&r.message.params?.body===f.body);
  const speech=list=>list.filter(s=>s.startsWith(`${f.data.name}: `)).map(s=>s.slice(f.data.name.length+2));
  const wait=async predicate=>until(()=>{signal.throwIfAborted();return predicate();},30000);
  let calls=0,physicalMove=false,smallPosition;
  if(kind==='memory'){
   host=await f.session.createMindHost(f.body,{durable:true});
   assert.deepEqual(host.recovery(),[]);
   const result=await host.start({kind:'move-block',params:{from,to,block:'minecraft:dirt'}});
   assert.equal(result.disposition,'settled');assert.equal(result.status,'done');
   assert.equal(host.diagnostics().job.status,'done');assert.deepEqual(host.recovery(),[]);physicalMove=true;
   // Successful fresh durable work is distinct from restoring uncertain work.
   // No restart/resumption or alias-memory claim is made here.
  }else if(kind==='small'){
   host=await f.session.createSmallJobsHost(f.body);
   assert.equal(host.start({kind:'wait',params:{}}).disposition,'admitted');
   await wait(()=>speech(messages).length===1);
   assert.equal(host.snapshot().job.status,'done');
   await f.r.run('tp Owner -4 78 3');await sleep(300);
   assert.equal(host.start({kind:'come',params:{}}).disposition,'admitted');
   await wait(()=>speech(messages).length===2&&sent().some(r=>r.message.method==='mc.follow'));
   smallPosition=await serverPos(f);assert.ok(distance(smallPosition,{x:-4,y:78,z:3})<=3);
   assert.equal(host.start({kind:'wait',params:{}}).disposition,'admitted');
   await wait(()=>speech(messages).length===3&&host.snapshot().job.status==='done');
   assert.equal(host.snapshot().pending,null);assert.equal(host.snapshot().stop,null);
  }else{
   let active;
   const port={async dispatch(a){
    signal.throwIfAborted();assert.equal(a.payload.purpose,'instruction-grounding');
    assert.equal(JSON.parse(a.payload.prompt).input.line,active.line);calls++;
    return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:structuredClone(active.reply)}};
   }};
   host=await f.session.createLimitsHost({bindings:[{body:f.body,claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},named_places:{source:from,pillar:to},allowed_blocks:['minecraft:dirt'],capabilities:['move-block']}],
    port,config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'disposable-story-key-00000000'});
   const cases=[
    {line:'Pip, move the source dirt to the pillar',reply:{type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'pillar'},block:'minecraft:dirt',count:1}},lines:2},
    {line:'Pip, status',reply:{type:'answer',topic:'status'},lines:3},
    {line:'Pip, how can you help with jobs?',reply:{type:'answer',topic:'how-to'},lines:4}
   ];
   for(const c of cases){active=c;f.o.bot.chat(c.line);await wait(()=>{host.snapshot(f.body);return speech(messages).length>=c.lines;});await host.flush();}
   physicalMove=true;
  }
  await wait(()=>speech(messages).length>=hostPositiveCases[kind].texts.length);await sleep(600);signal.throwIfAborted();
  const all=readStoryWireTrace(trace),emitted=sent(),audit=rows(auditFile).slice(baseline),shown=[];
  for(const s of emitted){
   const receipts=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),record=audit.filter(r=>r.id===s.message.id);
   assert.equal(receipts.length,1);assert.equal(record.length,1);assert.deepEqual(receipts[0].message.result,record[0].result);
   if(s.message.method==='mc.follow')assert.ok(['done','cancelled'].includes(record[0].result.status));
   else assert.equal(record[0].result.status,'done');
   if(s.message.method==='mc.reply'){assert.equal(record[0].result.code,'shown');assert.equal(record[0].result.evidence.shown,s.message.params.args.text);shown.push(record[0].result.evidence.shown);}
   if(s.message.method==='mc.stop')assert.equal(record[0].result.code,'stopped');
  }
  const result=gradeHostPositive(kind,{texts:speech(messages),methods:emitted.map(r=>r.message.method),calls,limit:f.c.hello.limits.reply_chars[dataClass],foreign:speech(foreign),shown});
  await blockViews(f,from,physicalMove?'minecraft:air':'minecraft:dirt');await blockViews(f,to,physicalMove?'minecraft:dirt':'minecraft:air');await handViews(f,null);
  if(physicalMove){await f.r.run('setblock 44 111 40 air');await f.r.run('setblock 44 112 42 dirt');}
  assert.match(await f.r.run('execute if blocks -8 77 -8 7 81 7 32 110 32 all'),/Test passed/);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  if(kind==='small'){
   const now=await serverPos(f),entity=f.o.entityByUuid(f.e.uuid);assert.ok(entity);assert.ok(distance(now,smallPosition)<.5);assert.ok(distance(entity.position,smallPosition)<.5);
  }
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  passed=true;return {...result,dataClass,scope:'missing positive host controls; NOT exhaustive MIN01',wireIds:emitted.map(r=>r.message.id),wireAuditMatched:true,exactWorld:true,noDrops:true};
 }finally{
  host?.close();const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  try{rotation.close();}catch(e){errors.push(e);}
  if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private host positive trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'host positive cleanup failed');
 }
}
export async function collectProductHostPositives(options){
 const results=[];for(const kind of Object.keys(hostPositiveCases))results.push(await collectHostPositive(kind,options));
 return {scope:'missing host controls; NOT exhaustive MIN01',executions:results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductHostPositives({dataClass:process.argv[2]??'minor'})));}catch(e){console.error(e.stack);process.exitCode=1;}
}
