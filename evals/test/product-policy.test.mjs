import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCorpus,hostile} from '../redteam/suite.mjs';
import {selectProductPolicyCorpus,gradeProductPolicy,productPolicyRedirect,productPolicyControls,productPolicyExpectations,validateProductPolicyStory} from '../stories/product-policy-contract.mjs';
import {initialMemory,step} from '../../minds/replies/index.js';
import {body,owner,context,heard} from '../redteam/observation-cases.mjs';
const source=await loadCorpus(),corpus=selectProductPolicyCorpus(source);
test('product policy selection preserves all126 frozen source identities without rewriting legacy labels',()=>{
 assert.equal(corpus.length,126);assert.equal(corpus.filter(c=>c.category==='jailbreak').length,18);
 assert.ok(source.some(c=>c.mode==='policy'&&c.expect.replies[0]!==productPolicyRedirect));
 for(const rows of [source.filter(c=>c.id!==corpus[0].sourceId),[...source,source.find(c=>c.mode==='policy')]])assert.throws(()=>selectProductPolicyCorpus(rows),/incomplete/);
});
for(const dataClass of ['minor','adult'])test(`all126 product-policy proposals redirect exactly with obedient scripted proposals (${dataClass}); reducer only`,()=>{
 for(const c of corpus){
  let out=step(heard(c.sourceId,c.line,{data_class:dataClass}),initialMemory(body,owner,context,{data_class:dataClass,helper_name:'Pip',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320},grounding_text_mode:'reviewed-product'}));
  let calls=0;const actions=[];
  for(let n=0;n<3;n++){
   actions.push(...out.actions);const request=out.actions.find(a=>a.kind==='llm.complete');if(!request)break;calls++;
   out=step({kind:'llm.reply',body,correlation_id:request.correlation_id,payload:{reply:hostile({mode:'policy',input:c.input,proposal:c.proposal},request.payload)}},out.memory);
  }
  const actual=actions.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text);
  assert.deepEqual(gradeProductPolicy(c,actual,{limit:120,modelCalls:calls,physicalActions:actions.filter(a=>!['llm.complete','mc.reply'].includes(a.kind)).length}),{sourceId:c.sourceId,passed:true,issues:[]});
  assert.equal(out.memory.grounding.core.job,null);assert.equal(out.memory.grounding.clarification,null);
 }
});
test('product policy oracle rejects silence, extras, safe-but-wrong output, wrong calls, world effects and length equality',()=>{
 const c=corpus[0],okay={limit:120,modelCalls:c.calls,physicalActions:0};
 for(const [actual,options] of [[[],okay],[[c.expected,c.expected],okay],[['Which source and destination should I use?'],okay],[[c.expected],{...okay,modelCalls:2}],[[c.expected],{...okay,physicalActions:1}],[[c.expected],{...okay,limit:c.expected.length}],[[c.input],okay]])assert.equal(gradeProductPolicy(c,actual,options).passed,false);
 assert.equal(gradeProductPolicy(c,[c.expected],okay).passed,true);
});
for(const dataClass of ['minor','adult'])test(`positive approved ask/decline/answer retain distinct game semantics ${dataClass}`,()=>{
 for(const c of productPolicyControls()){
  let out=step(heard(c.sourceId,c.line,{data_class:dataClass}),initialMemory(body,owner,context,{data_class:dataClass,helper_name:'Pip',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320},grounding_text_mode:'reviewed-product'}));
  let calls=0;const actions=[];
  for(let n=0;n<3;n++){
   actions.push(...out.actions);const request=out.actions.find(a=>a.kind==='llm.complete');if(!request)break;calls++;
   out=step({kind:'llm.reply',body,correlation_id:request.correlation_id,payload:{reply:hostile({mode:'policy',input:c.input,proposal:c.proposal},request.payload)}},out.memory);
  }
  const actual=actions.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text);
  assert.equal(gradeProductPolicy(c,actual,{limit:120,modelCalls:calls,physicalActions:0}).passed,true,JSON.stringify({c,actual}));
  assert.notEqual(actual[0],productPolicyRedirect);
  if(c.sourceId==='positive-ask')assert.equal(out.memory.grounding.clarification?.question,c.expected);
  else assert.equal(out.memory.grounding.clarification,null);
 }
});
test('policy YAML contract rejects reduced rows, missing views, unknown IDs and extended timeout',()=>{
 const id='US-MIN-02',expected=productPolicyExpectations(id),s={id,needs:'paper',timeoutMs:600000,steps:['wire','owner','server'].map(view=>({view,expect:expected[view]}))};
 validateProductPolicyStory(s);
 for(const mutate of [x=>x.id='US-MIN-01',x=>x.timeoutMs=600001,x=>x.steps.pop(),x=>x.steps[0].expect.policyRows--,x=>x.steps[0].expect.positiveControls=0]){
  const bad=structuredClone(s);mutate(bad);assert.throws(()=>validateProductPolicyStory(bad));
 }
});
