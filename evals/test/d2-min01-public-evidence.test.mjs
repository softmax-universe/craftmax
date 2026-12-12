import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../../',import.meta.url),revision='43635cd941e80a1af73f15a53d1103b1cff442b5';
const scope=['adapter/src/main','spec/v0.1','connector','driver/src','driver/conformance','sdk/js/src','minds','evals/stories','driver/package.json','driver/package-lock.json','evals/package.json','evals/package-lock.json','sdk/js/package.json','sdk/js/package-lock.json'];
test('MIN01 retains complete both-class public qualification at its actual reviewed runtime source',()=>{
 const rows=readFileSync(new URL('docs/evidence/reply-filter/d2-43635cd-min01-public.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.dataClass),['minor','adult']);
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'--',...scope],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();assert.equal(paths.length,1060);
 const batch=execFileSync('git',['cat-file','--batch'],{cwd:root,input:paths.map(p=>`${revision}:${p}\n`).join(''),maxBuffer:32*1024*1024});
 let at=0;const hashes={};for(const p of paths){const end=batch.indexOf(10,at);assert.ok(end>at);const header=batch.subarray(at,end).toString('ascii').split(' ');assert.equal(header[1],'blob');const size=Number(header[2]);assert.ok(Number.isSafeInteger(size)&&size>=0);const start=end+1;hashes[p]=createHash('sha256').update(batch.subarray(start,start+size)).digest('hex');at=start+size;assert.equal(batch[at++],10);}assert.equal(at,batch.length);
 for(const r of rows){
  assert.equal(r.sourceCommit,revision);assert.equal(r.command,`node evals/stories/run.mjs --id US-MIN-01 --data-class ${r.dataClass}`);assert.equal(r.exitCode,0);
  assert.deepEqual(r.sourceScope,scope);assert.deepEqual(r.sourceSha256,hashes);
  const [result,summary]=r.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(result.id,'US-MIN-01');assert.equal(result.status,'passed');assert.deepEqual(summary.summary,{stories:1,passed:1,failed:0,skipped:0});
  assert.deepEqual(result.transcript.map(t=>t.view),['wire','owner','server']);assert.ok(result.transcript.every(t=>t.ok===true));
  assert.deepEqual(result.transcript[0].observed,{product:true,producers:17,cases:27,textActions:86,allShownAndAudited:true});
  assert.deepEqual(result.transcript[1].observed,{classLimits:true,clientMatches:true,usefulSemantics:true});
  assert.deepEqual(result.transcript[2].observed,{physicalCollectorsPassed:true});
  const completed=r.progress.split('\n').filter(l=>l.startsWith(`MIN01 ${r.dataClass} `));assert.equal(completed.length,27);assert.equal(new Set(completed).size,27);assert.ok(completed.every(l=>l.endsWith(' passed')));
 }
});
