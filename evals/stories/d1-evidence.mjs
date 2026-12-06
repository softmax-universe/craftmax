// Serial exact public CLI invocations on an explicitly owned disposable Paper.
// Records real output only; no recordings, provider choice or synthetic results.
import fs from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../../',import.meta.url));
export const ids=['US-OWN-11','US-OWN-15','US-OWN-17','US-OWN-18','US-OWN-19','US-OWN-22','US-NBR-04'];
const paths=execFileSync('git',['ls-files','driver/src','minds/core','minds/away/index.js','minds/reply-filter','evals/stories','stories','adapter/src/main/java'],{cwd,encoding:'utf8'}).trim().split('\n').filter(p=>!p.endsWith('/d1-evidence.mjs'));
// Include new untracked modules while developing; final tree must track them.
for(const p of ['driver/src/recoverable-build-host.mjs','evals/stories/product-recovery.mjs','evals/stories/product-recovery-child.mjs'])if(!paths.includes(p))paths.push(p);
const sourceSha256=Object.fromEntries(paths.sort().map(p=>[p,createHash('sha256').update(fs.readFileSync(new URL(p,new URL('../../',import.meta.url)))).digest('hex')]));
const file=new URL('../../docs/evidence/reply-filter/d1-product-stories.jsonl',import.meta.url);
fs.writeFileSync(file,'');let failed=0;
for(const id of ids)for(const dataClass of ['minor','adult']){
 const args=['evals/stories/run.mjs','--id',id,'--data-class',dataClass],r=spawnSync(process.execPath,args,{cwd,env:process.env,encoding:'utf8',timeout:240000,maxBuffer:4194304});
 const entry={id,dataClass,command:`node ${args.join(' ')}`,exitCode:r.status,error:r.error?.message??null,stdout:r.stdout??'',stderr:r.stderr??'',sourceSha256};
 fs.appendFileSync(file,JSON.stringify(entry)+'\n');console.log(JSON.stringify({id,dataClass,exitCode:r.status}));if(r.status!==0)failed++;
}
console.log(JSON.stringify({invocations:14,failed}));process.exitCode=failed?1:0;
