// Actual serial public CLI executions against the operator-owned disposable Paper.
// Run with Node 22+ and the exports from demo/server.sh env; never rehash old output.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {checkStoryExecution} from '../../../evals/replies/story-map.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const scopes=['adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'];
const snapshot=()=>Object.fromEntries(execFileSync('git',['ls-files',...scopes],{cwd:root,encoding:'utf8'}).trim().split('\n').sort().map(p=>[p,createHash('sha256').update(fs.readFileSync(new URL(p,new URL('../../../',import.meta.url)))).digest('hex')]));
const initial=snapshot();
const output=new URL('d1b-pr509-merge-product-stories.jsonl',import.meta.url);
assert(!fs.existsSync(output),'refusing to overwrite an existing capture');
// Exclusive reservation also retains failed prefixes outside the publish path.
const attempt=new URL('d1b-pr509-merge-attempt-product-stories.jsonl',import.meta.url);
const fd=fs.openSync(attempt,'wx');
let failed=0;
for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
 assert.deepEqual(snapshot(),initial,'source changed before execution');
 const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass];
 const start=Date.now();
 const r=spawnSync(process.execPath,args,{cwd:root,env:process.env,encoding:'utf8',timeout:300000,maxBuffer:16*1024*1024});
 const entry={id,dataClass,command:`node ${args.join(' ')}`,exitCode:r.status,error:r.error?.message??null,stdout:r.stdout??'',stderr:r.stderr??'',sourceSha256:initial};
 fs.writeSync(fd,JSON.stringify(entry)+'\n');
 assert.deepEqual(snapshot(),initial,'source changed during execution; retained output is not qualified');
 let validationError=null;try{assert.equal(entry.exitCode,0);assert.equal(entry.stderr,'');checkStoryExecution(id,dataClass,entry);}catch(e){validationError=e.message;failed++;}
 console.log(JSON.stringify({id,dataClass,exitCode:r.status,elapsedSeconds:(Date.now()-start)/1000,sourceFiles:Object.keys(initial).length,validationError}));
}
fs.fsyncSync(fd);fs.closeSync(fd);
if(!failed)fs.linkSync(attempt,output); // Publish only complete, validated runs; never overwrite.
console.log(JSON.stringify({invocations:6,failed}));process.exitCode=failed?1:0;