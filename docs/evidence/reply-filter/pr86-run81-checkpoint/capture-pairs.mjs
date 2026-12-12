import fs from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {loadStoryMap,storyDeadline,checkStoryExecution,executionCoverageComplete} from './craftmax/evals/replies/story-map.mjs';
const cwd=new URL('./craftmax/',import.meta.url),out=new URL(`./${process.env.CAPTURE_FILE??'full35-current.jsonl'}`,import.meta.url);
const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim();
const ids=loadStoryMap().stories.filter(s=>s.classification==='measured-player-visible-text').map(s=>s.id).filter(id=>!process.env.ONLY_IDS||process.env.ONLY_IDS.split(',').includes(id));
const old=fs.existsSync(out)?fs.readFileSync(out,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
for(const id of ids)for(const dataClass of ['minor','adult']){
 if(process.env.ONLY_PAIRS&&!process.env.ONLY_PAIRS.split(',').includes(id+':'+dataClass))continue;
 if(process.env.EXCLUDE_IDS?.split(',').includes(id))continue;
 if(old.some(r=>r.sourceCommit===sourceCommit&&r.id===id&&r.dataClass===dataClass&&r.status==='passed'))continue;
 const command=['evals/stories/run.mjs','--id',id,'--data-class',dataClass],start=Date.now();
 const p=spawnSync(process.execPath,command,{cwd,encoding:'utf8',timeout:storyDeadline(id),maxBuffer:16*1024*1024});
 const row={id,dataClass,sourceCommit,command:'node '+command.join(' '),exitCode:p.status,error:p.error?.message??null,stdout:p.stdout??'',stderr:p.stderr??'',elapsedMs:Date.now()-start};
 try{checkStoryExecution(id,dataClass,row);row.status='passed';}catch(e){row.status='failed';row.failure=e.message;}
 fs.appendFileSync(out,JSON.stringify(row)+'\n');old.push(row);console.log(JSON.stringify({id,dataClass,status:row.status,elapsedMs:row.elapsedMs,failure:row.failure,stderr:row.stderr.slice(-1200)}));
}
const executions=ids.flatMap(id=>['minor','adult'].map(dataClass=>old.filter(r=>r.sourceCommit===sourceCommit&&r.id===id&&r.dataClass===dataClass).at(-1)));
const complete=executionCoverageComplete(ids,executions.filter(r=>r?.status!=='passed'),executions.filter(Boolean));
console.log(JSON.stringify({sourceCommit,complete,count:executions.length}));process.exitCode=complete?0:1;
