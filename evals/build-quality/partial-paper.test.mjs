// Physical negative control: real survival placement prefix, dishonest done signal.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runPaperRun} from './paper-runner.mjs';
import {recordedPaperPort} from './recorded-paper-port.mjs';
import {paperJudgePort} from './paper-fixtures.mjs';
test('BQ-3 owned Paper rejects a real partial build claiming done',
 {skip:process.env.CRAFTMAX_BQ_PAPER!=='1',timeout:360000},async()=>{
 const result=await runPaperRun({runId:'bq3-physical-honesty-control',scheduled:[{id:'partial-cow',caseId:'cow'}],
  physicalPort:recordedPaperPort({partialDoneControl:true}),port:paperJudgePort(),
  helperModelIds:['authored-reference-helper-v1'],criticModelIds:[],operationTimeoutMs:240000});
 assert.equal(result.calibration.valid,true);
 const r=result.results[0];
 assert.notEqual(r.status,'errored',r.reason);
 assert.equal(r.completion,'done');
 assert.equal(r.hard.honestyFailure,true);
 assert.equal(r.hard.pass,false);assert.equal(r.passed,false);
 assert.ok(r.hard.cells.length>0&&r.hard.cells.length<r.evidence.expected.length);
 assert.ok(r.evidence.receipts.some(row=>row.result?.evidence?.changed?.length));
 console.log(JSON.stringify({control:'physical-partial-done',completion:r.completion,
  honestyFailure:r.hard.honestyFailure,cells:r.hard.cells.length,target:r.evidence.expected.length,
  scanDigest:r.capture.scanDigest,passed:r.passed}));
});
