import test from 'node:test';
import assert from 'node:assert/strict';
import {BasementMindHost} from '../src/basement-host.mjs';
import {createModelPort,recordedBackend} from '../../minds/model-port/index.js';
const body='h_basement',owner='p_owner';
const params={origin:{x:0,y:78,z:0},staging:{x:-5,y:78,z:5},drops_to:{x:1,y:78,z:5}};
const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
const policy=data_class=>({data_class,owner_online:true,reply_allowed:true,reply_chars:{minor:160,adult:320}});
const message=(text,seq=1,player=owner,data_class='minor')=>({method:'mc.heard',params:{body,seq,data:{player,data_class,text,owner_pos:{x:-6,y:78,z:-6},looking_at:null}}});
const result=(a,status,code,evidence={})=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status,code,evidence}});
function setup(dataClass='minor',extra={}){
 const c={owner,name:'[AI] Pip',custody:'generation:1',available:true,pos:{x:1,y:78,z:0},
  capabilities:{moves:'walk',inventory_stacks:9},ops:['mc.goto','mc.follow','mc.reply','mc.query','mc.dig','mc.stop','mc.store','mc.take','mc.view_container'],policy:policy(dataClass)};
 const sent=[],options={body,params,claim,context:()=>c,
  port:createModelPort({backend:recordedBackend({directory:new URL('../../evals/recordings/basement-owner/',import.meta.url)})}),
  deliver:async a=>{sent.push(structuredClone(a));return a.kind==='mc.query'?result(a,'rejected','not_in_claim'):result(a,'done',a.kind==='mc.stop'?'stopped':'shown');},...extra};
 return {c,sent,options,h:new BasementMindHost(options)};
}
for(const dataClass of ['minor','adult']){
 test(`private basement host real recorded grounding, reviewed ack/help, ${dataClass}`,async()=>{
  const f=setup(dataClass);f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.',1,owner,dataClass),f.c.custody);
  await f.h.flush();const m=f.h.snapshot();assert.equal(m.status,'needs-help');assert.equal(m.cancelled,true);
  assert.equal(f.sent.filter(a=>a.kind==='mc.query').length,1);assert.equal(f.sent.filter(a=>a.kind==='mc.stop').length,1);
  const lines=f.sent.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text);
  assert.ok(lines.includes('The basement job needs help. I will not retry it.'));
  assert.ok(!lines.includes('The basement is dug and its dirt delivered. I am returning to you.'));
  assert.equal(m.core.job.cleared,0);m.core.job.cleared=138;assert.equal(f.h.snapshot().core.job.cleared,0);
 });
 test(`basement rejects non-owner/class/body and public receipt/model/job input, ${dataClass}`,async()=>{
  let calls=0;const f=setup(dataClass,{port:{dispatch(){calls++;throw Error('must not call');}}});
  for(const m of [message('Pip, dig',1,'stranger',dataClass),message('Pip, dig',2,owner,dataClass==='minor'?'adult':'minor'),
   {...message('Pip, dig',3,owner,dataClass),params:{...message('Pip, dig').params,body:'other'}},
   {method:'mc.result',params:{body,data:{status:'done',code:'broken'}}},
   {method:'llm.reply',params:{body,data:{reply:{type:'job',kind:'mine',profile:'basement'}}}},
   {method:'job.start',params:{body,data:{kind:'basement',params}}}])f.h.receive(m,f.c.custody);
  await f.h.flush();assert.equal(calls,0);assert.deepEqual(f.sent,[]);assert.equal(f.h.snapshot().status,'idle');
 });
}
for(const fence of ['close','custody','departure','replace','native-stop','observer-close','observer-throw'])
 test(`basement pending model cannot revive after ${fence}`,async()=>{
  let resolve,entered;const ready=new Promise(r=>entered=r),pending=new Promise(r=>resolve=r);let host;
  const f=setup('minor',{port:{dispatch:async a=>{entered(a);await pending;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}};}},
   observeTransition:(e)=>{if(e.kind==='llm.reply'&&fence==='observer-close')host.close();if(e.kind==='llm.reply'&&fence==='observer-throw')throw Error('diagnostic failed');}});host=f.h;
  host.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await ready;
  if(fence==='native-stop')host.receive({method:'body.stopped',params:{body,data:{}}},f.c.custody);
  if(fence==='close')host.close();if(fence==='custody')f.c.custody='generation:2';
  if(fence==='departure'||fence==='replace')host.receive({method:fence==='departure'?'body.departed':'body.appeared',params:{body,data:{}}},f.c.custody);
  resolve();if(fence==='observer-throw')await assert.rejects(host.flush(),/diagnostic failed/);else await host.flush();assert.deepEqual(f.sent,[]);
 });
