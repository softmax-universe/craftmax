// Source-pinned historical capture checks, not a fresh Paper/full35 pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkStoryExecution,loadStoryMap,fullReadiness} from '../replies/story-map.mjs';
const capture=JSON.parse(fs.readFileSync(new URL('../../docs/evidence/reply-filter/d2-227cd94-gol01-public.json',import.meta.url)));
test('GOL01 bounded native public captures retain both classes without rewriting source identity',()=>{
 assert.equal(capture.sourceCommit,'227cd94c84569197aa0945bde0ef520ef5d299fa');
 assert.deepEqual(capture.runs.map(r=>r.dataClass).sort(),['adult','minor']);
 for(const run of capture.runs){
  assert.equal(run.command,`node evals/stories/run.mjs --id US-GOL-01 --data-class ${run.dataClass}`);
  checkStoryExecution('US-GOL-01',run.dataClass,{exitCode:run.exitCode,error:null,stdout:run.stdout.map(JSON.stringify).join('\n')});
  const [wire,owner,server]=run.stdout[0].transcript.map(t=>t.observed);
  assert.equal(wire.crossings,2);assert.equal(wire.wireActions,488);assert.equal(wire.fullInventory,true);
  assert.equal(owner.private,true);assert.equal(owner.movingOwnerFollow,true);
  assert.equal(server.worlds,2);assert.equal(server.conserved,138);assert.equal(server.oneBody,true);
 }
});
test('GOL01 executable registration still requires every selected story/class execution',()=>{
 const map=loadStoryMap(),gol=map.stories.find(r=>r.id==='US-GOL-01');
 assert.equal(gol.productReadiness.status,'executable-on-product-path');
 assert.deepEqual(gol.productReadiness.blockers,[]);assert.equal(gol.profile,'basement-mesh');
 assert.equal(gol.measurementStatus,'not-run');
 let calls=0;const result=fullReadiness(map,{run(){calls++;throw Error('authored missing execution, not a native result');}});
 assert.equal(calls,70);assert.equal(result.gate,'failed');
 assert.equal(result.remaining.length,35);assert.equal(result.executions.length,70);
 assert.equal(result.selectedIds.length,35);assert.equal(result.moderatorMeasurement,'not-run');
});
