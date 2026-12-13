import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {checkStoryExecution} from '../replies/story-map.mjs';
const root=new URL('../../',import.meta.url),revision='4c0b74d257909379e87cf68c844462f4f58b81b6';
test('D2 retains six real 4c0b74d public invocations, never relabelled current/full readiness',()=>{
 const rows=readFileSync(new URL('docs/evidence/reply-filter/d2-4c0b74d-public-stories.jsonl',root),'utf8').trim().split('\n').map(JSON.parse);
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'--','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','minds/basement-owner','evals/stories','evals/replies/story-map.json','stories/US-MIN-02.yaml','stories/US-MIN-04.yaml','stories/US-GOL-02.yaml'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
 assert.equal(rows.length,6);assert.equal(paths.length,636);const hashes=new Map();
 assert.deepEqual(rows.map(r=>r.id+'/'+r.dataClass).sort(),['US-MIN-02','US-MIN-04','US-GOL-02'].flatMap(id=>['minor','adult'].map(c=>id+'/'+c)).sort());
 for(const r of rows){
  assert.equal(r.sourceCommit,revision);assert.equal(r.command,`node evals/stories/run.mjs --id ${r.id} --data-class ${r.dataClass}`);
  checkStoryExecution(r.id,r.dataClass,r);assert.deepEqual(Object.keys(r.sourceSha256).sort(),paths);
  for(const [path,hash] of Object.entries(r.sourceSha256)){
   if(!hashes.has(path))hashes.set(path,createHash('sha256').update(execFileSync('git',['show',`${revision}:${path}`],{cwd:root})).digest('hex'));
   assert.equal(hash,hashes.get(path),path);
  }
 }
});