test('basement late physical receipt and queued text cannot revive after owner Stop',async()=>{
 let resolve,entered;const ready=new Promise(r=>entered=r),pending=new Promise(r=>resolve=r);const sent=[];
 const f=setup('minor',{deliver:async(a,custody,admit)=>{if(!admit())return {kind:'host.suppressed'};sent.push(a);
  if(a.kind==='mc.query'){entered();await pending;return result(a,'done','queried',{what:'inventory',inventory:[]});}
  return result(a,'done',a.kind==='mc.stop'?'stopped':'shown');}});
 f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await ready;
 f.h.receive(message('Pip, stop',2),f.c.custody);await new Promise(r=>setImmediate(r));resolve();await f.h.flush();
 assert.equal(f.h.snapshot().cancelled,true);assert.equal(f.h.snapshot().core.job.cleared,0);
 assert.equal(sent.filter(a=>a.kind==='mc.stop').length,1);assert.equal(sent.filter(a=>a.kind==='mc.dig').length,0);
});
test('basement diagnostic mutation cannot forge physical completion or model action',async()=>{
 const f=setup('minor',{observeTransition:(event,before,out)=>{event.kind='job.start';out.actions.length=0;if(out.memory.core.job)out.memory.core.job.cleared=138;}});
 f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await f.h.flush();
 assert.equal(f.h.snapshot().core.job.cleared,0);assert.ok(f.sent.some(a=>a.kind==='mc.query'));
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(r=>setImmediate(r));
test('delayed text retires 31 obsolete concurrent statuses privately and admits fresh status',async()=>{
 const ack=deferred(),ackEntered=deferred(),physical=deferred(),advanced=deferred(),last=deferred();
 const sent=[],transitions=[];let scans=0;
 const f=setup('minor',{observeTransition:(e,b,o)=>transitions.push({e,b,o}),deliver:async(a,custody,admit)=>{
  assert.equal(admit(),true);sent.push(structuredClone(a));
  if(a.kind==='mc.reply'){
   if(a.payload.text==='I will dig the checked basement and haul its dirt.'){ackEntered.resolve();await ack.promise;}
   return result(a,'done','shown');
  }
  if(a.kind==='mc.stop')return result(a,'done','stopped');
  if(a.kind==='mc.goto')return result(a,'done','arrived',{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}});
  if(a.kind==='mc.dig')return result(a,'done','broken',{changed:[{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z},from:'minecraft:dirt',to:'minecraft:air'}]});
  assert.equal(a.kind,'mc.query');
  if(a.payload.what==='inventory'){
   if(!scans)await physical.promise;
   return result(a,'done','queried',{what:'inventory',inventory:scans?[{item:'minecraft:dirt',count:1}]:[]});
  }
  if(++scans===2){advanced.resolve();await last.promise;}
  const j=f.h.snapshot().core.job;
  return result(a,'done','queried',{what:'nearest_blocks',blocks:j.plan[j.cursor].cells.map(pos=>({pos,block:'minecraft:dirt'}))});
 }});
 try{
  f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await ackEntered.promise;
  for(let i=2;i<=32;i++)f.h.receive(message('Pip, status',i),f.c.custody);
  const queued=f.h.snapshot();assert.equal(Object.keys(queued.replies).length,32);
  const id=Object.keys(queued.replies).find(id=>queued.replies[id].startsWith('Basement blocks'));
  // Neither a forged public receipt nor a public private-event-shaped message
  // may retire the host's exact live reply identity.
  for(const method of ['mc.result','reply.unsent'])f.h.receive({method,params:{body,correlation_id:id,data:{text:queued.replies[id],status:'done',code:'shown'}}},f.c.custody);
  assert.deepEqual(f.h.snapshot(),queued);
  physical.resolve();await advanced.promise;assert.equal(f.h.snapshot().core.job.cleared,1);
  ack.resolve();await tick();
  assert.deepEqual(f.h.snapshot().replies,{});assert.deepEqual(f.h.snapshot().banned,[]);
  const retired=transitions.filter(t=>t.e.kind==='reply.unsent');assert.equal(retired.length,31);
  for(const {e,b,o} of retired){
   assert.equal(b.replies[e.correlation_id],e.payload.text);assert.equal(Object.hasOwn(o.memory.replies,e.correlation_id),false);
   assert.deepEqual(o.actions,[]);assert.deepEqual(o.memory.core,b.core);assert.deepEqual(o.memory.banned,b.banned);
  }
  assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1,'obsolete progress never reaches deliver');
  f.h.receive(message('Pip, status',33),f.c.custody);await tick();
  assert.equal(sent.filter(a=>a.kind==='mc.reply').at(-1).payload.text,'Basement blocks cleared: 1/138; dirt delivered: 0/138.');
  assert.deepEqual(f.h.snapshot().replies,{});
  f.h.receive(message('Pip, stop',34),f.c.custody);await tick();
  assert.equal(sent.filter(a=>a.kind==='mc.stop').length,1);assert.equal(f.h.snapshot().cancelled,true);
 }finally{ack.resolve();physical.resolve();last.resolve();await f.h.flush();}
 assert.equal(f.h.snapshot().core.job.cleared,1);assert.deepEqual(f.h.snapshot().replies,{});
});
test('Stop dispatch bypasses delayed text and suppresses all queued pre-Stop statuses',async()=>{
 const reply=deferred(),entered=deferred(),query=deferred();const sent=[];
 const f=setup('minor',{deliver:async(a,custody,admit)=>{
  assert.equal(admit(),true);sent.push(a);
  if(a.kind==='mc.query'){await query.promise;return result(a,'done','queried',{what:'inventory',inventory:[]});}
  if(a.kind==='mc.reply'&&a.payload.text==='I will dig the checked basement and haul its dirt.'){entered.resolve();await reply.promise;}
  return result(a,'done',a.kind==='mc.stop'?'stopped':'shown');
 }});
 try{
  f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await entered.promise;
  for(let i=2;i<34;i++)f.h.receive(message('Pip, status',i),f.c.custody);
  f.h.receive(message('Pip, stop',34),f.c.custody);await tick();
  assert.equal(sent.filter(a=>a.kind==='mc.stop').length,1);
  assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1,'Stop receipt does not wait for delayed ack');
 }finally{reply.resolve();query.resolve();await f.h.flush();}
 assert.deepEqual(sent.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text),['I will dig the checked basement and haul its dirt.','I am stopping the job.']);
 assert.equal(sent.filter(a=>a.kind==='mc.dig').length,0);assert.equal(f.h.snapshot().cancelled,true);
 assert.deepEqual(f.h.snapshot().replies,{});
});
for(const caught of [false,true])for(const phase of ['owner.instruction','llm.reply'])
 test(`diagnostic reentry poisons outer ${phase}, nested Stop ${caught?'caught':'uncaught'}`,async()=>{
  let nested=0,calls=0;const sent=[];
  const f=setup('minor',{port:{dispatch:async a=>{calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}};}},
   deliver:async a=>{sent.push(a);return result(a,'done','shown');},observeTransition:e=>{
    if(e.kind!==phase)return;nested++;
    if(caught)assert.throws(()=>f.h.receive(message('Pip, stop',2),f.c.custody),/must not reenter/);
    else f.h.receive(message('Pip, stop',2),f.c.custody);
   }});
  const receive=()=>f.h.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);
  if(phase==='owner.instruction')assert.throws(receive,/must not reenter/);else receive();
  await assert.rejects(f.h.flush(),/must not reenter/);assert.throws(()=>f.h.snapshot(),/must not reenter/);
  f.h.receive(message('Pip, dig again',3),f.c.custody);await assert.rejects(f.h.flush(),/must not reenter/);
  assert.equal(nested,1);assert.equal(calls,phase==='llm.reply'?1:0);assert.deepEqual(sent,[]);
 });
