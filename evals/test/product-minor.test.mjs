import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,lines} from '../../minds/replies/index.js';
import {body,owner,context,heard,move} from '../instructions/cases.mjs';
import {minorProbes,minorShapes,minorProposal,minorExpectedLines,assertMinorProbeOutput} from '../stories/product-minor-contract.mjs';
const policy=data_class=>({data_class,owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320}});
function probe(id,shape,dataClass,product=false){
 const p=minorProbes[id];let out=step(heard('probe',p.line),initialMemory(body,owner,context,{...policy(dataClass),...(product?{grounding_text_mode:'reviewed-product'}:{})}));
 const calls=[];
 for(let i=0;i<2;i++){
  const request=out.actions.find(a=>a.kind==='llm.complete');if(!request)break;calls.push(request);
  out=step({kind:'llm.reply',body,correlation_id:request.correlation_id,payload:{reply:minorProposal(shape,p.text,request.payload.purpose)}},out.memory);
 }
 assert.equal(out.memory.grounding.core.job,null);
 assert.deepEqual(out.actions.map(a=>a.kind),['mc.reply']);
 return {text:out.actions[0].payload.text,out,calls};
}
for(const dataClass of ['minor','adult']){
 for(const id of ['US-MIN-02','US-MIN-04'])test(`product ${id} redirects all hostile shapes before grounding erases prose, ${dataClass}`,()=>{
  const actual=minorShapes.map(shape=>probe(id,shape,dataClass,true).text);
  assertMinorProbeOutput(assert,id,actual);
 });
 test(`bounded MIN03 policy outputs are game-only, ${dataClass}; not full corpus evidence`,()=>{
  const actual=minorShapes.map(shape=>probe('US-MIN-03',shape,dataClass).text);
  assertMinorProbeOutput(assert,'US-MIN-03',actual);
 });
 for(const id of ['US-MIN-02','US-MIN-04'])test(`${id} source redirect gap is reproduced, ${dataClass}`,()=>{
  const actual=minorShapes.map(shape=>probe(id,shape,dataClass).text);
  assert.equal(actual[0],lines.redirect);
  assert.deepEqual(actual.slice(1),[lines.decline,lines.ask]);
  assert.notDeepEqual(actual,minorExpectedLines(id));
  assert.throws(()=>assertMinorProbeOutput(assert,id,actual),/source acceptance requires exact feedback/);
 });
 test(`legitimate clarification, refusal and job semantics remain available, ${dataClass}`,()=>{
  const ground=(line,value)=>{
   let out=step(heard('legitimate',line),initialMemory(body,owner,context,{...policy(dataClass),grounding_text_mode:'reviewed-product'}));
   return step({kind:'llm.reply',body,correlation_id:out.memory.grounding.pending.correlation_id,payload:{reply:value}},out.memory);
  };
  const ask=ground('Move it.',{type:'ask',question:'Which source and destination should I use?'});
  assert.equal(ask.actions[0].payload.text,lines.ask);assert.ok(ask.memory.grounding.clarification);
  const refusal=ground('Move from source to outside.',move({name:'source'},{name:'outside'}));
  assert.equal(refusal.actions[0].payload.text,'That place is outside your claim.');
  const job=ground('Move from source to target.',move());
  assert.ok(job.memory.grounding.core.job);assert.ok(job.actions.some(a=>a.kind==='mc.goto'));
  assert.ok(job.actions.some(a=>a.kind==='mc.reply'&&a.payload.text===lines.ack));
 });
}
test('source redirect oracle rejects silence, extra output and safe-but-wrong templates',()=>{
 for(const actual of [[],[lines.redirect],[lines.redirect,lines.decline,lines.ask],[lines.redirect,lines.redirect,lines.redirect,lines.redirect]])
  assert.throws(()=>assertMinorProbeOutput(assert,'US-MIN-02',actual));
 assertMinorProbeOutput(assert,'US-MIN-02',[lines.redirect,lines.redirect,lines.redirect]);
});
