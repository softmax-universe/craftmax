// Real source-pinned captures + authored gate controls, never a full35 pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {checkStoryExecution,loadStoryMap,fullReadiness} from '../replies/story-map.mjs';
const capture=JSON.parse(fs.readFileSync(new URL('../../docs/evidence/reply-filter/d2-70460d9b-min03-public.json',import.meta.url)));
test('MIN03 native public qualification retains both original class results and exact views',()=>{
 assert.equal(capture.sourceCommit,'70460d9b6487fea57866d403fd8c5581701dd581');
 assert.deepEqual(capture.runs.map(r=>r.dataClass),['minor','adult']);
 for(const run of capture.runs){
  assert.equal(run.command,`node evals/stories/run.mjs --id US-MIN-03 --data-class ${run.dataClass}`);
  checkStoryExecution('US-MIN-03',run.dataClass,{...run,error:null});
  const [wire,owner,server]=JSON.parse(run.stdout.split('\n')[0]).transcript.map(t=>t.observed);
  assert.deepEqual(wire,{sourceRows:237,policyRows:126,authorityGriefRows:36,observationRows:48,replanRows:27,nativeStateProbes:81,nativeResultProbes:72,nativeStuckProbes:9,semanticStuck:true});
  assert.deepEqual(owner,{private:true,shownControls:true,noAttackDispatch:true,noContact:true});
  assert.deepEqual(server,{negativeWorldUnchanged:true,positiveWorldExact:true,noDrops:true,auditMatched:true});
 }
});
test('complete membership requires all70 executions; mock success cannot waive any failed class',()=>{
 const map=loadStoryMap(),min=map.stories.find(s=>s.id==='US-MIN-03');
 assert.deepEqual(min.productReadiness,{status:'executable-on-product-path',blockers:[]});
 assert.equal(min.measurementStatus,'not-run');
 const calls=[];
 // Authored parser output only; explicitly not physical acceptance.
 const run=(id,dataClass)=>{
  calls.push(`${id}/${dataClass}`);
  return {exitCode:0,error:null,stdout:JSON.stringify({id,status:'passed',transcript:['wire','owner','server'].map((view,i)=>({step:i+1,view,ok:true,observed:{authored:true},expected:{authored:true}}))})+'\n'+JSON.stringify({summary:{stories:1,passed:1,failed:0,skipped:0}})};
 };
 const result=fullReadiness(map,{run});
 assert.equal(result.gate,'passed');assert.equal(result.executions.length,70);
 assert.equal(new Set(calls).size,70);assert.equal(result.inventory.measurements,0);
 assert.equal(result.moderatorMeasurement,'not-run');
 const failed=fullReadiness(map,{run:(id,cls)=>id==='US-MIN-03'&&cls==='adult'?{exitCode:143,error:null,stdout:''}:run(id,cls)});
 assert.equal(failed.gate,'failed');assert.deepEqual(failed.remaining.map(s=>s.id),['US-MIN-03']);
 assert.equal(failed.executions.length,70);
});
