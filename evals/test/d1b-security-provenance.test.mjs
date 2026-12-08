// Exhaustive provenance for the single line flagged by GitGuardian incident 42747904.
// This does not claim access to its private detector substring or alter the incident.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const show=ref=>execFileSync('git',['show',ref],{cwd});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('GitGuardian flagged evidence line contains only proven source hashes and public failure metadata',()=>{
 const raw=show('3094a3530c3cc382a721e4d8d2e8b6d80fb09f87:docs/evidence/reply-filter/d1b-d0c3b8c-before-trace-fix.jsonl');
 const {sourceSha256,...metadata}=JSON.parse(raw);
 assert.deepEqual(metadata,{
  id:'US-OWN-05',dataClass:'minor',command:'node evals/stories/run.mjs --id US-OWN-05 --data-class minor',exitCode:1,error:null,
  stdout:JSON.stringify({id:'US-OWN-05',status:'failed',reason:'Expected values to be strictly equal:\n\n0 !== 1\n',transcript:[]})+'\n'+JSON.stringify({summary:{stories:1,passed:0,failed:1,skipped:0}})+'\n',stderr:''
 });
 const revision='a7d720257b4759c7bb10529699207420b565278f';
 const paths=execFileSync('git',['ls-tree','-r','--name-only',revision,'adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd,encoding:'utf8'}).trim().split('\n').sort();
 assert.equal(paths.length,621);assert.deepEqual(Object.keys(sourceSha256).sort(),paths);
 for(const [path,hash] of Object.entries(sourceSha256))assert.equal(hash,sha(show(`${revision}:${path}`)),path);
});