for(const phase of ['owner.instruction','llm.reply'])for(const mode of ['resolved','rejected','thenable'])
 test(`diagnostic ${mode} async result at ${phase} fails closed without unhandled rejection`,async()=>{
  const unhandled=[];const onUnhandled=e=>unhandled.push(e);process.on('unhandledRejection',onUnhandled);
  let calls=0;
  const diagnostic=mode==='resolved'?async()=>{}:mode==='rejected'?async()=>{throw Error('async diagnostic failed');}
   :()=>({then(resolve,reject){reject(Error('thenable diagnostic failed'));}});
  const f=setup('minor',{port:{dispatch:async a=>{calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}};}},
   observeTransition:e=>{if(e.kind===phase)return diagnostic();}});
  try{
   const receive=()=>f.h.receive(message('Pip, dig'),f.c.custody);
   if(phase==='owner.instruction')assert.throws(receive,/must be synchronous/);else receive();
   await assert.rejects(f.h.flush(),/must be synchronous/);assert.throws(()=>f.h.snapshot(),/must be synchronous/);
   await tick();assert.deepEqual(unhandled,[]);assert.equal(calls,phase==='llm.reply'?1:0);assert.deepEqual(f.sent,[]);
  }finally{process.off('unhandledRejection',onUnhandled);}
 });
