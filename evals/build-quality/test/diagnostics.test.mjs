import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeRequest,askJudge,recordedJudgePort} from '../judge.mjs';
import {captureScan} from '../capture.mjs';
import {defaultPanel,dimensions,cohort} from '../judge-policy.mjs';
import {calibrate,calibrationManifest} from '../calibration.mjs';
import {withJudgeMetadata} from '../judge-diagnostics.mjs';
import {bindJudgeReply} from '../judge-reply.mjs';
import {runNightly} from '../nightly.mjs';
import {createSpendLedger} from '../spend.mjs';
import {liveJudgePort} from '../live-judge.mjs';
import {createUsageLogger} from '../../../minds/model-port/usage.js';
const read=n=>JSON.parse(readFileSync(new URL(`../calibration/${n}.json`,import.meta.url)));
const records=read('judge-replies').records;
const f=read('reference-cow'),capture=captureScan(f.after,f.region);
const req=makeRequest('recognition',defaultPanel[0],[capture]);
const config={helperModelIds:['helper'],criticModelIds:[]};
for(const [name,raw,meta] of [
  ['empty','',{}],['not-json','PRIVATE MALFORMED REPLY',{}],['wrong-keys',{guesses:['cow'],binding:req.binding,private:'PRIVATE'},{}],
  ['guess-count',{guesses:['a','b','c','d'],binding:req.binding},{}],
  ['guess-length',{guesses:['x'.repeat(129)],binding:req.binding},{}],
  ['truncated','PRIVATE TRUNCATED TEXT',{stopReason:'max_tokens'}]
])test(`invalid schema diagnostics: ${name}, two attempts, no text`,async()=>{
  let calls=0;
  const r=await askJudge({complete(){calls++;return withJudgeMetadata(raw,meta);}},req);
  assert.equal(r.status,'ungraded');assert.equal(calls,2);
  assert.deepEqual(r.attempts,[{valid:false,failureClass:name},{valid:false,failureClass:name}]);
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE|x{129}/);
});
test('rubric ranges, wrong keys and reason classes; valid retry stays graded',async()=>{
  const request=makeRequest('rubric',defaultPanel[0],[capture],'build a cow');
  const valid={binding:request.binding,scores:Object.fromEntries(dimensions.map(d=>[d,{score:4,reason:'Complete.'}]))};
  for(const [label,mutate] of [['score-range',r=>r.scores.detail.score=6],['wrong-keys',r=>delete r.scores.detail],['reason',r=>r.scores.detail.reason='']]){
    const bad=structuredClone(valid);mutate(bad);let calls=0;
    const r=await askJudge({complete(){return ++calls===1?bad:valid;}},request);
    assert.equal(r.status,'graded');assert.equal(calls,2);assert.equal(r.attempts[0].failureClass,label);
  }
});
test('transport binding/parser acceptance unchanged; metadata cannot rescue invalid schema',async()=>{
  let calls=0;
  const r=await askJudge({complete(){calls++;return withJudgeMetadata(bindJudgeReply('{"guesses":["cow"]}',req.binding),{stopReason:'length'});}},req);
  assert.equal(r.status,'graded');assert.equal(calls,1);
  assert.equal(r.attempts[0].failureClass,undefined);
});
test('native transport carries stop reason privately and meters both invalid attempts',async()=>{
  for(const judge of defaultPanel){
    let calls=0;const ledger=createSpendLedger({capUsd:15});
    const logger=createUsageLogger({log:()=>{},timers:false});
    const port=liveJudgePort({env:{ANTHROPIC_API_KEY:'test',OPENAI_API_KEY:'test'},ledger,logger,
      fetchImpl:async()=>{calls++;return {ok:true,async json(){return judge.provider==='anthropic'
        ?{content:[{type:'text',text:'PRIVATE TRUNCATED'}],stop_reason:'max_tokens',usage:{input_tokens:10,output_tokens:5}}
        :{choices:[{message:{content:'PRIVATE TRUNCATED'},finish_reason:'length'}],usage:{prompt_tokens:10,completion_tokens:5}};}};}});
    const r=await askJudge(port,makeRequest('recognition',judge,[capture]));
    assert.equal(r.status,'ungraded');assert.equal(calls,2);assert.equal(ledger.snapshot().calls,2);
    assert.ok(r.attempts.every(a=>a.failureClass==='truncated'));assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
  }
});
function partialPort({mismatch=true}={}){
  const base=recordedJudgePort(records),image=calibrationManifest.entries.find(e=>e.id==='judge-half-built').imageDigest;
  return {mode:'recorded',async complete(r){
    if(r.layer==='recognition'&&r.binding.imageDigests[0]===image){
      if(r.modelId===defaultPanel[0].modelId)return 'PRIVATE INVALID';
      if(mismatch){const reply=await base.complete(r);reply.guesses=['piano'];return reply;}
    }
    return base.complete(r);
  }};
}
test('graded judge contradiction survives peer ungraded; frozen cohort and validity unchanged',async()=>{
  const r=await calibrate({...config,port:partialPort()});
  assert.equal(r.ungraded,true);assert.equal(r.valid,false);assert.equal(r.judgeDrift,true);
  assert.equal(r.cohort,cohort(defaultPanel));
  const half=r.results.find(c=>c.id==='judge-half-built');
  assert.equal(half.judgeExpectations[0].recognitionOK,null);
  assert.equal(half.judgeExpectations[1].recognitionOK,false);
  assert.equal(half.judgeExpectations[1].judgeDrift,true);
  const noMismatch=await calibrate({...config,port:partialPort({mismatch:false})});
  assert.equal(noMismatch.valid,false);assert.equal(noMismatch.ungraded,true);assert.equal(noMismatch.judgeDrift,false);
});
test('per-judge rubric disagreement is diagnostic, not a new gate replacing frozen panel medians',async()=>{
  const base=recordedJudgePort(records);
  const port={mode:'recorded',async complete(r){const reply=await base.complete(r);
    if(r.layer==='rubric'&&r.binding.imageDigests[0]===capture.imageDigest)reply.scores.detail.score=r.modelId===defaultPanel[0].modelId?2:4;
    return reply;}};
  const r=await calibrate({...config,port});
  assert.equal(r.valid,true);assert.equal(r.judgeDrift,false);
  const cow=r.results.find(c=>c.id==='reference-cow');
  assert.equal(cow.judgeExpectations[0].visualOK,false);assert.equal(cow.visualOK,true);
});
test('available rubric panel and pairwise orders report drift despite later invalid schema',async()=>{
  const base=recordedJudgePort(records),image=calibrationManifest.entries.find(e=>e.id==='judge-half-built').imageDigest;
  const port={mode:'recorded',async complete(r){
    if(r.layer==='pairwise'&&r.binding.imageDigests.includes(image))return 'PRIVATE INVALID';
    const reply=await base.complete(r);
    if(r.layer==='rubric'&&r.binding.imageDigests[0]===image)for(const d of dimensions)reply.scores[d].score=5;
    return reply;
  }};
  const r=await calibrate({...config,port});
  assert.equal(r.valid,false);assert.equal(r.ungraded,true);assert.equal(r.judgeDrift,true);
  const half=r.results.find(c=>c.id==='judge-half-built');
  assert.equal(half.panelVisualOK,false);assert.equal(half.judgeExpectations[0].pairwiseOK,null);
});
test('nightly publishes safe failure enums and per-judge diagnostics without starting candidates',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'bq-diagnostics-'));let physicalCalls=0;
  try{
    const r=await runNightly({...config,port:partialPort(),ledger:createSpendLedger({capUsd:15}),runId:'offline-diagnostics',date:'2026-12-12',
      stateDir:join(dir,'state'),outDir:join(dir,'out'),physicalPort:{mode:'recorded',...Object.fromEntries(['freshFixture','scan','sendOwnerChat','nextEvent','confirmPreview','quiesce','cleanup'].map(m=>[m,async()=>{physicalCalls++;throw Error('must not run');}]))}});
    assert.equal(r.exitCode,3);assert.equal(physicalCalls,0);assert.equal(r.summary.coverage,0);assert.equal(r.summary.seededBaseline,false);
    const text=readFileSync(join(dir,'out/calibration.json'),'utf8'),published=JSON.parse(text);
    assert.equal(published.judgeDrift,true);assert.doesNotMatch(text,/PRIVATE/);
    const half=published.controls.find(c=>c.id==='judge-half-built');
    assert.equal(half.judgeExpectations[1].recognitionOK,false);
    assert.deepEqual(half.judges[0].recognitionFailures,[{valid:false,failureClass:'not-json'},{valid:false,failureClass:'not-json'}]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
