// Unit transports are negatives/control coverage, never genuine Paper tapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LimitsMindHost} from '../../driver/src/instruction-host.mjs';
import {OwnerLimitedRuntime} from '../../minds/limits/index.js';
import {ownerRepliesCapture} from '../replay/owner-replies-capture.mjs';
import {rules} from '../../minds/reply-filter/index.js';
import {limitsStep} from '../replay/limits.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
const body='h_limits',owner='p_owner',pos={x:1,y:78,z:1};
const claim={min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}};
const config={instructionsPerMinute:1,modelCallsPerHour:1,modelCallsPerDay:1};
async function until(fn){for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setImmediate(r));}throw Error('did not converge');}
function fixture(t,dataClass='minor',extra={}){
 const dir=mkdtempSync(join(tmpdir(),'limits-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'private.jsonl'),capture=ownerRepliesCapture(path,'product-limits'),sent=[],events=[];
 const context=()=>({custody:'current',owner,name:'[AI] Pip',ops:['mc.goto','mc.dig','mc.place','mc.stop','mc.reply'],policy:{mode:'strict-allowlist',data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:300}}});
 let calls=0,seq=0;
 const options={bindings:[{body,claim,allowed_blocks:['minecraft:dirt']}],context,config,metricsKey:'private-metrics-secret-00000',
  observeTransition(e,b,out){events.push(e);capture.observeTransition(e,b,out);},
  port:{async dispatch(a){calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'move-block',params:{from:{position:pos},to:{position:{x:20,y:78,z:1}},block:'minecraft:dirt',count:1}}}};}},
  async deliver(a){sent.push(a);return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code:a.kind==='mc.reply'?'shown':'stopped',evidence:a.kind==='mc.reply'?{shown:a.payload.text}:{}}};},...extra};
 const host=new LimitsMindHost(options);t.after(()=>host.close());
 return {host,options,capture,path,sent,events,calls:()=>calls,
  heard(text='Pip, move dirt'){host.receive({method:'mc.heard',params:{body,seq:++seq,data:{player:owner,data_class:dataClass,text,owner_pos:pos,looking_at:null}}},'current');},
  finish(){host.close();capture.finish();return readTape(path);}};
}
for(const dataClass of ['minor','adult'])test(`limits full checkpoint and recorded-reply parity ${dataClass}`,async t=>{
 const f=fixture(t,dataClass);f.heard();await until(()=>f.sent.length===1);await f.host.flush();
 f.heard();await until(()=>f.sent.length===2);await f.host.flush();
 const tape=f.finish();assert.equal(f.calls(),1);
 assert.ok(tape.steps.some(s=>s.event.input.kind==='llm.reply'));
 assert.ok(tape.steps.every(s=>Number.isSafeInteger(s.event.now)));
 assert.equal(JSON.stringify(tape).includes('private-metrics-secret'),false);
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:tape.steps.length});
 const before=structuredClone(tape.header.initial_memory);
 let out;for(const row of tape.steps){out=limitsStep(row.event,out?.memory??before);}
 const account=out.memory.runtime.owners[0][1];assert.equal(account.daily,1);assert.equal(account.metrics.denied.instruction_rate,1);
 assert.equal(out.memory.runtime.receipts[0][1].length,2);
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>({...limitsStep(e,m),actions:[]})}),{status:'diverged',step:1,field:'actions'});
 assert.deepEqual(replayMind(tape,{body,step:(e,m)=>{const o=limitsStep(e,m);o.memory.runtime.config.modelCallsPerDay++;return o;}}),{status:'diverged',step:1,field:'memory'});
});
test('checkpoint restores clocks, routing, receipts, stop and independent copies',()=>{
 const r=new OwnerLimitedRuntime({config,metricsKey:'secret-key-for-test-000'});
 for(const b of ['a','b'])r.register(b,owner,{claim,allowed_blocks:['minecraft:dirt'],capabilities:['move-block']});
 const e={kind:'owner.instruction',body:'a',payload:{player:owner,id:'receipt',line:'move dirt'}};
 r.step(e,86400001);r.stopOwner('b',owner,86400002);
 const checkpoint=r.checkpoint(),s=OwnerLimitedRuntime.fromCheckpoint(checkpoint,'secret-key-for-test-000');
 checkpoint.owners.length=0;assert.deepEqual(r.checkpoint(),s.checkpoint());
 for(const now of [1,86460001,172800001]){assert.deepEqual(r.step(e,now),s.step(e,now));assert.deepEqual(r.checkpoint(),s.checkpoint());}
 const detached=s.checkpoint();detached.helpers[0][1].owner='changed';assert.equal(s.memory('a').owner,owner);
 assert.deepEqual(s.metrics(),r.metrics());
});
for(const stage of ['input','reply'])test(`limits observer failure ${stage} fences reservations/effects`,async t=>{
 let n=0;const f=fixture(t,'minor',{observeTransition(e){n++;if(stage==='input'||e.input.kind==='llm.reply')throw Error('disk full');}});
 if(stage==='input')assert.throws(()=>f.heard(),/disk full/);else{f.heard();await until(()=>{try{f.host.snapshot(body);return false;}catch{return true;}});}
 assert.equal(f.sent.length,0);const before=n;f.heard();assert.equal(n,before);
});
test('limits detached observer cannot rewrite candidate state or effects',async t=>{
 const f=fixture(t,'minor',{observeTransition(e,b,out){e.input.kind='foreign';b.runtime.helpers.length=0;out.actions.length=0;out.memory.runtime.helpers.length=0;}});
 f.heard();await until(()=>f.sent.length===1);assert.equal(f.host.snapshot(body).owner,owner);
});
for(const reject of [false,true])test(`limits late model ${reject?'rejection':'success'} fenced after seal`,async t=>{
 let settle;const f=fixture(t,'minor',{port:{dispatch:()=>new Promise((resolve,rejectFn)=>{settle=reject?rejectFn:resolve;})}});
 f.heard();await until(()=>settle);const tape=f.finish(),n=f.events.length;
 settle(reject?Error('late'): {kind:'llm.reply',correlation_id:tape.steps[0].actions[0].correlation_id,payload:{reply:{type:'decline'}}});
 await new Promise(r=>setImmediate(r));assert.equal(f.events.length,n);assert.equal(f.sent.length,0);assert.equal(replayMind(readTape(f.path),{body}).status,'passed');
});
test('full-shard recorded-time replay preserves cross-helper candidate/barrier and Stop',()=>{
 const r=new OwnerLimitedRuntime({config:{instructionsPerMinute:100,modelCallsPerHour:100,modelCallsPerDay:100},metricsKey:'private-key-for-shard-000'});
 const context={claim,allowed_blocks:['minecraft:dirt'],capabilities:['move-block'],acts:['mc.goto','mc.dig','mc.place','mc.stop']};
 for(const b of ['a','b'])r.register(b,owner,context);
 let memory={body:'a',runtime:r.checkpoint()},now=0;
 const feed=input=>{
  const before=r.checkpoint(),prior=new Map(before.helpers.map(([b,m])=>[b,m.core.job?.id]));
  const actual=input.kind==='owner.stop'?r.stopOwner(input.body,input.payload.player,now):r.step(input,now);
  for(const [b] of before.helpers){const j=r.memory(b).core.job;if(j?.id&&j.id!==prior.get(b)&&j.status==='running')actual.actions.unshift({kind:'mc.reply',body:b,correlation_id:`${b}:instruction-ack:${j.id}`,payload:{text:rules.templates.ack}});}
  const out=limitsStep({kind:'limits.input',body:'a',input,now:now++},memory);
  assert.deepEqual(out.actions,actual.actions);
  assert.deepEqual(out.memory.runtime,r.checkpoint());memory=out.memory;
  return out.actions;
 };
 const heard=(b,id)=>({kind:'owner.instruction',body:b,payload:{player:owner,id,line:'Move dirt from (1,78,1) to (2,78,1).',owner_pos:pos,looking_at:null}});
 const reply=a=>({kind:'llm.reply',body:a.body,correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'move-block',params:{from:{position:pos},to:{position:{x:2,y:78,z:1}},block:'minecraft:dirt',count:1}}}});
 const request=actions=>actions.find(a=>a.kind==='llm.complete');
 let actions=feed(heard('a','first'));actions=feed(reply(request(actions)));
 assert.deepEqual(actions.map(a=>a.kind),['mc.reply','mc.goto']);
 actions=feed(heard('b','second'));actions=feed(reply(request(actions)));
 const stop=actions.find(a=>a.kind==='mc.stop');assert.ok(stop);
 let c=memory.runtime.owners[0][1];assert.equal(c.candidate.body,'b');assert.equal(c.barrier.body,'a');
 // JSON restore while a candidate, outstanding stop and reservations are live.
 memory=JSON.parse(JSON.stringify(memory));
 actions=feed({kind:'mc.result',body:'a',correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped'}});
 assert.deepEqual(actions.map(a=>[a.body,a.kind]),[['b','mc.reply'],['b','mc.goto']]);
 feed({kind:'owner.stop',body:'a',payload:{player:owner}});
 assert.equal(memory.runtime.owners[0][1].manualStop,true);
 feed(heard('a','first')); // consumed receipts remain consumed after restore/Stop
 now=86400001;feed({kind:'mc.state',body:'a',payload:{}});
 assert.equal(memory.runtime.owners[0][1].daily,0);
});
