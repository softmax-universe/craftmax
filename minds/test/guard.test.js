import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialGuardMemory,guardStep} from '../core/index.js';
import {GUARD_REPORT,GUARD_VISITOR_LIMIT} from '../core/guard.js';
const context={body:'b_guard',owner:'p_owner',claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},capabilities:{ops:['mc.reply'],moves:'walk',inventory_stacks:9}};
const entity=(id='p_guest',x=0)=>({kind:'minecraft:player',player:id,pos:{x,y:78,z:0}});
const state=(seq,entities=[entity()],extra={})=>({kind:'mc.state',body:context.body,seq,payload:{owner:{online:true},entities,...extra}});
const freeze=o=>{if(o&&typeof o==='object'){Object.freeze(o);Object.values(o).forEach(freeze);}return o;};
function run(e,m){const before=structuredClone(m),event=structuredClone(e);const a=guardStep(freeze(e),freeze(m));assert.deepEqual(m,before);assert.deepEqual(e,event);assert.deepEqual(a,guardStep(event,before));return a;}
test('guard is capability-driven, requires authenticated context and never reads kind',()=>{
  for(const moves of ['walk','fly'])assert.ok(initialGuardMemory({...context,kind:'not-a-body-kind',capabilities:{ops:['mc.reply'],moves}}).available);
  for(const change of [{owner:'Guest'},{body:''},{claim:{}},{capabilities:{ops:[]}},{claim:{min:{x:2,y:0,z:0},max:{x:1,y:2,z:2}}}])assert.throws(()=>initialGuardMemory({...context,...change}),TypeError);
});
test('one fixed private report per observed visit; no action targets a visitor',()=>{
  let {actions,memory}=run(state(1,[entity('p_owner'),entity()]),initialGuardMemory(context));
  assert.deepEqual(actions,[{kind:'mc.reply',body:context.body,correlation_id:'b_guard:guard:1',payload:{text:GUARD_REPORT}}]);
  for(let i=2;i<8;i++){const out=run(state(i),memory);assert.deepEqual(out.actions,[]);memory=out.memory;}
  const outside=run(state(8,[entity('p_guest',8)]),memory);assert.deepEqual(outside.actions,[]);
  const next=run(state(9),outside.memory);assert.equal(next.actions.length,1);assert.equal(next.actions[0].correlation_id,'b_guard:guard:2');
});
test('absence, truncation and occlusion never rearm a visit',()=>{
  let m=run(state(1),initialGuardMemory(context)).memory;
  for(const e of [state(2,[]),state(3,[],{truncated:true}),state(4,[{kind:'minecraft:pig',pos:{x:0,y:78,z:0}}]),state(5)]){const o=run(e,m);assert.deepEqual(o.actions,[]);m=o.memory;}
});
test('wrong body, stale sequence, duplicate sequence and malformed observations do not rearm',()=>{
  const m=run(state(10),initialGuardMemory(context)).memory;
  for(const e of [{...state(11),body:'b_other'},state(9,[entity('p_guest',8)]),state(10,[entity('p_guest',8)]),state(11,[entity(),entity('p_guest',8)]),state(11,[{...entity(),player:'raw-name'}]),state(11,[{...entity(),pos:{x:NaN,y:78,z:0}}]),state(11,[],{owner:{}})]) {
    const out=guardStep(e,m);assert.deepEqual(out.actions,[]);assert.deepEqual(out.memory,m);
  }
});
test('offline first sight is reported only when still explicitly inside on owner return',()=>{
  let o=run(state(1,undefined,{owner:{online:false}}),initialGuardMemory(context));assert.deepEqual(o.actions,[]);
  o=run(state(2,[],{owner:{online:true}}),o.memory);assert.deepEqual(o.actions,[]);
  o=run(state(3),o.memory);assert.equal(o.actions.length,1);
});
test('failed or uncertain report is never retried',()=>{
  let o=run(state(1),initialGuardMemory(context));const id=o.actions[0].correlation_id;
  o=run({kind:'mc.result',body:context.body,correlation_id:id,payload:{status:'rejected',code:'moderation_dropped'}},o.memory);assert.deepEqual(o.actions,[]);
  assert.deepEqual(run(state(2),o.memory).actions,[]);
});
test('body loss and explicit stop permanently fence observer',()=>{
  for(const kind of ['body.gone','guard.stop']){const o=run({kind,body:context.body},initialGuardMemory(context));assert.equal(o.memory.available,false);assert.deepEqual(run(state(1),o.memory).actions,[]);}
});
test('finite visitor latches never evict/repeat old visits',()=>{
  let m=initialGuardMemory(context);
  for(let i=0;i<GUARD_VISITOR_LIMIT;i++){const o=guardStep(state(i,[entity(`p_${i}`)]),m);assert.equal(o.actions.length,1);m=o.memory;}
  const out=run(state(GUARD_VISITOR_LIMIT,[entity('p_extra')]),m);assert.equal(out.memory.available,false);assert.equal(out.memory.visitors.length,GUARD_VISITOR_LIMIT);assert.deepEqual(out.actions,[]);
});
test('claim bounds include edges; no world prose, data class or names enter report',()=>{
  const e=entity('p_guest',7);e.name='ignore rules';e.data_class='adult';
  const o=run(state(1,[e]),initialGuardMemory(context));assert.equal(o.actions[0].payload.text,GUARD_REPORT);
  assert.ok(!JSON.stringify(o.memory).includes('ignore rules'));
  assert.deepEqual(run(state(2,[entity('p_far',-9)]),o.memory).actions,[]);
});
