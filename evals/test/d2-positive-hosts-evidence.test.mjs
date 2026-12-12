import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {hostPositiveCases,gradeHostPositive} from '../stories/product-positive-hosts-contract.mjs';
const root=new URL('../../',import.meta.url),revision='f0cb498b7ebb629f476bb559955dfcdbc5f67b8a';
test('historical f0cb498 full gate remains failed with exact three deferred IDs and six actual skips',()=>{
 const report=JSON.parse(readFileSync(new URL('docs/evidence/reply-filter/d2-f0cb498-remaining.json',root),'utf8'));
 assert.equal(report.sourceCommit,revision);assert.equal(report.results.length,7);
 const [gate,...remaining]=report.results;assert.equal(gate.command,'node evals/replies/story-map.mjs');assert.equal(gate.exitCode,1);assert.equal(gate.stderr,'');
 const out=JSON.parse(gate.stdout);assert.equal(out.gate,'failed');assert.equal(out.inventory.productExecutable,32);assert.equal(out.inventory.selectedDeferred,3);assert.equal(out.inventory.measurements,0);
 assert.deepEqual(out.remaining.map(r=>r.id),['US-MIN-01','US-MIN-03','US-GOL-01']);
 const commands=['US-MIN-01','US-MIN-03','US-GOL-01'].flatMap(id=>['minor','adult'].map(cls=>`node evals/stories/run.mjs --id ${id} --data-class ${cls}`));
 assert.deepEqual(remaining.map(r=>r.command),commands);
 for(const r of remaining){assert.equal(r.exitCode,2);assert.equal(r.stderr,'');const lines=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(lines[0].status,'skipped');assert.deepEqual(lines[1].summary,{stories:1,passed:0,failed:0,skipped:1});}
});
const scope=['adapter/src/main','spec/v0.1','connector','driver/src','driver/conformance','sdk/js/src','minds','evals/stories','driver/package.json','driver/package-lock.json','evals/package.json','evals/package-lock.json','sdk/js/package.json','sdk/js/package-lock.json'];
test('both-class real missing-host and independent GUI/quest controls pin actual source, not MIN01 readiness',()=>{
 const rows=readFileSync(new URL('docs/evidence/reply-filter/d2-f0cb498-host-positives.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 const commands=['minor','adult'].flatMap(cls=>[
  `node evals/stories/product-positive-hosts.mjs ${cls}`,
  ...['US-OWN-08','US-OWN-11','US-OWN-22','US-VIL-01','US-VIL-03'].map(id=>`node evals/stories/run.mjs --id ${id} --data-class ${cls}`)
 ]);
 assert.equal(rows.length,12);assert.deepEqual(rows.map(r=>r.command),commands);
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'--',...scope],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();assert.equal(paths.length,1052);
 const hashes=new Map();
 for(const r of rows){
  assert.equal(r.sourceCommit,revision);assert.equal(r.exitCode,0);assert.equal(r.stderr,'');assert.ok(r.durationSeconds>0);
  assert.deepEqual(r.sourceScope,scope);assert.deepEqual(Object.keys(r.sourceSha256).sort(),paths);
  for(const [p,h] of Object.entries(r.sourceSha256)){
   if(!hashes.has(p))hashes.set(p,createHash('sha256').update(execFileSync('git',['show',`${revision}:${p}`],{cwd:root})).digest('hex'));
   assert.equal(h,hashes.get(p),p);
  }
  if(r.command.includes('product-positive-hosts.mjs')){
   const result=JSON.parse(r.stdout);assert.equal(result.scope,'missing host controls; NOT exhaustive MIN01');
   assert.deepEqual(result.executions.map(e=>e.kind),Object.keys(hostPositiveCases));
   const ids=[];
   for(const e of result.executions){
    assert.equal(e.passed,true);assert.equal(e.dataClass,r.dataClass);assert.equal(e.scope,'missing positive host controls; NOT exhaustive MIN01');
    gradeHostPositive(e.kind,{...e,limit:128,foreign:[],shown:e.texts});
    assert.equal(e.wireIds.length,e.methods.length);ids.push(...e.wireIds);
    for(const k of ['wireAuditMatched','exactWorld','noDrops'])assert.equal(e[k],true);
   }
   assert.equal(ids.length,20);assert.equal(new Set(ids).size,20);
  }else{
   const lines=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(lines.length,2);
   assert.equal(lines[0].id,r.command.split(' --id ')[1].split(' ')[0]);assert.equal(lines[0].status,'passed');
   assert.deepEqual(lines[0].transcript.map(t=>[t.view,t.ok]),[['wire',true],['owner',true],['server',true]]);
   assert.deepEqual(lines[1].summary,{stories:1,passed:1,failed:0,skipped:0});
  }
 }
});
