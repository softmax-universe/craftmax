import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {checkStoryExecution} from '../evals/replies/story-map.mjs';
const paths=execFileSync('git',['ls-files','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{encoding:'utf8'}).trim().split('\n').sort();
const manifest=()=>Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(fs.readFileSync(p)).digest('hex')]));
const sourceSha256=manifest();
const out=process.env.TMPDIR+'/d1b-final.jsonl';
fs.writeFileSync(out,'');
for(const id of ['US-OWN-05','US-OWN-07','US-OWN-20'])for(const dataClass of ['minor','adult']){
 console.log('START',id,dataClass,new Date().toISOString());
 if(JSON.stringify(manifest())!==JSON.stringify(sourceSha256))throw Error('source changed before execution');
 const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass];
 const p=spawnSync(process.execPath,args,{encoding:'utf8',timeout:300000,maxBuffer:16*1024*1024});
 const r={id,dataClass,command:'node '+args.join(' '),sourceSha256,exitCode:p.status,stdout:p.stdout??'',stderr:p.stderr??'',error:p.error?.message??null};
 fs.appendFileSync(out,JSON.stringify(r)+'\n');
 fs.appendFileSync(process.env.TMPDIR+'/d1b-source-checks.jsonl',JSON.stringify({id,dataClass,before:sourceSha256,after:manifest()})+'\n');
 checkStoryExecution(id,dataClass,r);
 if(r.stderr)throw Error('nonempty stderr');
 if(JSON.stringify(manifest())!==JSON.stringify(sourceSha256))throw Error('source changed during execution');
 console.log('PASS',id,dataClass);
}
console.log('PASS all six exact-source executions',out);
