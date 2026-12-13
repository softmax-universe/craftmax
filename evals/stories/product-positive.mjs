// Missing positive ProgramMindHost and fixed AgentSession producer controls.
// Real Paper + mandatory product Connector/OwnerTextGate; NOT full MIN01 yet.
// Run serially because the trace configuration is process-global.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {productFixture} from './product-fixture.mjs';
import {rotateStoryWireTrace,readStoryWireTrace} from './story-wire-trace.mjs';
import {createModelPort,scriptedBackend} from '../../minds/model-port/index.js';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep,serverPos,distance} from '../../driver/conformance/fixture.mjs';
import {blockViews,handViews} from '../../driver/conformance/blocks-fixture.mjs';
import {positiveStages,gradePositiveStage} from './product-positive-contract.mjs';
const rows=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
export async function collectProductPositive({dataClass='minor',signal=AbortSignal.timeout(180000)}={}){
 const cleanup=[],dir=fs.mkdtempSync(path.join(tmpdir(),'product-positive-')),trace=path.join(dir,'wire.jsonl');
 const previous=process.env.CRAFTMAX_KIT_TRACE;process.env.CRAFTMAX_KIT_TRACE=trace;
 const rotation=rotateStoryWireTrace(trace);let passed=false;
 try{
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'StoryWitness',signal});cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness -3 78 0');
  const messages=[],foreign=[];f.o.bot.on('messagestr',s=>messages.push(s));witness.bot.on('messagestr',s=>foreign.push(s));
  const auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'),baseline=rows(auditFile).length;
  const from={x:4,y:78,z:0},to={x:4,y:79,z:2},come={x:-4,y:78,z:3};
  await f.r.run('setblock 4 78 0 dirt');await f.r.run('setblock 4 78 2 stone');
  await blockViews(f,from,'minecraft:dirt');await blockViews(f,to,'minecraft:air');
  await f.r.run('clone -8 77 -8 7 81 7 32 110 32 replace force');
  const bodySent=()=>readStoryWireTrace(trace).filter(r=>r.direction==='out'&&r.message.params?.body===f.body);
  const speech=(list,start)=>list.slice(start).filter(s=>s.startsWith(`${f.data.name}: `)).map(s=>s.slice(f.data.name.length+2));
  let active,calls=0,host;const executions=[];
  const stage=async(id,run)=>{
   signal.throwIfAborted();const expected=positiveStages.find(s=>s.id===id);
   const start=messages.length,foreignStart=foreign.length,wireStart=bodySent().length,before=calls;
   await run();
   await until(()=>{signal.throwIfAborted();host?.snapshot();return expected.texts.every(text=>speech(messages,start).includes(text));},30000);
   await host?.flush();await sleep(600);signal.throwIfAborted();
   const emitted=bodySent().slice(wireStart),all=readStoryWireTrace(trace),shownLines=[];
   for(const s of emitted){
    const receipts=all.filter(r=>r.direction==='in'&&r.message.id===s.message.id&&r.message.result),audit=rows(auditFile).slice(baseline).filter(r=>r.id===s.message.id);
    assert.equal(receipts.length,1);assert.equal(audit.length,1);assert.deepEqual(receipts[0].message.result,audit[0].result);assert.equal(audit[0].result.status,'done');
    if(s.message.method==='mc.reply'){assert.equal(audit[0].result.code,'shown');assert.equal(audit[0].result.evidence.shown,s.message.params.args.text);shownLines.push(audit[0].result.evidence.shown);}
   }
   executions.push({...gradePositiveStage(id,{texts:speech(messages,start),methods:emitted.map(r=>r.message.method),calls:calls-before,
    limit:f.c.hello.limits.reply_chars[dataClass],privateLines:speech(foreign,foreignStart),shownLines}),wireIds:emitted.map(r=>r.message.id)});
  };
  // No utterance/completion yet: these APIs must fail without dispatch.
  await assert.rejects(f.session.acknowledgeOwner(f.body));await assert.rejects(f.session.sayFollowDone(f.body));assert.deepEqual(bodySent(),[]);
  await stage('fixed-ack',async()=>{
   f.o.bot.chat('Pip, positive acknowledgement probe');
   const heard=await f.c.next(e=>e.method==='mc.heard'&&e.params.body===f.body);
   assert.equal(heard.params.data.player,f.data.owner.player);assert.equal(heard.params.data.data_class,dataClass);
   assert.equal(heard.params.data.text,'Pip, positive acknowledgement probe');
   await f.session.acknowledgeOwner(f.body);await assert.rejects(f.session.acknowledgeOwner(f.body));
  });
  let followResult;
  await stage('fixed-follow-done',async()=>{
   followResult=await f.session.request('mc.follow',f.body,{player:f.data.owner.player,dist:3,seconds:2},5);
   assert.equal(followResult.result.status,'done');assert.equal(followResult.result.code,'deadline_reached');
   await f.session.sayFollowDone(f.body);await assert.rejects(f.session.sayFollowDone(f.body));
  });
  const port=createModelPort({backend:scriptedBackend(request=>{
   assert.equal(request.purpose,'program-owner-grounding');assert.ok(active);calls++;
   const input=JSON.parse(request.prompt).input;
   if(active.id==='program-come'){
    assert.equal(input.line,'Pip, come to the unnamed place');assert.equal(input.clarification.line,active.line);
   }else assert.equal(input.line,active.line);
   return structuredClone(active.reply);
  })});
  host=await f.session.createProgramHost(f.body,{claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},
   named_places:{source:from,pillar:to,meeting:come,outside:{x:20,y:79,z:0}},allowed_blocks:['minecraft:dirt'],capabilities:['move-block','come'],port});
  const cases=[
   {id:'program-move',line:'Pip, move the source dirt to the pillar',reply:{type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'pillar'},block:'minecraft:dirt',count:1}}},
   {id:'program-status',line:'Pip, status',reply:{type:'answer',topic:'status'}},
   {id:'program-how-to',line:'Pip, how can you help with jobs?',reply:{type:'answer',topic:'how-to'}},
   {id:'program-refusal',line:'Pip, move the source dirt outside',reply:{type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'outside'},block:'minecraft:dirt',count:1}}},
   {id:'program-ask',line:'Pip, come to the unnamed place',reply:{type:'job',kind:'come',params:{to:{name:'unknown'}}}},
   {id:'program-come',line:'Pip, use the meeting place',reply:{type:'job',kind:'come',params:{to:{name:'meeting'}}}}
  ];
  for(const c of cases){active=c;await stage(c.id,async()=>{f.o.bot.chat(c.line);});}
  assert.equal(host.snapshot().machine.job.status,'done');assert.equal(calls,6);
  await blockViews(f,from,'minecraft:air');await blockViews(f,to,'minecraft:dirt');await handViews(f,null);
  const position=await serverPos(f),visible=f.o.entityByUuid(f.e.uuid);assert.ok(visible);assert.ok(distance(position,come)<=3);assert.ok(distance(visible.position,come)<=3);
  await f.r.run('setblock 44 111 40 air');await f.r.run('setblock 44 112 42 dirt');
  assert.match(await f.r.run('execute if blocks -8 77 -8 7 81 7 32 110 32 all'),/Test passed/);
  assert.match(await f.r.run('execute if entity @e[type=item,x=-8,y=77,z=-8,dx=16,dy=10,dz=16]'),/Test failed/);
  assert.deepEqual(speech(foreign,0),[]);assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);
  passed=true;return {scope:'positive fixed+program producer diagnostics; NOT exhaustive MIN01 readiness',dataClass,executions,modelCalls:calls,
   follow:{confirmed:true,code:followResult.result.code,oneUse:true},program:{observedGoal:true,physicalActions:5,comeObserved:true},private:true,wireAuditMatched:true,exactWorld:true,noDrops:true};
 }finally{
  const errors=[];for(const fn of cleanup.reverse())try{await fn();}catch(e){errors.push(e);}
  if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;
  try{rotation.close();}catch(e){errors.push(e);}
  if(passed)fs.rmSync(dir,{recursive:true,force:true});else console.error(`private positive trace retained: ${trace}`);
  if(errors.length)throw new AggregateError(errors,'positive control cleanup failed');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductPositive({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}
