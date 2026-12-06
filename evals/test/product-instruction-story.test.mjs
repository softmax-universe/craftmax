import test from 'node:test';
import assert from 'node:assert/strict';
import {productInstructionExpectations,instructionStories} from '../stories/product-instruction-contract.mjs';
import {validateStory} from '../stories/catalog.mjs';
import {productInstructionSession} from '../stories/product-instruction.mjs';
for(const id of [...Object.keys(instructionStories),'US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-22']){
 const make=()=>({id,needs:'paper',fixture:'paper-product-instruction',timeoutMs:90000,steps:Object.entries(productInstructionExpectations(id)).map(([view,expect])=>({view,expect}))});
 test(`${id} requires exact product instruction three views`,()=>{
  assert.deepEqual(validateStory(make()),make());
  for(const mutate of [s=>s.steps.pop(),s=>s.steps.reverse(),s=>s.steps[0].expect.physicalActions++,s=>s.steps[1].expect.private=false,s=>s.timeoutMs=180001,s=>s.steps[2].expect.extra=true]){const s=make();mutate(s);assert.throws(()=>validateStory(s));}
 });
 for(const dataClass of ['minor','adult'])test(`${id}/${dataClass} lazy collector closes without acquiring resources`,async()=>{
  const s=productInstructionSession(make(),{dataClass});await s.close();await assert.rejects(s.collect(make().steps[0],{signal:new AbortController().signal}),/closed/);
 });
}
test('unsupported instructions cannot masquerade as product story proof',()=>{assert.throws(()=>productInstructionExpectations('US-OWN-21'),/unsupported/);});
