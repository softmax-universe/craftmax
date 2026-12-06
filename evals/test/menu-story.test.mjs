import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseStory,validateStory} from '../stories/catalog.mjs';
import {executeStory} from '../stories/execute.mjs';
const story=parseStory(await readFile(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
test('menu story requires actual nonvacuous three-view expectations',()=>{
 for(const mutate of [s=>{s.steps=[];},s=>{s.id='US-OWN-09';},s=>{s.steps[0].expect.modelRequests=1;},s=>{s.steps[1].expect={};},s=>{s.steps[2].view='owner';},s=>{s.steps[2].extra=true;}]){
  const s=structuredClone(story);mutate(s);assert.throws(()=>validateStory(s));
 }
});
for(const view of ['wire','owner','server'])test(`menu story rejects missing ${view} evidence`,async()=>{
 let closed=0;
 const result=await executeStory(story,()=>({async collect(s){return s.view===view?{}:s.expect;},async close(){closed++;}}));
 assert.equal(result.status,'failed');assert.equal(closed,1);
});
