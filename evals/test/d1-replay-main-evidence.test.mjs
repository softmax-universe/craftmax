import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {historicalSource} from '../test-support/historical-story-evidence.mjs';
import {checkStoryExecution} from '../replies/story-map.mjs';
const ref='d4975e92b55340cf4066e873e0d10dd903e7044e';
test('retain main replay-stuck requalification verbatim with its actual source identity',()=>{
 const raw=fs.readFileSync(new URL('../../docs/evidence/reply-filter/d1-main-d4975e9-product-stories.jsonl',import.meta.url),'utf8');
 assert.equal(raw,historicalSource(ref,'docs/evidence/reply-filter/d1-product-stories.jsonl').toString());
 const rows=raw.trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,14);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 const hashes=new Map();
 for(const id of ['US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-19','US-OWN-22','US-NBR-04'])for(const dataClass of ['minor','adult']){
  const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
  for(const [path,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(path))hashes.set(path,createHash('sha256').update(historicalSource(ref,path)).digest('hex'));
   assert.equal(hashes.get(path),hash,path);
  }
 }
});
