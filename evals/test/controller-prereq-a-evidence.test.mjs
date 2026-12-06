import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const evidence=load('../../docs/evidence/reply-filter/controller-prereq-a-public-stories.json');
import {historicalA,historicalMap} from '../test-support/historical-story-evidence.mjs';
const map=historicalMap(historicalA);
const ids=[...[2,3,4,5,6,7,9,11,12,14,15,19,22].map(n=>`US-OWN-${String(n).padStart(2,'0')}`),
 ...[1,2,3,4,5].map(n=>`US-MIN-0${n}`),...[2,3,4].map(n=>`US-NBR-0${n}`),
 'US-OWN-08',...[1,2,3,4].map(n=>`US-VIL-0${n}`)];
const deferred=['US-OWN-05','US-OWN-07','US-OWN-11','US-OWN-15','US-OWN-19','US-OWN-22',
 'US-MIN-01','US-MIN-02','US-MIN-03','US-MIN-04','US-MIN-05','US-NBR-04'];
test('fresh controller acceptance covers every requested ID/class without promoting deferrals',()=>{
 assert.match(evidence.sourceBase,/^[0-9a-f]{40}$/);
 assert.equal(evidence.repositoryId,1485699517);
 assert.equal(evidence.results.length,52);
 const keys=new Set();
 for(const id of ids)for(const dataClass of ['minor','adult']){
  const rows=evidence.results.filter(r=>r.id===id&&r.dataClass===dataClass);
  assert.equal(rows.length,1,`${id}/${dataClass}`);
  const r=rows[0];keys.add(`${id}/${dataClass}`);
  const skipped=deferred.includes(id),entry=map.stories.find(s=>s.id===id);
  assert.equal(entry.storyExecutable,!skipped);
  assert.equal(entry.measurementStatus,'not-run');
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);
  assert.equal(r.exitCode,skipped?2:0);
  assert.equal(r.result.id,id);
  assert.equal(r.result.status,skipped?'skipped':'passed');
  assert.deepEqual(r.summary,{stories:1,passed:skipped?0:1,failed:0,skipped:skipped?1:0});
  if(skipped){assert.ok(r.result.reason);assert.deepEqual(r.result.transcript,[]);}
  else {
   assert.deepEqual(new Set(r.result.transcript.map(s=>s.view)),new Set(['wire','owner','server']));
   assert.ok(r.result.transcript.every(s=>s.ok===true));
  }
 }
 assert.equal(keys.size,evidence.results.length);
 assert.deepEqual(evidence.summary,{requestedIds:26,classes:['minor','adult'],invocations:52,
  passed:28,failed:0,deferred:24,uniqueDeferredIds:12});
 for(const id of ['US-MOD-04','US-MOD-05','US-SRV-01'])
  assert.equal(map.stories.find(s=>s.id===id).classification,'needs-host-server');
});
