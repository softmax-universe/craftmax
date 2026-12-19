import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkStoryExecution} from '../replies/story-map.mjs';
import {historicalSourceHashes} from '../test-support/historical-source-hashes.mjs';
const root=new URL('../../',import.meta.url);
test('D1b retains c689628 executions with their original full source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-c689628-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=historicalSourceHashes(fileURLToPath(root),'c6896285601cbdde9698013dff5139b88a77e649',rows.flatMap(r=>Object.keys(r.sourceSha256)));
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves a211774 integration executions with their original complete source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-main-a211774-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=historicalSourceHashes(fileURLToPath(root),'cc26a1dcf8281c9328d9b37fac26ea4806e044ad',rows.flatMap(r=>Object.keys(r.sourceSha256)));
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-cleanup review executions without relabeling their source',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-3094a35-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=historicalSourceHashes(fileURLToPath(root),'3094a3530c3cc382a721e4d8d2e8b6d80fb09f87',rows.flatMap(r=>Object.keys(r.sourceSha256)));
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
test('D1b preserves pre-merchant executions at their original exact source identity',()=>{
 const rows=fs.readFileSync(new URL('docs/evidence/reply-filter/d1b-97b2d8f-product-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const hashes=historicalSourceHashes(fileURLToPath(root),'97b2d8f5453700d565cbdd55496a00118b777ab0',rows.flatMap(r=>Object.keys(r.sourceSha256)));
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  for(const [p,hash] of Object.entries(r.sourceSha256)){
   assert.equal(hashes.get(p),hash,p);
  }
 }
});
const retainedSources=[
 ['main-before-PR511-conflict-requalification','58880afc','d1b-main-58880afc-product-stories.jsonl'],
 ['PR594-before-server-event-evidence','d405e1cc','d1b-pr594-before-server-events.jsonl'],
 ['main-before-director-evidence-isolation','862751fd','d1b-main-862751fd-product-stories.jsonl'],
 ['before-pip-latency','905f510e','d1b-before-pip-latency-product-stories.jsonl'],
 ['before-area-batching','416f6c67','d1b-before-area-batching-product-stories.jsonl'],
 ['before-Factory-speech','94f78351','d1b-before-factory-speech-product-stories.jsonl'],
 ['PR284-before-current-main-requalification','5ca243a5','d1b-pr284-a2ea0f1f-product-stories.jsonl'],
 ['PR284-prior-canonical','9e2ddf21','d1b-9e2ddf21-product-stories.jsonl'],
 ['main-before-local-helper-spawn','486b6edf','d1b-main-486b6edf-product-stories.jsonl'],
 ['PR400-before-D2-main-integration','f636e858','d1b-pr400-f636e858-product-stories.jsonl'],
 ['PR399-before-PTT-HUD-main-integration','be7d0649','d1b-pr399-be7d0649-product-stories.jsonl'],
 ['main-before-Flightdeck-310-integration','3ca86d58','d1b-main-3ca86d58-product-stories.jsonl'],
 ['PR86-before-main-27acdd46-integration','6ac6fdea7f8d3f9da4652df79cc63f0f82927fb0','d1b-pr86-6ac6fdea-product-stories.jsonl'],
 ['PR86-before-021916c7','954bcd370e6c48f04403b526169515e2daa5f866','d1b-main-954bcd37-product-stories.jsonl'],
 ['PR86-before-e29dd38','f3091b3e6a2abb478b7684def64a823e889756b1','d1b-e29dd38-pre-requalification-product-stories.jsonl'],
 ['PR86-before-Paper-26.4-merge','249c4811','d1b-pr86-249c4811-product-stories.jsonl'],
 ['PR399-before-main-27acdd46-integration','48a19d1dfd41cce7a693297237e330fc436c0b20','d1b-pr399-48a19d1d-product-stories.jsonl'],
 ['before-general-entity-movement','0af493ec','d1b-pre-entity-movement-product-stories.jsonl'],
 ['PR86-before-main-be7d0649-integration','32808a9504b65922861669cb2c4da715d0e9c0d0','d1b-pr86-32808a95-product-stories.jsonl'],
 ['main-before-PR86-integration','be7d06491937c371b148039b24acd5662972cff2','d1b-main-be7d0649-product-stories.jsonl'],
 ['PR370-before-area-snake-main-integration','bfbbf2e6d1eeb27ff5704f5274f4e08621415078','d1b-pr370-bfbbf2e6-product-stories.jsonl'],
 ['main-before-Paper-26.4-regression-repair-integration','124fcc99','d1b-main-124fcc99-product-stories.jsonl'],
 ['PR370-before-latest-main-integration','c506992794a2883d5e307d48c00192cbf4896451','d1b-pr370-c5069927-product-stories.jsonl'],
 ['PR370-before-delayed-entity-adoption-repair','5d5b79289cf5ce83cff268b3380ccd73083f0803','d1b-pr370-5d5b7928-product-stories.jsonl'],
 ['main-before-Paper-26.4-regression-repair','8ea30e6a108effbd21de5d20b9bd55b5448ba8c6','d1b-main-8ea30e6a-product-stories.jsonl'],
 ['main-before-entity-movement-integration','27acdd46','d1b-main-27acdd46-product-stories.jsonl'],
 ['main-before-Paper-26.4-upgrade','77167dbf','d1b-main-77167dbf-product-stories.jsonl'],
 ['main-before-RCON-dispatch-custody','2464a1e3','d1b-main-2464a1e3-product-stories.jsonl'],
 ['main-before-final-PR263-shape-fanout-integration','434db478','d1b-main-434db478-product-stories.jsonl'],
 ['PR263-before-lamp-repair','567b5bab7cfe8f5b191c809e88dbcd75ce589b74','d1b-pr263-567b5bab-product-stories.jsonl'],
 ['PR263-before-final-main-integration','a6bfba887fd868ebea73fb238affd5e7c9e7c321','d1b-pr263-a6bfba88-product-stories.jsonl'],
 ['main-before-final-PR263-integration','dc9a64a7','d1b-main-dc9a64a7-product-stories.jsonl'],
 ['PR263-before-delayed-piston-repair','ab8dcae6fd0dd2d553e3c8e04058685891a07193','d1b-pr263-ab8dcae6-product-stories.jsonl'],
 ['main-before-PR263-structure-integration','114fe6a266aef14a7da189b35d04ba96b3693b0d','d1b-main-114fe6a2-product-stories.jsonl'],
 ['main-before-PR263-final-requalification','6d4d76a7fc2061fa24c1236dcf75dcc559cb6f24','d1b-main-6d4d76a-product-stories.jsonl'],
 ['PR263-before-native-authority-repair','5d537d6a8523ebcc963cbb76b28f9c9dcaed6da5','d1b-pr263-5d537d6-product-stories.jsonl'],
 ['PR263-before-gaze-integration','9dfb126d6623ce28b41459699e9f58d07442c3f5','d1b-pr263-9dfb126-product-stories.jsonl'],
 ['PR263-before-torch-repair','53fd45d54dd67b2c71553e485f861d61ed388d1a','d1b-pr263-53fd45d5-product-stories.jsonl'],
 ['PR263-before-roof-main-integration','53ff532d13e9f6da3d183a6d33979c3cd08ff568','d1b-pr263-53ff532d-product-stories.jsonl'],
 ['pre-recipe eddd1b3','eddd1b391700c1aeb9d994d2c399122602c1e277','d1b-eddd1b3-product-stories.jsonl'],
 ['pre-HUD','1a9a4bb9c001e530a4db94f8ddc0bbe22e72369d','d1b-main-1a9a4bb-product-stories.jsonl'],
 ['pre-instant-dig','e4951a6017a9ed80d54a48170abf163e142087c6','d1b-main-e4951a6-product-stories.jsonl'],
 ['pre-MCP-resource','2670ec1bb45aaa59fb22a6105a3c31c9e4b28ee4','d1b-2670ec1b-product-stories.jsonl'],
 ['pre-bubble','78ac388c92c21a61d06e4dff3e7100bc3818b10f','d1b-78ac388c-product-stories.jsonl'],
 ['roof-before-final-main-integration','e07d778b','d1b-roof-e07d778b.jsonl'],
 ['main-before-final-roof-integration','e4d0700d','d1b-main-e4d0700d.jsonl'],
 ['roof-before-final-active-fence','9d2fd6bf','d1b-9d2fd6bf-product-stories.jsonl'],
 ['roof-before-structure-integration','bca96132114621e81fec2c128417d4c8e5431d98','d1b-bca96132-product-stories.jsonl'],
 ['main-before-structure-roof-integration','ebae85d0edad42e1a862182bcf297b1744ffaac2','d1b-main-ebae85d-product-stories.jsonl'],
 ['roof-before-final-ci-repair','a93e95bf29bdc837ae9978f1513e5f6e2c7bd3cf','d1b-a93e95bf-product-stories.jsonl'],
 ['roof-before-dec11-integration','ad4db382be184524b3b1e5fc549aa0ff0b150e44','d1b-roof-ad4db382-product-stories.jsonl'],
 ['main-before-dec11-roof-integration','6d4d76a7fc2061fa24c1236dcf75dcc559cb6f24','d1b-main-6d4d76a7-product-stories.jsonl'],
 // Abbreviated Git object ID avoids a high-entropy credential false positive.
 ['roof-before-gaze-integration','98dc0f73','d1b-98dc0f73-product-stories.jsonl'],
 ['main-before-gaze-roof-integration','29e5699b4a2c137b93f5723fc2693615ee8541a9','d1b-main-29e5699b-product-stories.jsonl'],
 ['roof-before-mood-integration','11079524b3b98db705f4ebcb1f7ecde48fbd5fe6','d1b-11079524-product-stories.jsonl'],
 ['roof-before-transport-integration','6df1b2401008e413a192c9debedab935a2283770','d1b-6df1b240-product-stories.jsonl'],
 ['roof-before-live-skill-integration','0d8f59e515f1d4a50bce480598abb691254d91c4','d1b-0d8f59e5-product-stories.jsonl'],
 ['live-skill-before-roof-integration','039843ad868bb2235ed61c40574d1300e1728808','d1b-039843ad-product-stories.jsonl'],
 ['pre-roof-approach-repair','64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91','d1b-64e08e4f-product-stories.jsonl'],
 ['pre-connector-auth-and-presence','233de3a8','d1b-233de3a-product-stories.jsonl'],
 ['main-before-roof-integration','04d07d79313faf227ffb81354170294966196641','d1b-main-04d07d79-product-stories.jsonl'],
 ['PR313-before-latest-main','dc4433b6b7bb897a66d1acb5737425c2cd8e4d18','d1b-dc4433b-product-stories.jsonl'],
 ['main-before-latest-PR313','62700dd3e068d4c0b2c0cdda60bfc171ebe5f53c','d1b-62700dd-product-stories.jsonl'],
 ['PR313-before-presence-integration','d6350d9d28d4a6cd92df38bed7cdc03bc1b5d427','d1b-d6350d9-product-stories.jsonl'],
 ['main-before-PR313-integration','04d07d79313faf227ffb81354170294966196641','d1b-04d07d7-product-stories.jsonl'],
 ['pre-PR313-live-loop','e7facd4dcb81baebf0dbdf4c363eaf3a8c9b7471','d1b-e7facd4-product-stories.jsonl'],
 ['pre-creative-held','64e08e4f8fffe6f1c9ad91aeed4b79b936d30b91','d1b-pre-creative-held-product-stories.jsonl'],
 ['roof-before-creative-held-integration','6cba453d10926ba92c36f5c4463f82b41bcfb8cd','d1b-6cba453d-product-stories.jsonl'],
 ['creative-held-before-roof-integration','e7facd4dcb81baebf0dbdf4c363eaf3a8c9b7471','d1b-pre-roof-integration-product-stories.jsonl'],
 ['pre-survival-break-main-repair','731a78156b8a2f3069a63e791e312f65012f1e1d','d1b-731a7815-product-stories.jsonl'],
 ['pre-claim-radius-main-repair','a6c6ba91c037fda38796a9ca2b89644d1f782d79','d1b-a6c6ba91-product-stories.jsonl'],
 ['PR182-before-main','000722abb770332f1ca9276b35d197b7c1c0ea40','d1b-pr182-pre-main-product-stories.jsonl'],
 ['pre-clear-air-repair','eb93706114481139504066a04cd9c49123a145e7','d1b-eb937061-product-stories.jsonl'],
 ['pre-MCP-resource-repair','eb4ce3d3ed69bb97221f073992f4c3a59964ed3c','d1b-eb4ce3d-product-stories.jsonl'],
 ['pre-bubbles-and-placement-repair','a9b3eac4b0ae80f71f7375f8b01304821cb8e237','d1b-a9b3eac-product-stories.jsonl'],
 ['pre-owner-teardown-repair','baf02abd','d1b-baf02abd-product-stories.jsonl'],
 ['pre-PR86-dec12-integration','2464a1e36089d2c00011533f8f4f7b3266918c2c','d1b-2464a1e3-product-stories.jsonl'],
 ['main-before-PR260-block-state-integration','81d3416a','d1b-81d3416a-product-stories.jsonl'],
 ['main-before-PR260-after-RCON-requalification','8ee18f31','d1b-main-8ee18f31-product-stories.jsonl'],
 ['PR1173-before-spatial-query-integration','5b6246ae33546ed3466371e88dcb178654941c9a','d1b-pr1173-product-stories.jsonl'],
 ['PR1206-before-stair-route-integration','ad95296b271fdcb31258b510fb83d60b2eebd014','d1b-main-ad95296b-fresh-product-stories.jsonl'],
];
test('D1b retained source table has unique labels and evidence files',()=>{
 for(const column of [0,2])assert.equal(new Set(retainedSources.map(r=>r[column])).size,retainedSources.length);
});
for(const [label,sha,file] of retainedSources)test(`D1b preserves ${label} executions with their complete original source identity`,()=>{
 const rows=fs.readFileSync(new URL(`docs/evidence/reply-filter/${file}`,root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',sha,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const hashes=historicalSourceHashes(fileURLToPath(root),sha,manifest);
 for(const r of rows){
  assert.equal(r.stderr,'');checkStoryExecution(r.id,r.dataClass,r);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete historical source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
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
 ['04d07d79313faf227ffb81354170294966196641','d1b-product-stories.jsonl','0ff1b5801cfe42c212d0d014b709a658d85adff8'],
 // Preserve the real pre-watchdog executions before current-source requalification.
 ['209e5e10','d1b-product-stories.jsonl','209e5e10'],
 // Preserve the real post-watchdog executions before the Fabric flight source change (#488).
 ['72b78a9cfd3721f86ecb02c91e1ac83fb0d44b2b','d1b-product-stories.jsonl','cf2bf4ee7d42289efd658f0d531d1f93b5cf156b'],
 // Retain planner resilience qualification before main's newer Fabric capture.
 ['3c3a1eb1','d1b-product-stories.jsonl','3c3a1eb1'],
 // Preserve Fabric-flight qualification before the reflex/navigation integration.
 ['b7261d9b','d1b-product-stories.jsonl','f3ccd9b35'],
 // Preserve the client-adapter schema capture before merged reflex requalification.
 ['7f39b067','d1b-product-stories.jsonl','c5430eaf'],
 // Preserve reflex integration qualification before perception's wire-schema changes.
 ['dcf220bf','d1b-product-stories.jsonl','d405e1cc'],
 // Preserve perception integration before main's director provenance changes.
 ['518a9ae6','d1b-product-stories.jsonl','518a9ae6'],
 // Keep waterline qualification before director evidence-isolation integration.
 ['7c5db929','d1b-product-stories.jsonl','7c5db929'],
 // Preserve actual spawn-schema executions before integrating newer main sources.
 ['258f511e','d1b-product-stories.jsonl','258f511e'],
 // Preserve main's reflex integration qualification before the combined-source capture.
 ['d405e1cc','d1b-product-stories.jsonl','d405e1cc'],
 ['29b55458','d1b-product-stories.jsonl','29b55458'],
 ['be72f383','d1b-product-stories.jsonl','be72f383'],
 // Preserve the real prior capture before Flightdeck retirement/main integration.
 ['cd72173b','d1b-product-stories.jsonl','cd72173b'],
 // Preserve actual Flightdeck-retirement executions before server-event integration.
 ['9b049890','d1b-product-stories.jsonl','af2284ce'],
 // Preserve actual server-event executions before the piston provenance correction.
 ['bd5d1590','d1b-product-stories.jsonl','bd5d1590'],
 // Preserve retirement qualification before optional hazard source integration.
 ['f599028b','d1b-product-stories.jsonl','f599028b'],
 // Preserve pre-provenance capture at its original source identity.
 ['0dc628f6','d1b-product-stories.jsonl','d26f71bf'],
 // Conflict integration retains both original manifests before fresh merged-source captures.
 ['b10ec98a','d1b-product-stories.jsonl','b10ec98a'],
 ['0dc628f6','d1b-product-stories.jsonl','0dc628f6'],
 // Preserve both original capture sets before conflict-only integration with #1068.
 ['1bb25e13','d1b-product-stories.jsonl','1bb25e13'],
 ['5b616704','d1b-product-stories.jsonl','5b616704'],
 // Preserve real prior captures at their original source identities.
 ['437c08f7','d1b-product-stories.jsonl','437c08f7'],
 ['d2a01b65','d1b-product-stories.jsonl','d2a01b65'],
 ['211e4598','d1b-product-stories.jsonl','211e4598'],
 ['7467d495','d1b-product-stories.jsonl','7467d495'],
 ['defc55f7','d1b-product-stories.jsonl','defc55f7'],
 // Preserve main's provenance capture before perception wire integration.
 ['650b1658','d1b-product-stories.jsonl','650b1658'],
 // Preserve provenance-overlay qualification before the world-tape schema addition.
 ['53d26b5b','d1b-product-stories.jsonl','53d26b5b'],
 // Preserve main's real executions before mesh port selection requalification.
 ['68345936','d1b-pre-gol01-ports-product-stories.jsonl'],
 // Preserve both branches' qualifications before this main integration.
 ['ee16dbf9','d1b-product-stories.jsonl','ee16dbf9'],
 ['77ce4832','d1b-product-stories.jsonl','77ce4832'],
 ['50c424951','d1b-product-stories.jsonl','50c424951'],
 // Preserve perception qualification before the world-tape schema integration.
 ['62985f6b','d1b-product-stories.jsonl','3db5c334'],
 // Retain historical world-tape, waterline and pre-Fabric-parity executions.
 ['7c359247','d1b-product-stories.jsonl','42a5605e'],
 ['1f48d23f','d1b-product-stories.jsonl','fd4130de'],
 ['1da9ac59','d1b-product-stories.jsonl','1da9ac59'],
 ['70d71708','d1b-product-stories.jsonl','70d71708'],
 ['28e2f2d','d1b-product-stories.jsonl','68045c5'],
 // Preserve #909's qualification before #512 added the server-health source/schema.
 ['8857739e47fc16e4f89b2b4d775c5d7a38df7a73','d1b-product-stories.jsonl','8857739e47fc16e4f89b2b4d775c5d7a38df7a73'],
 // Preserve main's #926 recapture before mesh port selection requalification.
 ['387992ba48754665576a929aa41f5bd29bce2773','d1b-product-stories.jsonl','387992ba48754665576a929aa41f5bd29bce2773'],
 // Preserve approved fountain qualification before clearAir batching integration.
 ['566e6b38','d1b-product-stories.jsonl','566e6b38'],
 // Preserve both sides of the dig-provenance integration before genuine combined-source requalification.
 ['370e261b','d1b-product-stories.jsonl','370e261b'],
 ['42a5605e7','d1b-product-stories.jsonl','42a5605e7'],
 ['52f5fdd7','d1b-product-stories.jsonl','52f5fdd7'],
 // Preserve main's recording before dig-provenance integration.
 ['c0e6ad7b','d1b-product-stories.jsonl','c0e6ad7b'],
 // Preserve #926 main capture before perception/container-memory integration.
 // Preserve the real capture made before the #908 placement-rails and StructureQuery source integration.
 ['d50f36b70','d1b-product-stories.jsonl','d50f36b70'],
 // Preserve the real capture made before #553 added the reflex-policy/kill-switch adapter sources.
 ['d843fafa','d1b-product-stories.jsonl','d843fafa'],
 // Preserve both integrated parents before fresh combined-source qualification.
 ['0af26b57','d1b-product-stories.jsonl','0af26b57'],
 // Preserve the dig-provenance branch capture before the latest main integration.
 ['7a68be608','d1b-product-stories.jsonl','7a68be608'],
 // Preserve the real capture made before PR #511 client-adapter placement schema sources (conflict integration).
 ['8673f596','d1b-product-stories.jsonl','8673f596'],
 // Preserve both pre-integration captures; only fresh combined-source executions are current.
 ['ec6b6723','d1b-product-stories.jsonl','ec6b6723'],
 ['474147fd','d1b-product-stories.jsonl','474147fd'],
 // Preserve main's capture before the PR594 server-evidence (Hello policyRevision / AuditEvents) sources.
 ['8673f5964','d1b-product-stories.jsonl','8673f5964'],
 // Preserve both prior real capture sets before the post-#979 mesh-port integration.
 ['a11bac646','d1b-product-stories.jsonl','a11bac646'],
 ['76112eea','d1b-product-stories.jsonl','76112eea'],
 // Preserve both exact-source capture sets before the latest main integration.
 ['81d99c2b9','d1b-product-stories.jsonl','81d99c2b9'],
 ['3a9180abb','d1b-product-stories.jsonl','3a9180abb'],
 // Preserve the real pre-AreaWork integration capture before refreshing assembled sources.
 ['0da518ff5','d1b-product-stories.jsonl','0da518ff5'],
 // Preserve the real capture made before #1027/#1030 changed AreaWork and StructureQuery sources.
 ['95aec5f74','d1b-product-stories.jsonl','95aec5f74'],
 // Preserve main's #979 fresh capture before perception/container-memory integration.
 ['95aec5f7','d1b-product-stories.jsonl','95aec5f7'],
 // Preserve both sides of the conflict-only main integration before fresh executions.
 ['aaec30b8','d1b-product-stories.jsonl','aaec30b8'],
 ['3a9180ab','d1b-product-stories.jsonl','3a9180ab'],
 // Preserve the real capture made before #1027/#1030 changed AreaWork and StructureQuery sources.
 // Preserve both branches' real captures before conflict-only integration.
 ['506d25a0a','d1b-product-stories.jsonl','506d25a0a'],
 // Preserve both real captures before PR707's conflict-only main integration.
 ['20a654203','d1b-product-stories.jsonl','20a654203'],
 ['7c61708a5','d1b-product-stories.jsonl','7c61708a5'],
 // Preserve both exact-source capture sets before this #572 integration requalification.
 ['15406fa17','d1b-product-stories.jsonl','15406fa17'],
 ['51c5d6d1b','d1b-product-stories.jsonl','51c5d6d1b'],
 ['cfe0e6d8c','d1b-product-stories.jsonl','cfe0e6d8c'],
 ['a91d55505','d1b-product-stories.jsonl','a91d55505'],
 ['a0ef74bf9','d1b-product-stories.jsonl','a0ef74bf9'],
 // Preserve main's #1068 capture and this branch's pre-integration capture before fresh combined-source executions.
 ['01a248ccb088e3ed9382677957fd5707638a2310','d1b-product-stories.jsonl','01a248ccb088e3ed9382677957fd5707638a2310'],
 ['04ceb1158','d1b-product-stories.jsonl','04ceb1158'],
 ['8a1bb7da2','d1b-product-stories.jsonl','8a1bb7da2'],
 // Preserve PR594's real capture on the previous merged sources and main's PR594 capture.
 ['743670a0f','d1b-product-stories.jsonl','743670a0f'],
 ['a46d9ac49','d1b-product-stories.jsonl','a46d9ac49'],
 // Preserve this branch's capture before the PR594 server-evidence integration.
 ['1c14f9791','d1b-product-stories.jsonl','1c14f9791'],
 ['3861f0772','d1b-product-stories.jsonl','3861f0772'],
 // Preserve main's later real captures and this branch's capture before the next integration.
 ['266da22b6','d1b-product-stories.jsonl','266da22b6'],
 // Preserve the two real captures before this conflict-only source integration.
 ['3e95d822','d1b-product-stories.jsonl','3e95d822'],
 ['4b0068e','d1b-product-stories.jsonl','4b0068e'],
 // Preserve both branches' executions before the hallway/NO_PATH integration.
 ['ab001595','d1b-product-stories.jsonl','ab001595'],
 ['5b616704','d1b-product-stories.jsonl','5b616704'],
 // Preserve main's real captures before the PR594 server-evidence sources were integrated.
 ['01a248ccb','d1b-product-stories.jsonl','01a248ccb'],
 // Preserve PR707's run-59/exact-head capture and main's PR991/PR594 captures before the final integration recapture.
 ['bd840f2e4','d1b-product-stories.jsonl','bd840f2e4'],
 // Preserve both original capture sets before conflict-only integration with main after #594.
 ['fec713698','d1b-product-stories.jsonl','fec713698'],
 // Preserve both real captures before conflict-only integration after #991/#1133.
 ['4b743117','d1b-product-stories.jsonl','4b743117'],
 ['8c264340','d1b-product-stories.jsonl','b09fd36a'],
 // Preserve both real capture sets (PR991 pre-main-merge, main PR594-merged) before the PR991/main integration recapture.
 ['a56fd4bd9','d1b-product-stories.jsonl','a56fd4bd9'],
 // Preserve PR707's run-63 capture before main's #1142 integration and the claims-mutation fixture repair.
 ['1fe192c7e','d1b-product-stories.jsonl','1fe192c7e'],
 // Preserve run-64's real executions before main's claims-mutation integration.
 ['8a683535f','d1b-product-stories.jsonl','8a683535f'],
 // Preserve run-65's capture before the final integration recapture.
 ['995ae8eaa','d1b-product-stories.jsonl','995ae8eaa'],
 // Preserve PR707's run-66 capture and main's #1152 capture before this conflict-only integration recapture.
 ['3153e8322','d1b-product-stories.jsonl','3153e8322'],
 ['cc20f60c','d1b-product-stories.jsonl','be4250030']
])test(`D1b retains historical ${original} exact-source executions without relabeling them current`,()=>{
 const manifest=execFileSync('git',['ls-tree','-r','--name-only',original,'--','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:fileURLToPath(root),encoding:'utf8'}).trim().split('\n').sort();
 const path=`docs/evidence/reply-filter/${artifact}`;
 const raw=artifactRef?execFileSync('git',['show',`${artifactRef}:${path}`],{cwd:fileURLToPath(root),encoding:'utf8'}):fs.readFileSync(new URL(path,root),'utf8');
 const rows=raw.trim().split('\n').map(JSON.parse);
 const hashes=historicalSourceHashes(fileURLToPath(root),original,manifest);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.id+'/'+r.dataClass)).size,6);
 for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
  const r=rows.find(r=>r.id===id&&r.dataClass===dataClass);assert.ok(r,`${id}/${dataClass}`);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${id} --data-class ${dataClass}`);
  assert.equal(r.stderr,'');checkStoryExecution(id,dataClass,r);
  for(const p of ['driver/src/agent-session.mjs','driver/src/roof-host.mjs','driver/src/small-jobs-host.mjs','minds/core/small-jobs.js','spec/v0.1/ops/mc.give.json','adapter/src/main/java/com/softmax/craftmax/adapter/paper/ContainerWorld.java'])assert.ok(r.sourceSha256[p],p);
  assert.deepEqual(Object.keys(r.sourceSha256).sort(),manifest,'complete reviewed source manifest');
  for(const [p,hash] of Object.entries(r.sourceSha256)){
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