import fs from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {checkStoryExecution} from './evals/replies/story-map.mjs';
const paths=execFileSync('git',['ls-files','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{encoding:'utf8'}).trim().split('\n').sort();
const manifest=()=>Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(fs.readFileSync(p)).digest('hex')]));
const sourceSha256=manifest(),file=process.env.TMPDIR+'/d1b-pr229-candidate.jsonl';
fs.writeFileSync(file,'',{flag:'wx'});
for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
 const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass];
 const r=spawnSync(process.execPath,args,{env:process.env,encoding:'utf8',timeout:390000,maxBuffer:8*1024*1024});
 const row={id,dataClass,command:`node ${args.join(' ')}`,exitCode:r.status,error:r.error?.message??null,stdout:r.stdout??'',stderr:r.stderr??'',sourceSha256};
 fs.appendFileSync(file,JSON.stringify(row)+'\n');
 console.log(JSON.stringify({id,dataClass,exitCode:r.status,error:row.error,stderr:row.stderr}));
 assert.deepEqual(manifest(),sourceSha256,'source unchanged during capture');
 checkStoryExecution(id,dataClass,row);assert.equal(row.stderr,'');
}
console.log('All six source-bound executions passed: '+file);
