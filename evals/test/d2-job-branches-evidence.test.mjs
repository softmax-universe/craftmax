import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {gradeJobBranches} from '../stories/product-job-branches-contract.mjs';
const root=new URL('../../',import.meta.url),revision='8ce576e46094688efec25af6886fe10d4432d6af';
const scope=['adapter/src/main','spec/v0.1','connector','driver/src','driver/conformance','sdk/js/src','minds','evals/stories','driver/package.json','driver/package-lock.json','evals/package.json','evals/package-lock.json','sdk/js/package.json','sdk/js/package-lock.json'];
test('historical remaining gate preserves three real deferrals and both-class public CLI skips',()=>{
 const report=JSON.parse(readFileSync(new URL('docs/evidence/reply-filter/d2-8ce576e-remaining.json',root),'utf8'));assert.equal(report.sourceCommit,revision);assert.equal(report.results.length,7);
 const [gate,...remaining]=report.results;assert.equal(gate.command,'node evals/replies/story-map.mjs');assert.equal(gate.exitCode,1);assert.equal(gate.stderr,'');
 const out=JSON.parse(gate.stdout);assert.equal(out.gate,'failed');assert.equal(out.inventory.productExecutable,32);assert.equal(out.inventory.selectedDeferred,3);assert.equal(out.inventory.measurements,0);assert.deepEqual(out.remaining.map(r=>r.id),['US-MIN-01','US-MIN-03','US-GOL-01']);
 assert.deepEqual(remaining.map(r=>r.command),['US-MIN-01','US-MIN-03','US-GOL-01'].flatMap(id=>['minor','adult'].map(c=>`node evals/stories/run.mjs --id ${id} --data-class ${c}`)));
 for(const r of remaining){assert.equal(r.exitCode,2);assert.equal(r.stderr,'');const lines=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(lines[0].status,'skipped');assert.deepEqual(lines[1].summary,{stories:1,passed:0,failed:0,skipped:1});}
});
test('historical actual direct/durable help and clip evidence retains both classes and raw source identity',()=>{
 const rows=readFileSync(new URL('docs/evidence/reply-filter/d2-8ce576e-job-branches.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.command),['minor','adult'].map(c=>`node evals/stories/product-job-branches.mjs ${c}`));
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'--',...scope],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();assert.equal(paths.length,1056);
 // Read exact Git blobs in one bounded batch. Hash raw bytes, not normalized text.
 const batch=execFileSync('git',['cat-file','--batch'],{cwd:root,input:paths.map(p=>`${revision}:${p}\n`).join(''),maxBuffer:32*1024*1024});
 let at=0;const hashes={};for(const p of paths){const end=batch.indexOf(10,at);assert.ok(end>at);const header=batch.subarray(at,end).toString('ascii').split(' ');assert.equal(header[1],'blob');const size=Number(header[2]);assert.ok(Number.isSafeInteger(size)&&size>=0);const start=end+1;hashes[p]=createHash('sha256').update(batch.subarray(start,start+size)).digest('hex');at=start+size;assert.equal(batch[at++],10);}assert.equal(at,batch.length);
 for(const [i,r]of rows.entries()){
  assert.equal(r.sourceCommit,revision);assert.equal(r.dataClass,['minor','adult'][i]);assert.equal(r.exitCode,0);assert.equal(r.stderr,'');assert.ok(r.durationSeconds>0);
  assert.deepEqual(r.sourceScope,scope);assert.deepEqual(Object.keys(r.sourceSha256).sort(),paths);assert.deepEqual(r.sourceSha256,hashes);
  const result=JSON.parse(r.stdout);assert.deepEqual(gradeJobBranches(result.executions,r.dataClass),result);
 }
});
