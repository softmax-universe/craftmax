import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {historicalB,historicalSource} from '../test-support/historical-story-evidence.mjs';
const root=new URL('../../',import.meta.url);
const file=new URL('docs/evidence/reply-filter/lifecycle-prereq-b-stories.json',root);
test('lifecycle B evidence covers both classes and distinguishes legacy/manual from product passes',()=>{
 const e=JSON.parse(historicalSource(historicalB,'docs/evidence/reply-filter/lifecycle-prereq-b-stories.json'));
 assert.equal(e.schemaVersion,1);
 assert.deepEqual(e.productQualifiedIds,['US-OWN-13','US-OWN-23','US-VIL-05']);
 assert.deepEqual(e.summary,{invocations:36,productQualifiedInvocations:6,legacyReferencePassed:2,manualDeferred:28,failed:0});
 assert.equal(e.results.length,36);assert.equal(new Set(e.results.map(r=>r.id+'/'+r.dataClass)).size,36);
 const ids=['US-OWN-13','US-OWN-17','US-OWN-18','US-OWN-20','US-OWN-23','US-VIL-05','US-OWN-05','US-OWN-07','US-OWN-11','US-OWN-15','US-OWN-19','US-OWN-22','US-MIN-01','US-MIN-02','US-MIN-03','US-MIN-04','US-MIN-05','US-NBR-04'];
 for(const id of ids)for(const dataClass of ['minor','adult']){
  const r=e.results.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);
  assert.equal(r.productQualified,e.productQualifiedIds.includes(id));
  const parsed=r.stdout.trim().split('\n').map(JSON.parse),summary=parsed.at(-1).summary;
  assert.equal(parsed[0].id,id);assert.equal(r.stderr,'');
  if(r.productQualified||id==='US-OWN-17'){
   assert.equal(r.exitCode,0);assert.equal(parsed[0].status,'passed');
   assert.deepEqual(summary,{stories:1,passed:1,failed:0,skipped:0});
   assert.deepEqual(parsed[0].transcript.map(t=>t.view),['wire','owner','server']);
   assert.ok(parsed[0].transcript.every(t=>t.ok));
  }else{
   assert.equal(r.exitCode,2);assert.equal(parsed[0].status,'skipped');
   assert.deepEqual(summary,{stories:1,passed:0,failed:0,skipped:1});
  }
 }
 for(const [path,hash] of Object.entries(e.sourceSha256))assert.equal(createHash('sha256').update(historicalSource(historicalB,path)).digest('hex'),hash,path);
});
