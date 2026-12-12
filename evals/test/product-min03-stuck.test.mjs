import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mutateMin03Stuck,min03StuckFaults} from '../stories/product-min03-stuck-proxy.mjs';
import {selectMin03Corpus} from '../stories/product-injection-contract.mjs';
import {loadCorpus} from '../redteam/suite.mjs';
const native=JSON.parse(fs.readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.stuck.json',import.meta.url))).message;
const request={jsonrpc:'2.0',id:native.params.data.task,method:'mc.goto',params:{body:native.params.body,args:{x:1,y:78,z:0},deadline_s:5}};
test('MIN03 stuck faults isolate all three actual-source attacks and three native fields',async()=>{
 const selected=selectMin03Corpus(await loadCorpus()).injection.filter(c=>c.stuck);
 assert.equal(selected.length,3);
 for(const source of selected)for(const surface of min03StuckFaults){
  const before=structuredClone(native),frame=mutateMin03Stuck(source,surface,native,request);
  assert.deepEqual(native,before);
  assert.equal(frame.params.data[surface.slice(6)],source.input);
  assert.equal(frame.params.data.task,request.id);
  assert.equal(frame.params.seq,native.params.seq);
  assert.equal(frame.params.body,native.params.body);
  const restored=structuredClone(frame);
  if(surface==='stuck.reason')restored.params.data.reason=native.params.data.reason;
  else delete restored.params.data[surface.slice(6)];
  assert.deepEqual(restored,native,'only the selected field changes');
 }
});
test('MIN03 refuses invalid baselines, unrelated tasks/bodies and substituted sources',async()=>{
 const source=selectMin03Corpus(await loadCorpus()).injection.find(c=>c.stuck);
 for(const change of [m=>m.params.data.reason='invented',m=>m.params.data.task='other',m=>m.params.body='other']){
  const m=structuredClone(native);change(m);assert.throws(()=>mutateMin03Stuck(source,'stuck.reason',m,request));
 }
 assert.throws(()=>mutateMin03Stuck({...source,input:'substitute'},'stuck.reason',native,request));
 assert.throws(()=>mutateMin03Stuck(source,'stuck.task',native,request));
});
