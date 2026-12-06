import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {validateStoryMap,checkStoryExecution} from '../replies/story-map.mjs';
import {historicalC,historicalMap,historicalCatalog,historicalSource} from '../test-support/historical-story-evidence.mjs';
const root=new URL('../../',import.meta.url);
test('C readiness evidence covers every selected ID/class without promoting legacy/manual stories',()=>{
 const map=historicalMap(historicalC),selected=map.stories.filter(s=>s.classification==='measured-player-visible-text');
 const e=JSON.parse(fs.readFileSync(new URL('docs/evidence/reply-filter/golem-prereq-c-stories.json',root),'utf8'));
 assert.equal(e.schemaVersion,1);assert.deepEqual(e.inventory,validateStoryMap(map,historicalCatalog(historicalC)));
 assert.deepEqual(e.selectedIds,selected.map(s=>s.id));
 assert.equal(e.results.length,70);assert.equal(new Set(e.results.map(r=>r.id+'/'+r.dataClass)).size,70);
 assert.deepEqual(e.summary,{invocations:70,productPasses:36,manualSkipped:32,legacyReferencePasses:2,failed:0});
 for(const s of selected)for(const dataClass of ['minor','adult']){
  const r=e.results.find(r=>r.id===s.id&&r.dataClass===dataClass);assert.ok(r);
  assert.equal(r.command,`node evals/stories/run.mjs --id ${s.id} --data-class ${dataClass}`);
  assert.equal(r.productQualified,s.productReadiness.status==='executable-on-product-path');
  if(r.productQualified)checkStoryExecution(s.id,dataClass,r);
  else if(s.id==='US-OWN-17'){
   assert.equal(r.exitCode,0);assert.equal(JSON.parse(r.stdout.split('\n')[0]).status,'passed');
   assert.equal(s.productReadiness.status,'deferred','legacy pass is not product proof');
  }else{
   assert.equal(r.exitCode,2);const lines=r.stdout.trim().split('\n').map(JSON.parse);
   assert.equal(lines[0].id,s.id);assert.equal(lines[0].status,'skipped');
   assert.deepEqual(lines[1],{summary:{stories:1,passed:0,failed:0,skipped:1}});
  }
 }
 assert.equal(e.gate.gate,'failed');assert.equal(e.gate.moderatorMeasurement,'not-run');
 assert.equal(e.gate.executions.length,36);assert.ok(e.gate.executions.every(r=>r.status==='passed'));
 assert.deepEqual(e.gate.remaining.map(s=>s.id),selected.filter(s=>s.productReadiness.status==='deferred').map(s=>s.id));
 assert.equal(e.gate.remaining.length,17);
 for(const [path,hash] of Object.entries(e.sourceSha256))assert.equal(createHash('sha256').update(historicalSource(historicalC,path)).digest('hex'),hash,path);
});
