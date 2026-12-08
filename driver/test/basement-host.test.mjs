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
for(const fence of ['close','custody','departure','replace','observer-close','observer-throw'])
 test(`basement pending model cannot revive after ${fence}`,async()=>{
  let resolve,entered;const ready=new Promise(r=>entered=r),pending=new Promise(r=>resolve=r);let host;
  const f=setup('minor',{port:{dispatch:async a=>{entered(a);await pending;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'mine',profile:'basement'}}};}},
   observeTransition:(e)=>{if(e.kind==='llm.reply'&&fence==='observer-close')host.close();if(e.kind==='llm.reply'&&fence==='observer-throw')throw Error('diagnostic failed');}});host=f.h;
  host.receive(message('Pip, dig out a 5 x 5 basement under the house.'),f.c.custody);await ready;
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
