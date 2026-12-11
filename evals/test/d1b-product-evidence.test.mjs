import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkStoryExecution} from '../replies/story-map.mjs';
const root=new URL('../../',import.meta.url);
test('D1b retains c689628 executions with their original full source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-c689628-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`c6896285601cbdde9698013dff5139b88a77e649:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves a211774 integration executions with their original complete source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-a211774-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`cc26a1dcf8281c9328d9b37fac26ea4806e044ad:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-cleanup review executions without relabeling their source',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-3094a35-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`3094a3530c3cc382a721e4d8d2e8b6d80fb09f87:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-merchant executions at their original exact source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-97b2d8f-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`97b2d8f5453700d565cbdd55496a00118b777ab0:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-recipe eddd1b3 executions with their complete original source identity',()=>{
 const sha='eddd1b391700c1aeb9d994d2c399122602c1e277';
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-eddd1b3-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-HUD executions with their complete original source identity',()=>{
 const sha='1a9a4bb9c001e530a4db94f8ddc0bbe22e72369d';
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-1a9a4bb-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-instant-dig executions with their complete original source identity',()=>{
 const sha='e4951a6017a9ed80d54a48170abf163e142087c6';
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-e4951a6-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-MCP-resource executions with their complete original source identity',()=>{
 const sha='2670ec1bb45aaa59fb22a6105a3c31c9e4b28ee4';
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-2670ec1b-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-bubble executions with their complete original source identity',()=>{
 const sha='78ac388c92c21a61d06e4dff3e7100bc3818b10f';
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-78ac388c-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
for(const [label,sha,file] of [
 ['main-before-PR86-021916c7-integration','954bcd370e6c48f04403b526169515e2daa5f866','d1b-main-954bcd37-product-stories.jsonl'],
 ['PR86-before-e29dd38-requalification','f3091b3e6a2abb478b7684def64a823e889756b1','d1b-e29dd38-pre-requalification-product-stories.jsonl'],
 ['PR313-before-latest-main','dc4433b6b7bb897a66d1acb5737425c2cd8e4d18','d1b-dc4433b-product-stories.jsonl'],
 ['main-before-latest-PR313','62700dd3e068d4c0b2c0cdda60bfc171ebe5f53c','d1b-62700dd-product-stories.jsonl'],
 ['PR313-before-presence-integration','d6350d9d28d4a6cd92df38bed7cdc03bc1b5d427','d1b-d6350d9-product-stories.jsonl'],
 ['main-before-PR313-integration','04d07d79313faf227ffb81354170294966196641','d1b-04d07d7-product-stories.jsonl'],
 ['pre-PR313-live-loop','e7facd4dcb81baebf0dbdf4c363eaf3a8c9b7471','d1b-e7facd4-product-stories.jsonl'],
 // Historical Git object identity, not a credential (git show 233de3a8).
 ['pre-connector-and-presence','233de3a8a384d67f9c5c2025f5c376d83a567892','d1b-233de3a-product-stories.jsonl'],
 ['pre-creative-held','64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91','d1b-pre-creative-held-product-stories.jsonl'],
 ['pre-survival-break-main-repair','731a78156b8a2f3069a63e791e312f65012f1e1d','d1b-731a7815-product-stories.jsonl'],
 ['pre-claim-radius-main-repair','a6c6ba91c037fda38796a9ca2b89644d1f782d79','d1b-a6c6ba91-product-stories.jsonl'],
 ['PR182-before-main','000722abb770332f1ca9276b35d197b7c1c0ea40','d1b-pr182-pre-main-product-stories.jsonl'],
 ['pre-clear-air-repair','eb93706114481139504066a04cd9c49123a145e7','d1b-eb937061-product-stories.jsonl'],
 ['pre-MCP-resource-repair','eb4ce3d3ed69bb97221f073992f4c3a59964ed3c','d1b-eb4ce3d-product-stories.jsonl'],
 ['pre-bubbles-and-placement-repair','a9b3eac4b0ae80f71f7375f8b01304821cb8e237','d1b-a9b3eac-product-stories.jsonl'],
])test(`D1b preserves ${label} executions with their complete original source identity`,()=>{
 const rows=fs.readFileSync(new URL(`docs/evidence/reply-filter/${file}`,root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${sha}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b retains exact-source product executions for all three IDs and both authenticated classes',()=>{
 const manifest=execFileSync('git',['ls-files','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
  const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);
  assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
  for(const p of ['driver/src/agent-session.mjs','driver/src/roof-host.mjs','driver/src/small-jobs-host.mjs','minds/core/small-jobs.js','spec/v0.1/ops/mc.give.json','adapter/src/main/java/com/softmax/craftmax/adapter/paper/ContainerWorld.java'])assert.ok(r.sourceSha256[p],p);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete reviewed source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256))assert.equal(createHash('sha256').update(fs.readFileSync(new URL(p,root))).digest('hex'),hash,p);
  if(id==='US-OWN-05'){
   const result=r.stdout.trim().split('\n').map(JSON.parse).find(s=>s.id===id);
   const m=result.transcript.find(t=>t.view==='wire').observed.measurements;
   assert.equal(m.length,2);assert.deepEqual(new Set(m.map(x=>x.mode)),new Set(['required','optional']));
   for(const x of m){assert.equal(x.addedRttMs,150);assert.ok(x.blocksPerMin>=(x.mode==='required'?120:150));}
  }
 }
});


// Preserve PR86 historical captures independently of current-main qualification.
for(const [original,artifact,artifactRef] of [
 ['08aad7d71c5b2f94092dbac9c4cc5611c6a3a4f4','d1b-08aad7d-product-stories.jsonl'],
 ['08662454a24e6510c84ec3933986405cbd6a52d8','d1b-08662454-product-stories.jsonl'],
 // Preserve both source identities; merge integration does not requalify executions.
 ['1a9a4bb9c001e530a4db94f8ddc0bbe22e72369d','d1b-main-1a9a4bb-product-stories.jsonl'],
 // #229 requalified these six captures at its exact source; older captures remain in Git.
 ['6e251afb1ae0ff3f6e5dbd3fc178f65cc669bdec','d1b-6e251afb-product-stories.jsonl'],
 ['e4951a6017a9ed80d54a48170abf163e142087c6','d1b-main-e4951a6-product-stories.jsonl'],
 ['2670ec1bb45aaa59fb22a6105a3c31c9e4b28ee4','d1b-2670ec1b-product-stories.jsonl'],
 ['78ac388c92c21a61d06e4dff3e7100bc3818b10f','d1b-78ac388c-product-stories.jsonl'],
 ['eb93706114481139504066a04cd9c49123a145e7','d1b-eb937061-product-stories.jsonl'],
 ['eb4ce3d3ed69bb97221f073992f4c3a59964ed3c','d1b-eb4ce3d-product-stories.jsonl'],
 ['a9b3eac4b0ae80f71f7375f8b01304821cb8e237','d1b-a9b3eac-product-stories.jsonl'],
 // Retain the older capture from Git; main replaced this artifact, not its history.
 ['2ea0174313a199c2e19a88e75b0dc113f944d2bd','d1b-product-stories.jsonl','2ea0174313a199c2e19a88e75b0dc113f944d2bd'],
 ['000722abb770332f1ca9276b35d197b7c1c0ea40','d1b-pr182-pre-main-product-stories.jsonl'],
 // These captures predate newer main and D2 runtime changes; they are not current qualification.
 ['a6c6ba91c037fda38796a9ca2b89644d1f782d79','d1b-a6c6ba91-product-stories.jsonl'],
 ['731a78156b8a2f3069a63e791e312f65012f1e1d','d1b-731a7815-product-stories.jsonl'],
 ['64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91','d1b-pre-creative-held-product-stories.jsonl'],
 ['039843ad868bb2235ed61c40574d1300e1728808','d1b-product-stories.jsonl','16f79826'],
 ['233de3a8a384d67f9c5c2025f5c376d83a567892','d1b-233de3a-product-stories.jsonl'],
 // Main refreshes the current capture; retain the reviewed historical bytes.
 ['04d07d79313faf227ffb81354170294966196641','d1b-product-stories.jsonl','0ff1b5801cfe42c212d0d014b709a658d85adff8']
])test(`D1b retains historical ${original} exact-source executions without relabeling them current`,()=>{
 const hashes=new Map();
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',original,'--','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const path=`docs/evidence/reply-filter/${artifact}`;
 const raw=artifactRef?execFileSync('git',['show',`${artifactRef}:${path}`],{cwd:fileURLToPath(root),encoding:'utf8'}):fs.readFileSync(new URL(path,root),'utf8');
 const rows=raw.trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
  const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);
  assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
  for(const p of ['driver/src/agent-session.mjs','driver/src/roof-host.mjs','driver/src/small-jobs-host.mjs','minds/core/small-jobs.js','spec/v0.1/ops/mc.give.json','adapter/src/main/java/com/softmax/craftmax/adapter/paper/ContainerWorld.java'])assert.ok(r.sourceSha256[p],p);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete reviewed source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${original}:${p}`],{cwd:fileURLToPath(root)})).digest('hex'));
   assert.equal(hashes.get(p),hash,p);
  }
  if(id==='US-OWN-05'){
   const result=r.stdout.trim().split('\n').map(JSON.parse).find(s=>s.id===id);
   const m=result.transcript.find(t=>t.view==='wire').observed.measurements;
   assert.equal(m.length,2);assert.deepEqual(new Set(m.map(x=>x.mode)),new Set(['required','optional']));
   for(const x of m){assert.equal(x.addedRttMs,150);assert.ok(x.blocksPerMin>=(x.mode==='required'?120:150));}
  }
 }
});