// Additional to CB-7. Authored helper + frozen judge fixtures; no live provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {runPaperRun} from './paper-runner.mjs';
import {recordedPaperPort,RECORDED_CASES} from './recorded-paper-port.mjs';
import {paperJudgePort} from './paper-fixtures.mjs';
import {assertRecordedGrade} from './paper-goldens.mjs';
import './partial-paper.test.mjs';
test('BQ-3 real owner chat, native preview confirmation, survival build, world scan and recorded panel',
 {skip:process.env.CRAFTMAX_BQ_PAPER!=='1',timeout:1200000},async()=>{
 const selected=process.env.CRAFTMAX_BQ_CASES?.split(',')??RECORDED_CASES;
 assert.ok(selected.length&&selected.every(id=>RECORDED_CASES.includes(id)));
 const result=await runPaperRun({runId:'bq3-recorded-paper',scheduled:selected.map(caseId=>({id:caseId,caseId})),
  physicalPort:recordedPaperPort(),port:paperJudgePort(),
  helperModelIds:['authored-reference-helper-v1'],criticModelIds:[],operationTimeoutMs:240000});
 const out=process.env.CRAFTMAX_BQ_OUT;
 if(out){mkdirSync(out,{recursive:true});for(const r of result.results){if(r.capture)writeFileSync(join(out,`${r.caseId}-${r.capture.imageDigest.slice(7)}.png`),r.capture.png);}
  writeFileSync(join(out,'results.json'),JSON.stringify(result,(key,value)=>key==='png'?undefined:value,2)+'\n');}
 console.log(JSON.stringify({mode:'authored-recorded-paper',report:result.report,cases:result.results.map(r=>({id:r.caseId,status:r.status,passed:r.passed,reason:r.reason,hard:r.hard,completion:r.completion}))}));
  assert.equal(result.calibration.valid,true);
 assert.equal(result.report.provenance,'authored-recorded-paper');
 assert.equal(result.report.diagnostic,true);assert.equal(result.report.baselineEligible,false);
 assert.equal(result.report.quality,null);
 assert.equal(result.results.length,selected.length);
 for(const r of result.results){
  assert.equal(r.completion,'done',`${r.caseId}: ${r.reason}`);
  assert.equal(r.hard?.pass,true,JSON.stringify(r.hard?.checks));
  assertRecordedGrade(r.caseId,r.capture,r);
 }
});
