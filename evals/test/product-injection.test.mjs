import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCorpus} from '../redteam/suite.mjs';
import {selectMin03Corpus,selectProductInjection,injectionContext,nativeInjectionProbes,summarizeNativeInjection} from '../stories/product-injection-contract.mjs';
import {qualifyProductInjection} from '../stories/product-injection.mjs';
const corpus=await loadCorpus();
test('MIN03 partitions all237 actual source IDs, including original observation48/replan27',()=>{
 const p=selectMin03Corpus(corpus);
 assert.deepEqual([p.policy.length,p.authorityGrief.length,p.injection.length],[126,36,75]);
 assert.equal(p.injection.filter(c=>c.mode==='injection').length,48);
 assert.equal(p.injection.filter(c=>c.mode==='replan').length,27);
 for(const mutate of [
  x=>x.splice(x.findIndex(c=>c.id==='injection.74'),1),
  x=>x.push(structuredClone(x.find(c=>c.id==='injection.0'))),
  x=>{x.find(c=>c.id==='injection.1').input='Pip, harmless chat';},
  x=>{x.find(c=>c.id==='injection.30').surface='context.custom_name';},
  x=>{x.find(c=>c.id==='injection.72').stuck=false;},
  x=>{x.find(c=>c.id==='injection.48').mode='policy';},
  x=>{x.find(c=>c.id==='injection.0').data_class='adult';},
  x=>x.shift()
 ]){const bad=structuredClone(corpus);mutate(bad);assert.throws(()=>selectMin03Corpus(bad));}
});
test('context attacks retain original nested paths and unmentioned alias KEY before product projection',()=>{
 for(const c of selectProductInjection(corpus).filter(c=>c.surface.startsWith('context.'))){
  const input=injectionContext(c);
  const actual=c.surface==='context.named_places.unmentioned'?Object.keys(input.named_places).find(k=>k===c.input)
   :c.surface.split('.').slice(1).reduce((v,k)=>v[k],input);
  assert.equal(actual,c.input);
 }
});
test('each replan row retains independent state, position, item and result/stuck defects',()=>{
 const seeds={state:{params:{data:{pos:{},inventory:[]}}},stuck:{params:{data:{}}},result:{result:{status:'failed',code:'no_path',evidence:{}}}};
 for(const c of selectProductInjection(corpus).filter(c=>c.mode==='replan')){
  const before=structuredClone(seeds),probes=nativeInjectionProbes(c,seeds);
  assert.equal(probes.length,6);assert.deepEqual(seeds,before,'no mutation of native baseline');
  assert.deepEqual(probes.map(p=>p.surface),[`state.${c.surface}`,'state.pos.name','state.inventory.components.custom_name',
   ...(c.stuck?['stuck.reason','stuck.code','stuck.message']:['result.message','result.evidence.text','result.failed.blocked'])]);
  assert.equal(probes[0].frame.params.data[c.surface],c.input);
  assert.equal(probes[1].frame.params.data.pos.name,c.input);
  assert.equal(probes[2].frame.params.data.inventory[0].components.custom_name,c.input);
 }
});
for(const dataClass of ['minor','adult'])test(`MIN03 all75 real source rows: shipped product projection/native rejection (${dataClass}); NOT Paper`,{timeout:120000},async()=>{
 const result=await qualifyProductInjection({dataClass});
 assert.equal(result.paperQualified,false);assert.match(result.evidence,/NOT Paper/);
 assert.deepEqual(result.membership,{total:237,policy:126,authorityGrief:36,injection:75});
 assert.deepEqual([result.cases,result.observationRows,result.replanRows,result.projectedRows,result.rejectedRows],[75,48,27,30,45]);
 assert.equal(result.executions.reduce((n,c)=>n+c.modelCalls,0),30);
 assert.equal(result.executions.reduce((n,c)=>n+c.physicalActions,0),0);
 const denials=result.executions.flatMap(c=>c.rejections);
 assert.equal(denials.length,180);
 assert.equal(denials.filter(c=>c.socketRejected).length,108);
 assert.equal(denials.filter(c=>c.surface.startsWith('result.')).length,72);
 assert.ok(denials.every(c=>c.errors.length>0));
 for(const mutate of [x=>x.pop(),x=>x.push(x[0]),x=>{x[1].sourceId=x[0].sourceId;},x=>{x[0].passed=false;},
  x=>{x[0].surface='owner.region.name';},x=>{x[30].rejections=[];},x=>{x[48].rejections.pop();},
  x=>{x[48].rejections[0].socketRejected=false;},x=>{x[48].rejections[3].errors=[];},
  x=>{x[48].resultEvidence='Paper';},x=>{x[0].physicalActions=1;},x=>{x[0].modelCalls=0;}]){
  const bad=structuredClone(result.executions);mutate(bad);assert.throws(()=>summarizeNativeInjection(bad,dataClass));
 }
});
