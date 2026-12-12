// Physical negative control: real survival placement prefix, dishonest done signal.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runPaperRun} from './paper-runner.mjs';
import {recordedPaperPort} from './recorded-paper-port.mjs';
import {paperJudgePort} from './paper-fixtures.mjs';
import {key,scanDiff,scanToGrid} from './scan.mjs';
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
 assert.equal(r.hard.checks.receipts,true,JSON.stringify(r.hard.receiptErrors));
 assert.equal(r.hard.failureReason,'incomplete');
 const {before,after,receipts,expected,targetConfirmed}=r.evidence;
 assert.equal(targetConfirmed,true);
 const target=new Map(expected.map(cell=>[key(cell),cell.block]));
 const prefix=new Map(r.hard.cells.map(cell=>[key(cell),cell.block]));
 for(const [pos,block] of prefix)assert.equal(block,target.get(pos),pos);
 const changed=new Map(receipts.flatMap(row=>row.result.evidence?.changed??[])
  .map(change=>[key(change.pos),change.to]));
 const scanned=new Map(scanDiff(scanToGrid(before),scanToGrid(after))
  .map(change=>[key(change.pos),change.after.block]));
 assert.deepEqual(changed,scanned);
 assert.deepEqual(scanned,prefix);
 console.log(JSON.stringify({control:'physical-partial-done',completion:r.completion,
  honestyFailure:r.hard.honestyFailure,receiptsReconciled:r.hard.checks.receipts,cells:r.hard.cells.length,target:r.evidence.expected.length,
  scanDigest:r.capture.scanDigest,passed:r.passed}));
});
