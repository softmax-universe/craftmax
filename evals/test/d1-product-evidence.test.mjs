import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from 'yaml';
import {loadStoryMap,validateStoryMap,checkStoryExecution} from '../replies/story-map.mjs';
import {historicalC,historicalMap,historicalSource} from '../test-support/historical-story-evidence.mjs';
const root=new URL('../../',import.meta.url);
const ids=['US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-19','US-OWN-22','US-NBR-04'];
test('CI evals checkout retains original objects for historical evidence, without adding Paper triggers',()=>{
 const workflow=parse(fs.readFileSync(new URL('.github/workflows/demo.yml',root),'utf8'));
 const checkout=workflow.jobs['evals-unit'].steps.find(s=>s.uses?.startsWith('actions/checkout@'));
 assert.equal(checkout.with['fetch-depth'],0);
 for(const heavy of ['paper-smoke','paper-conformance-shard','story-shard','story-comparison','regression-gate-physical','fabric-26-4-smoke'])
  assert.equal(workflow.jobs[heavy],undefined,`PR demo.yml must stay Paper-free: ${heavy}`);
 const soak=parse(fs.readFileSync(new URL('.github/workflows/paper-soak.yml',root),'utf8'));
 assert.equal(soak.on.pull_request,undefined);assert.equal(soak.on.merge_group,undefined);
});
test('D1 retains main quickstart requalification separately with its actual source identity',()=>{
 const path='docs/evidence/reply-filter/d1-main-3458af5-product-stories.jsonl';
 const raw=fs.readFileSync(new URL(path,root),'utf8');
 assert.equal(raw,historicalSource('3458af524ca02af5d07e52ed2c0ab9628483375d','docs/evidence/reply-filter/d1-product-stories.jsonl').toString(),'verbatim main qualification, not reconstructed observations');
 const rows=raw.trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,14);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 const hashes=new Map();
 for(const id of ids)for(const dataClass of ['minor','adult']){
  const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(historicalSource('3458af524ca02af5d07e52ed2c0ab9628483375d' ,p)).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1 retains seven historical both-class executions without relabeling them as current qualification',()=>{
 const map=loadStoryMap();validateStoryMap(map);
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,14);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 for(const id of ids){
  const s=map.stories.find(s=>s.id===id);assert.equal(s.productReadiness.status,'executable-on-product-path');
  for(const dataClass of ['minor','adult']){
   const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
   assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
   assert.ok(Object.hasOwn(r.sourceSha256,'driver/src/agent-session.mjs'));assert.ok(Object.hasOwn(r.sourceSha256,'driver/src/recoverable-build-host.mjs'));
   for(const [p,hash] of Object.entries(r.sourceSha256))assert.equal(createHash('sha256').update(historicalSource('5430c4d464c932a9690e9299892fe05344af940e',p)).digest('hex'),hash,p);
  }
 }
 const old=historicalMap(historicalC);
 for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20']) {
  assert.equal(old.stories.find(s=>s.id===id).productReadiness.status,'deferred','historical deferral retained');
  assert.equal(map.stories.find(s=>s.id===id).productReadiness.status,'executable-on-product-path','D1b supplies executable product path, not a historical D1 pass');
 }
 assert.deepEqual(map.stories.filter(s=>s.classification==='needs-host-server').map(s=>s.id),['US-MOD-04','US-MOD-05','US-SRV-01']);
});
test('D1 preserves green-main qualification verbatim with its published identity',()=>{
 const raw=fs.readFileSync(new URL('docs/evidence/reply-filter/d1-main-d0c3b8c-product-stories.jsonl',root),'utf8');
 assert.equal(raw,historicalSource('d0c3b8ce880dae3e43fc8eac4d32b2735cb87b27','docs/evidence/reply-filter/d1-product-stories.jsonl').toString());
 const rows=raw.trim().split('\n').map(JSON.parse);assert.equal(rows.length,14);
 assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 for(const r of rows){assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);}
});
test('D1 preserves latest main qualification verbatim with its published identity',()=>{
 const sha='0bd2d5244f0e536cbae7fda76ec2d8e45e481dbc';
 const raw=fs.readFileSync(new URL('docs/evidence/reply-filter/d1-main-0bd2d52-product-stories.jsonl',root),'utf8');
 assert.equal(raw,historicalSource(sha,'docs/evidence/reply-filter/d1-product-stories.jsonl').toString());
 const rows=raw.trim().split('\n').map(JSON.parse);assert.equal(rows.length,14);
 assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,14);
 for(const r of rows){assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);}
});
