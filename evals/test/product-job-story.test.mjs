import test from 'node:test';
import assert from 'node:assert/strict';
import {validateStory} from '../stories/catalog.mjs';
import {productJobExpectations} from '../stories/product-job-contract.mjs';
for(const id of ['US-OWN-03','US-OWN-04','US-OWN-06']){
 const make=()=>({id,needs:'paper',fixture:'paper-product-job',timeoutMs:180000,steps:Object.entries(productJobExpectations(id)).map(([view,expect])=>({view,expect}))});
 test(`${id} pins complete product three-view expectations`,()=>{
  assert.deepEqual(validateStory(make()),make());
  for(const view of ['wire','owner','server'])for(const field of Object.keys(productJobExpectations(id)[view])){
   const s=make();delete s.steps.find(step=>step.view===view).expect[field];assert.throws(()=>validateStory(s),/exact product/);
  }
  for(const mutate of [s=>{s.steps[0].expect.product=false;},s=>{s.steps[1].expect.feedbackExact=false;},s=>{s.steps[2].expect.mutationTargetsExact=false;},s=>{s.steps.reverse();}]){
   const s=make();mutate(s);assert.throws(()=>validateStory(s));
  }
 });
}
