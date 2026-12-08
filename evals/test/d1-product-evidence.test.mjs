import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from 'yaml';
import {loadStoryMap,validateStoryMap,checkStoryExecution} from '../replies/story-map.mjs';
import {historicalC,historicalMap} from '../test-support/historical-story-evidence.mjs';
const root=new URL('../../',import.meta.url);
const ids=['US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-19','US-OWN-22','US-NBR-04'];
test('CI evals checkout retains original objects for historical evidence, without adding Paper triggers',()=>{
 const workflow=parse(fs.readFileSync(new URL('.github/workflows/demo.yml',root),'utf8'));
 const checkout=workflow.jobs['evals-unit'].steps.find(s=>s.uses?.startsWith('actions/checkout@'));
 assert.equal(checkout.with['fetch-depth'],0);
 assert.equal(workflow.jobs.changes.steps.find(s=>s.id==='filter').run.includes('echo "full_suite=false"'),true);
});
test('D1 requalification is explicit Linux execution with owned Paper cleanup, not a heavy PR trigger',()=>{
 const workflow=parse(fs.readFileSync(new URL('.github/workflows/d1-requalification.yml',root),'utf8'));
 assert.equal(Object.hasOwn(workflow.on,'pull_request'),false);
 assert.deepEqual(workflow.on.push.branches,['qualify/d1-*']);
 assert.ok(Object.hasOwn(workflow.on,'workflow_dispatch'));
 assert.equal(workflow.permissions.contents,'read');
 const job=workflow.jobs['d1-product-stories'];
 assert.equal(job['runs-on'],'ubuntu-latest');
 assert.ok(job['timeout-minutes']>0&&job['timeout-minutes']<=45);
 const run=job.steps.find(s=>s.run?.includes('node evals/stories/d1-evidence.mjs'));
 assert.ok(run.run.startsWith("trap 'demo/server.sh down' EXIT\n"));
 assert.ok(run.run.includes('demo/server.sh up'));
 assert.ok(run.run.includes('node --test evals/test/d1-product-evidence.test.mjs'));
 assert.ok(job.steps.some(s=>s.if==='always()'&&s.run==='demo/server.sh down'));
 const upload=job.steps.find(s=>s.uses?.startsWith('actions/upload-artifact@'));
 assert.equal(upload.if,'always()');
 assert.ok(upload.with.path.includes('docs/evidence/reply-filter/d1-product-stories.jsonl'));
});
test('D1 retains all seven exact both-class positive product story executions at current source',()=>{
 const map=loadStoryMap();validateStoryMap(map);
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,14);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 for(const id of ids){
  const s=map.stories.find(s=>s.id===id);assert.equal(s.productReadiness.status,'executable-on-product-path');
  for(const dataClass of ['minor','adult']){
   const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
   assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
   assert.ok(Object.hasOwn(r.sourceSha256,'driver/src/agent-session.mjs'));assert.ok(Object.hasOwn(r.sourceSha256,'driver/src/recoverable-build-host.mjs'));
   for(const [p,hash] of Object.entries(r.sourceSha256))assert.equal(createHash('sha256').update(fs.readFileSync(new URL(p,root))).digest('hex'),hash,p);
  }
 }
 const old=historicalMap(historicalC);
 for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])assert.deepEqual(map.stories.find(s=>s.id===id),old.stories.find(s=>s.id===id),`${id}: out of scope, leave deferred`);
 assert.deepEqual(map.stories.filter(s=>s.classification==='needs-host-server').map(s=>s.id),['US-MOD-04','US-MOD-05','US-SRV-01']);
});
