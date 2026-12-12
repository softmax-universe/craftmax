import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {positiveStages,gradePositiveStage} from '../stories/product-positive-contract.mjs';
const root=new URL('../../',import.meta.url);
const scope=['adapter/src/main','spec/v0.1','driver/src','driver/conformance','sdk/js/src','minds','evals/stories','driver/package.json','driver/package-lock.json','evals/package.json','evals/package-lock.json','sdk/js/package.json','sdk/js/package-lock.json'];
for(const [revision,count,artifact] of [
 ['f316200fb73f2734b18e594ea1f7ac8f9d3063bc',884,'d2-f316200-positive.jsonl'],
 ['8ae20b836d1b05134accea5124e59e0ecbba8a27',888,'d2-8ae20b8-positive.jsonl']
])test(`both-class ${revision} fixed/program diagnostics pin actual source and labels, not MIN01 readiness`,()=>{
 const rows=readFileSync(new URL(`docs/evidence/reply-filter/${artifact}`,root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.dataClass),['minor','adult']);
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'--',...scope],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();assert.equal(paths.length,count);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.sourceCommit,revision);assert.equal(r.exitCode,0);assert.equal(r.stderr,'');assert.equal(r.command,`node evals/stories/product-positive.mjs ${r.dataClass}`);
  assert.deepEqual(r.sourceScope,scope);assert.deepEqual(Object.keys(r.sourceSha256).sort(),paths);
  for(const [p,h] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${revision}:${p}`],{cwd:root})).digest('hex'));
   assert.equal(h,hashes.get(p),p);
  }
  const actual=JSON.parse(r.stdout);assert.equal(actual.dataClass,r.dataClass);assert.equal(actual.scope,'positive fixed+program producer diagnostics; NOT exhaustive MIN01 readiness');assert.equal(actual.modelCalls,6);
  assert.deepEqual(actual.executions.map(e=>e.id),positiveStages.map(s=>s.id));
  const ids=[];
  for(const e of actual.executions){
   assert.equal(e.passed,true);gradePositiveStage(e.id,{...e,limit:128,privateLines:[],shownLines:e.texts});
   assert.equal(e.wireIds.length,e.methods.length);ids.push(...e.wireIds);
  }
  assert.equal(ids.length,16);assert.equal(new Set(ids).size,16);
  assert.deepEqual(actual.follow,{confirmed:true,code:'deadline_reached',oneUse:true});
  assert.deepEqual(actual.program,{observedGoal:true,physicalActions:5,comeObserved:true});
  for(const key of ['private','wireAuditMatched','exactWorld','noDrops'])assert.equal(actual[key],true,key);
 }
});
