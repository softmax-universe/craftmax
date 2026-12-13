import fs from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {loadStoryMap,storyDeadline,checkStoryExecution} from './craftmax/evals/replies/story-map.mjs';
const root=new URL('./craftmax/',import.meta.url);
const shard=Number(process.argv[2]);
const selected=loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text').map(s=>s.id);
const d1=['US-OWN-05','US-OWN-07','US-OWN-20'];
const ids=shard===0?d1:selected.filter(id=>!d1.includes(id)).filter((id,i)=>i%8===shard-1);
const manifest=execFileSync('git',['ls-files','adapter/src/main','spec/v0.1','driver/src','minds/core','minds/reply-filter','evals/stories','stories/US-OWN-05.yaml','stories/US-OWN-07.yaml','stories/US-OWN-20.yaml','evals/replies/story-map.json'],{cwd:root,encoding:'utf8'}).trim().split('\n').sort();
const sourceSha256=Object.fromEntries(manifest.map(p=>[p,createHash('sha256').update(fs.readFileSync(new URL(p,root))).digest('hex')]));
const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const file=new URL(`./capture-${shard}.jsonl`,import.meta.url);
const prior=fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
let failed=0;
for(const id of ids)for(const dataClass of ['minor','adult']){
 const retained=prior.find(r=>r.id===id&&r.dataClass===dataClass&&r.exitCode===0&&JSON.stringify(r.sourceSha256)===JSON.stringify(sourceSha256));
 if(retained){checkStoryExecution(id,dataClass,retained);console.log(`${id}/${dataClass} retained source-matching pass`);continue;}
 const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass];
 const start=new Date().toISOString();
 const r=spawnSync(process.execPath,args,{cwd:root,env:process.env,encoding:'utf8',timeout:storyDeadline(id),maxBuffer:4*1024*1024});
 const row={id,dataClass,command:`node ${args.join(' ')}`,exitCode:r.status,error:r.error?.message??null,stdout:r.stdout??'',stderr:r.stderr??'',sourceSha256,gitSha:sha,startedAt:start,endedAt:new Date().toISOString()};
 fs.appendFileSync(file,JSON.stringify(row)+'\n');
 try{checkStoryExecution(id,dataClass,row);console.log(`${id}/${dataClass} passed`);}catch(e){failed++;console.log(`${id}/${dataClass} FAILED: ${e.message}`);}
}
process.exitCode=failed?1:0;
