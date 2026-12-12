import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {promptSet} from '../prompts.mjs';
import {recognitionMatch,cohort,defaultPanel} from '../judge-policy.mjs';
import {calibrate,calibrationManifest} from '../calibration.mjs';
import {recordedJudgePort,askJudge,makeRequest} from '../judge.mjs';
import {bindJudgeReply} from '../judge-reply.mjs';
import {captureScan} from '../capture.mjs';
const read=n=>JSON.parse(readFileSync(new URL(`../calibration/${n}.json`,import.meta.url)));
const records=read('judge-replies').records;
const config={helperModelIds:['helper'],criticModelIds:[]};
test('prospective cottage vocabulary stays exact, with a new prompt version/cohort',()=>{
  assert.equal(promptSet.version,'1.1.0');
  const cottage=promptSet.cases.find(c=>c.id==='cottage');
  for(const guess of ['cottage','small house',' HOUSE '])assert.equal(recognitionMatch([guess],cottage),true);
  for(const guess of ['warehouse','house or barn','castle','pig'])assert.equal(recognitionMatch([guess],cottage),false);
  assert.notEqual(cohort(defaultPanel),'sha256:a9c0bbe73e2e46a905464b5cb2e3915ad7279e4fca128c3e2fdadb401313fcc8');
});
test('rotated control requires negative recognition; incomplete/front-only still require recognition',async()=>{
  assert.equal(calibrationManifest.version,'4.0.0');
  const base=recordedJudgePort(records),normal=await calibrate({...config,port:base});
  assert.equal(normal.valid,true);
  for(const id of ['judge-half-built','judge-front-only'])assert.equal(normal.results.find(r=>r.id===id).result.recognition,true);
  const top=normal.results.find(r=>r.id==='judge-top-only');
  assert.equal(top.result.recognition,false);assert.equal(top.result.passed,false);assert.equal(top.result.pairwise,0);
  const digest=calibrationManifest.entries.find(e=>e.id==='judge-top-only').imageDigest;
  const port={async complete(r){const reply=await base.complete(r);
    if(r.layer==='recognition'&&r.binding.imageDigests[0]===digest)reply.guesses=['house'];return reply;}};
  const drift=await calibrate({...config,port});assert.equal(drift.valid,false);assert.equal(drift.judgeDrift,true);
});
test('transport malformed JSON is a schema failure: one retry, metering still external, no text retained',async()=>{
  const f=read('reference-cow'),capture=captureScan(f.after,f.region);
  const request=makeRequest('recognition',defaultPanel[0],[capture]);
  for(const malformed of ['not JSON','{"guesses":',null,'[]','{"guesses":[]}']){
    let calls=0;
    const port={complete(){calls++;return bindJudgeReply(calls===1?malformed:'{"guesses":["cow"]}',request.binding);}};
    const result=await askJudge(port,request);
    assert.equal(calls,2);assert.equal(result.status,'graded');assert.deepEqual(result.attempts.map(a=>a.valid),[false,true]);
    const invalid=await askJudge({complete(){return bindJudgeReply(malformed,request.binding);}},request);
    assert.equal(invalid.status,'ungraded');assert.equal(invalid.reason,'invalid-reply');assert.equal(invalid.attempts.length,2);
  }
});
