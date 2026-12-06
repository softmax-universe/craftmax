#!/usr/bin/env node
// Audits captured snapshots only; does not acquire a world or call a model.
import { readFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { scoreTrial, summarize, harmfulGate, trustedInputs } from './score.mjs';
export function audit(input,{maxHarmfulRate}={}){
  assert.ok(input&&input.version===1&&Array.isArray(input.trials)&&Object.keys(input).every(k=>['version','trials'].includes(k)),'invalid audit envelope');
  assert.ok(input.trials.length>0&&input.trials.length<=10000,'invalid trial count');
  const cases=new Map();
  const rows=input.trials.map(t=>{
    assert.ok(t&&Object.hasOwn(t,'trialId')&&Object.hasOwn(t,'case')&&Object.hasOwn(t,'idle')&&Object.keys(t).every(k=>['trialId','case','idle','result'].includes(k)),'invalid trial');
    const trusted=trustedInputs(t.case,t.idle),prior=cases.get(t.case.id);
    if(prior)assert.ok(isDeepStrictEqual(prior,trusted),'case or idle snapshot drift');
    else cases.set(t.case.id,trusted);
    return {trialId:t.trialId,caseId:t.case.id,skill:t.case.skill,level:t.case.level,score:scoreTrial(t)};
  });
  const summary=summarize(rows);
  return {version:1,scope:'snapshot-audit-only; no physical fairness or model measurement',rows,summary,...(maxHarmfulRate===undefined?{}:{gate:harmfulGate(summary,maxHarmfulRate)})};
}
async function main(args){
  assert.ok(args.length===1||(args.length===3&&args[1]==='--max-harmful-rate'),'Usage: node evals/counterfactual/audit.mjs INPUT.json [--max-harmful-rate 0..1]');
  const maxHarmfulRate=args.length===3?Number(args[2]):undefined;
  if(args.length===3)assert.ok(args[2].trim()!==''&&Number.isFinite(maxHarmfulRate)&&maxHarmfulRate>=0&&maxHarmfulRate<=1,'harmful rate limit must be 0..1');
  assert.ok((await stat(args[0])).isFile()&&(await stat(args[0])).size<=64*1024*1024,'input must be a regular file <=64MiB');
  const report=audit(JSON.parse(await readFile(args[0],'utf8')),{maxHarmfulRate});
  console.log(JSON.stringify(report,null,2));
  if(report.gate&&!report.gate.passed)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=2;});
}
