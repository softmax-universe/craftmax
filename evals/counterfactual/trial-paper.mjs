#!/usr/bin/env node
// Owned Paper CLI. The checkpoint is authoritative; derivative JSONL/table can be rebuilt.
import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile,rename,open,rm } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync,gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadFairCases } from './fair-paper.mjs';
import { trialPlan,newCampaign,runTrials,trialReport,validateCampaign } from './trials.mjs';
import { RECORDINGS } from './trial-requests.mjs';
import { recordingKey } from '../../minds/model-port/index.js';
import { requireDisposable } from '../jobs/safety.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function atomicFile(path,bytes){
  const f=await open(`${path}.tmp`,'w',0o600);
  try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}
  await rename(`${path}.tmp`,path);
  const d=await open(resolve(path,'..'),'r');try{await d.sync();}finally{await d.close();}
}
async function main(args){
  let out=resolve(root,'evals/out/counterfactual-trials'),directory=RECORDINGS,limit=Infinity;
  const seen=new Set();
  for(let i=0;i<args.length;i++){
    const k=args[i];assert.ok(!seen.has(k)&&['--out','--recordings','--limit'].includes(k)&&args[i+1],'usage: trial-paper.mjs [--out DIR] [--recordings DIR] [--limit N]');seen.add(k);
    const v=args[++i];
    if(k==='--out')out=resolve(v);else if(k==='--recordings')directory=new URL(`file://${resolve(v)}/`);else{limit=Number(v);assert.ok(Number.isSafeInteger(limit)&&limit>0);}
  }
  requireDisposable(process.env);const cases=await loadFairCases();
  const files={};
  for(const p of ['evals/jobs/isolated-paper.mjs','evals/jobs/observed-world.mjs','evals/jobs/audited-world.mjs','evals/jobs/plots.mjs','evals/counterfactual/fair-cases.json','evals/counterfactual/fairness.mjs','evals/counterfactual/fair-paper.mjs','evals/counterfactual/score.mjs','evals/counterfactual/trial-world.mjs','evals/counterfactual/trial-requests.mjs','evals/counterfactual/trials.mjs','evals/counterfactual/trial-paper.mjs','minds/model-port/index.js'])files[p]=hash(await readFile(resolve(root,p)));
  const recordings={};
  for(const row of trialPlan(cases)){
    const p=`${row.profile}/${recordingKey(row.request)}.json`;
    try{recordings[p]=hash(await readFile(new URL(p,directory)));}catch(e){if(e.code!=='ENOENT')throw e;recordings[p]='MISSING';}
  }
  const identity={files,recordings,cases:hash(JSON.stringify(cases)),fixture:'owned-paper-audit-v1'};
  await mkdir(out,{recursive:true});
  // An abandoned lock is explicit operator custody, not permission to start a
  // second writer. Remove only after verifying the old process has exited.
  const lock=await open(join(out,'writer.lock'),'wx',0o600);
  await lock.writeFile(JSON.stringify({pid:process.pid}));await lock.close();
  let host;
  try{
    const checkpoint=join(out,'campaign.json.gz');let state;
    try{state=JSON.parse(gunzipSync(await readFile(checkpoint)));}catch(e){if(e.code!=='ENOENT')throw e;state=newCampaign(cases,identity);state.source={head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()};}
    validateCampaign(state,cases,identity);
    const persist=async s=>atomicFile(checkpoint,gzipSync(JSON.stringify(s)));
    await persist(state);
    if(!state.trials.every(t=>t.status==='done')){
      const {openIsolatedPaper}=await import('../jobs/isolated-paper.mjs');
      host=await openIsolatedPaper({capacity:1,ownerPhysics:false});
      await runTrials(host,cases,state,{identity,directory,persist,limit,report:false});
      // Full-domain synchronous grading can exceed Mineflayer's keepalive.
      // Drain/close the real owner and connector FIRST, never starve a live host.
      await host.close();host=null;
    }
    const report=trialReport(cases,state);
    for(const [name,rows] of [['replies.jsonl',report.replies],['judged.jsonl',report.judged]])await atomicFile(join(out,name),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
    const {replies,judged,...table}=report;await atomicFile(join(out,'table.json'),JSON.stringify(table,null,2)+'\n');
    console.log(JSON.stringify(table,null,2));process.exitCode=report.complete?(report.errors?1:0):3;
  }finally{try{await host?.close();}finally{await rm(join(out,'writer.lock'));}}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=2;});
