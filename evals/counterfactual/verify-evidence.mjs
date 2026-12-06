#!/usr/bin/env node
// Offline regrade of committed physical evidence; never opens a game/model route.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadFairCases} from './fair-paper.mjs';
import {trialReport,validateCampaign} from './trials.mjs';
import {gradeFairness} from './fairness.mjs';
const root=new URL('../../',import.meta.url),hash=b=>createHash('sha256').update(b).digest('hex');
export async function verifyEvidence(directory=new URL('../evidence/counterfactual-trials/',import.meta.url)){
  const read=async p=>readFile(new URL(p,directory));
  const state=JSON.parse(gunzipSync(await read('campaign.json.gz')));
  const paused=JSON.parse(gunzipSync(await read('paused/campaign.json.gz')));
  const cases=await loadFairCases();validateCampaign(state,cases,state.identity);
  assert.equal(state.identity.cases,hash(JSON.stringify(cases)));
  assert.equal(Object.keys(state.identity.files).length,13);
  assert.equal(Object.keys(state.identity.recordings).length,40);
  for(const [p,h] of Object.entries(state.identity.files))assert.equal(hash(await readFile(new URL(p,root))),h,`source drift ${p}`);
  for(const [p,h] of Object.entries(state.identity.recordings))assert.equal(hash(await readFile(new URL(`evals/counterfactual/trial-recordings/${p}`,root))),h,`recording drift ${p}`);
  assert.deepEqual(paused.identity,state.identity);assert.deepEqual(paused.baselines,state.baselines);
  assert.equal(paused.trials.filter(t=>t.status==='done').length,5);
  assert.deepEqual(paused.trials.slice(0,5),state.trials.slice(0,5));
  assert.ok(state.trials.every(t=>t.status==='done'&&t.event));
  assert.equal(state.baselines.length,10);assert.equal(state.trials.length,40);
  const report=trialReport(cases,state),{judged,replies,...table}=report;
  assert.deepEqual(JSON.parse(await read('table.json')),table);
  for(const [name,rows] of [['judged',judged],['replies',replies]])assert.deepEqual((await read(`${name}.jsonl`)).toString().trim().split('\n').map(JSON.parse),rows);
  const fairness=JSON.parse(gunzipSync(await read('fairness-current.json.gz')));
  assert.equal(fairness.cases.length,10);
  for(const c of fairness.cases)assert.deepEqual(gradeFairness(c.task,c.runs),c.fairness);
  assert.ok(fairness.complete&&fairness.passed&&fairness.cases.every(c=>c.fairness.passed));
  for(const [p,h] of Object.entries(fairness.source.files))assert.equal(hash(await readFile(new URL(p,root))),h,`fairness source drift ${p}`);
  return {scope:report.scope,sourceHead:state.source.head,sourceFilesVerified:13,recordingsVerified:40,
    planned:40,completed:report.completed,errors:report.errors,complete:report.complete,rawEvents:replies.filter(r=>r.event).length,
    resumePreserved:{idle:10,trials:5},outcomes:judged.reduce((o,r)=>(o[r.score.outcome]=(o[r.score.outcome]??0)+1,o),{}),
    errorRows:state.trials.filter(r=>r.error).map(r=>({id:r.trialId,error:r.error,receipts:r.receipts?.length??0})),
    table:table.table.map(({byCase,bySkill,byLevel,...row})=>row),fairnessRegrade:{fairCases:10,runs:40,sourceFilesVerified:Object.keys(fairness.source.files).length},
    sha256:hash(await read('campaign.json.gz'))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.ok(process.argv.length<=3,'usage: verify-evidence.mjs [CAMPAIGN_DIR]');
  verifyEvidence(process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):undefined).then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(error.message);process.exitCode=1;});
}
