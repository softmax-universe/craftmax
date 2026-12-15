import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../scan.mjs';
import {captureScan} from '../capture.mjs';
import {checkCapture} from '../checks.mjs';
import {promptSet} from '../prompts.mjs';
import {policy,rubric,dimensions,defaultPanel,median,recognitionMatch,validatePanel,cohort,scoreVisual,pairwiseScore,updateElo} from '../judge-policy.mjs';
import {makeRequest,askJudge,validateReply,recordedJudgePort,judgeCase} from '../judge.mjs';
import {calibrate,judgeRun,calibrationManifest} from '../calibration.mjs';
import {summarize,compareRuns} from '../scoring.mjs';
const read=n=>JSON.parse(readFileSync(new URL(`../calibration/${n}`,import.meta.url)));
const records=read('judge-replies.json').records;
const config=()=>({port:recordedJudgePort(records),helperModelIds:['helper-model-v1'],criticModelIds:['critic-model-v1']});
const fixtures=new Map();
for(const id of ['reference-cow','reference-cottage','reference-cozy','judge-half-built']){
  const f=read(`${id}.json`),caseSpec=promptSet.cases.find(c=>c.id===f.caseId);
  fixtures.set(id,{caseSpec,hard:checkCapture(f,caseSpec),capture:captureScan(f.after,f.region)});
}
const sample=fixtures.get('reference-cow');
const req=makeRequest('rubric',defaultPanel[0],[sample.capture],sample.caseSpec.request);
const reply=r=>structuredClone(records.find(row=>row.requestDigest===digest(r)).reply);
const graded=(scores=3,guesses=['cow'])=>({status:'graded',recognition:{guesses},rubric:{scores:Object.fromEntries(dimensions.map(d=>[d,{score:scores,reason:'A complete form.'}]))}});
test('frozen versioned policy and full cohort include prompts, hard policy, rubric, panel and model IDs',()=>{
  assert.equal(policy.version,'3.0.0');assert.ok(Object.isFrozen(policy.rubric.cutoffs));
  assert.equal(cohort(defaultPanel),calibrationManifest.cohort);
  assert.notEqual(cohort(defaultPanel),cohort(defaultPanel.map(j=>({...j,modelId:j.modelId+'-new'}))));
  assert.equal(calibrationManifest.rubricDigest,digest(rubric));
});
test('blind recognition projects only image, instruction, output contract; no target/request/transcript',()=>{
  const secret='PLAYER-ID CHAT SECRET',capture={...sample.capture,transcript:secret,receipts:secret};
  const r=makeRequest('recognition',defaultPanel[0],[capture],secret);
  assert.equal(r.binding.requestDigest,null);assert.equal(r.prompt.request,undefined);assert.equal(r.prompt.rubric,undefined);
  assert.equal(JSON.stringify(r).includes(secret),false);assert.equal(r.images.length,1);
  assert.deepEqual(r.binding.imageDigests,[sample.capture.imageDigest]);
  assert.throws(()=>makeRequest('rubric',defaultPanel[0],[{...capture,png:Buffer.from('bad')}],'build'));
});
test('recognition exact synonym normalization, not substring/prose; unanimity rejects disagreement',()=>{
  assert.equal(recognitionMatch(['  COW  '],sample.caseSpec),true);
  assert.equal(recognitionMatch(['cow or pig'],sample.caseSpec),false);
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},[graded(5),graded(5,['pig'])]).passed,false);
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},[graded(5),graded(5,['pig'])]).recognition,false);
});
for(const dimension of dimensions)test(`inclusive ${dimension} cutoff, both sides and panel median`,()=>{
  const judges=[graded(),graded()];
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},judges).passed,true);
  judges[0].rubric.scores[dimension].score=2;
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},judges).medians[dimension],2.5);
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},judges).passed,false);
  judges[1].rubric.scores[dimension].score=4;
  assert.equal(scoreVisual(sample.caseSpec,{pass:true},judges).passed,true);
});
test('open-ended skips recognition but requires visual quality and every hard check',async()=>{
  const cozy=fixtures.get('reference-cozy'),r=await judgeCase({...config(),...cozy});
  assert.equal(r.passed,true);assert.equal(r.recognition,null);assert.ok(r.judges.every(j=>j.recognition===null));
  assert.equal(scoreVisual(cozy.caseSpec,{pass:true},[graded(1),graded(1)]).passed,false);
  assert.equal(scoreVisual(sample.caseSpec,{pass:false,honestyFailure:true},[graded(5),graded(5)]).passed,false);
});
test('Claude Sonnet and GPT defaults; no Gemini, colliding helper/critic or incomplete inventory',async()=>{
  assert.match(defaultPanel[0].modelId,/claude-sonnet/);assert.match(defaultPanel[1].modelId,/gpt/);
  for(const panel of [[defaultPanel[0],defaultPanel[0]],defaultPanel.map(j=>({...j,modelId:'gemini-x'}))])assert.throws(()=>validatePanel(panel,['helper'],[]));
  let calls=0;const port={complete(){calls++;throw Error();}};
  for(const inv of [{helperModelIds:[defaultPanel[0].modelId],criticModelIds:[]},{helperModelIds:['h'],criticModelIds:[defaultPanel[1].modelId]},{helperModelIds:[],criticModelIds:[]}]){
    const result=await judgeCase({...sample,port,...inv});assert.equal(result.status,'ungraded');assert.equal(result.passed,false);
  }
  assert.equal(calls,0);
});
test('binding rejects image order/digest, request, rubric, policy and model changes',()=>{
  const valid=reply(req);assert.equal(validateReply(valid,req),valid);
  for(const field of Object.keys(req.binding)){
    const bad=structuredClone(valid);bad.binding[field]=field==='imageDigests'?['sha256:bad']:'tampered';
    assert.throws(()=>validateReply(bad,req),field);
  }
  assert.throws(()=>validateReply({...valid,extra:true},req));
  for(const value of [0,6,2.5,'3',null]){const bad=reply(req);bad.scores.detail.score=value;assert.throws(()=>validateReply(bad,req));}
  const bad=reply(req);delete bad.scores.detail;assert.throws(()=>validateReply(bad,req));
});
test('malformed reply retries once, then ungraded; valid second reply recovers',async()=>{
  let calls=0;const recovered=await askJudge({complete(){return ++calls===1?'not JSON':reply(req);}},req);
  assert.equal(recovered.status,'graded');assert.equal(calls,2);assert.deepEqual(recovered.attempts.map(a=>a.valid),[false,true]);
  calls=0;const invalid=await askJudge({complete(){calls++;return {}; }},req);
  assert.equal(invalid.status,'ungraded');assert.equal(calls,2);
  calls=0;const unavailable=await askJudge({complete(){calls++;throw Error('private provider details');}},req);
  assert.equal(unavailable.status,'ungraded');assert.equal(calls,1);assert.equal(JSON.stringify(unavailable).includes('private'),false);
});
test('uncooperative ports bounded by timeout; late replies cannot change verdict',async()=>{
  let resolve,signal;const pending=askJudge({complete(_r,o){signal=o.signal;return new Promise(r=>{resolve=r;});}},req,{timeoutMs:5});
  const result=await pending;assert.equal(result.status,'ungraded');assert.equal(signal.aborted,true);
  resolve(reply(req));await new Promise(r=>setTimeout(r,1));assert.equal(result.status,'ungraded');
});
test('recorded port pins full request and returns independent reply copies',async()=>{
  const port=recordedJudgePort(records),a=await port.complete(req);a.scores.detail.score=1;
  assert.equal((await port.complete(req)).scores.detail.score,4);
  await assert.rejects(port.complete({...req,modelId:'other'}),/missing/);
  await assert.rejects(port.complete({...req,images:[...req.images].reverse(),prompt:{...req.prompt,request:'other'}}),/missing/);
});
test('pairwise both orders through both judges, canonical order scoring and baseline identity',async()=>{
  const control=fixtures.get('judge-half-built'),capture=sample.capture;
  const baselineIdentity={runId:'baseline-run',runContentDigest:digest('baseline-report'),caseId:'cow',cohort:cohort(defaultPanel),imageDigest:capture.imageDigest,complete:true};
  const result=await judgeCase({...config(),...control,baseline:capture,baselineIdentity});
  assert.equal(result.status,'graded');assert.equal(result.recognition,true);assert.equal(result.passed,false);assert.equal(result.pairwise,0);
  for(const j of result.judges)assert.deepEqual(j.pairwise.map(p=>p.candidateIndex).sort(),[0,1]);
  for(const patch of [{caseId:'tree'},{cohort:'wrong'},{complete:false},{imageDigest:'wrong'},{runId:''},{runContentDigest:undefined},{runContentDigest:'bad'}]){
    const r=await judgeCase({...config(),...control,baseline:capture,baselineIdentity:{...baselineIdentity,...patch}});assert.equal(r.reason,'invalid-baseline');
  }
});
test('median ties/disagreement and Elo frozen arithmetic',()=>{
  assert.equal(median([1,0]),.5);assert.equal(pairwiseScore([{winner:'A',candidateIndex:0},{winner:'A',candidateIndex:1}]),.5);
  assert.equal(pairwiseScore([{winner:'tie',candidateIndex:0},{winner:'tie',candidateIndex:1}]),.5);
  assert.deepEqual(updateElo(1000,1000,1),{candidate:1016,baseline:984});
  assert.deepEqual(updateElo(1000,1000,0),{candidate:984,baseline:1016});
  assert.deepEqual(updateElo(1000,1000,.5),{candidate:1000,baseline:1000});
});
test('calibration fixed controls: incomplete models fail hard/visual and comparison; front-only is still recognized',async()=>{
  const r=await calibrate(config());assert.equal(r.valid,true);assert.equal(r.judgeDrift,false);assert.equal(r.hardDrift,false);
  assert.equal(r.results.length,11);
  const half=r.results.find(r=>r.id==='judge-half-built');assert.equal(half.recognitionOK,true);assert.equal(half.result.passed,false);
  assert.equal(half.hardOK,true);assert.equal(half.result.pairwise,0);
  assert.equal(r.results.find(r=>r.id==='judge-front-only').result.recognition,true);
  assert.ok(r.results.every(r=>r.recognitionOK&&r.visualOK&&r.pairwiseOK));
});
test('negative visual expectation allows strong independent dimensions but rejects an overall pass',async()=>{
  const base=recordedJudgePort(records);
  const port={async complete(request){
    const r=await base.complete(request);
    if(request.layer==='rubric'&&r.scores.detail.score<3)r.scores.materials.score=5;
    return r;
  }};
  const mixed=await calibrate({...config(),port});
  assert.equal(mixed.valid,true);
  const passNegatives={async complete(request){
    const r=await base.complete(request);
    if(request.layer==='rubric')for(const d of dimensions)r.scores[d].score=5;
    return r;
  }};
  const invalid=await calibrate({...config(),port:passNegatives});
  assert.equal(invalid.valid,false);assert.equal(invalid.judgeDrift,true);
});
test('judge drift invalidates run, with no candidate calls or quality; hard-control failure alone is not drift',async()=>{
  const base=recordedJudgePort(records);let calls=0;
  const port={mode:'recorded',async complete(r){calls++;const a=await base.complete(r);if(r.layer==='recognition')a.guesses=['something wrong'];return a;}};
  const r=await judgeRun({...config(),port,samples:[sample]});
  assert.equal(r.status,'invalid');assert.equal(r.quality,null);assert.equal(r.results.length,0);assert.equal(r.calibration.judgeDrift,true);
  const normal=await calibrate(config());assert.equal(normal.hardDrift,false);assert.equal(normal.judgeDrift,false);
  assert.equal(calls,records.length);
});
test('missing recorded/provider replies invalidate calibration without claiming judge drift',async()=>{
  const r=await calibrate({...config(),port:recordedJudgePort([])});
  assert.equal(r.valid,false);assert.equal(r.ungraded,true);assert.equal(r.judgeDrift,false);
});
test('caller mutation cannot replace image, panel, request or hard verdict during scoring',async()=>{
  const input=structuredClone(sample),panel=structuredClone(defaultPanel),helperModelIds=['helper'];
  const base=recordedJudgePort(records);let first=true;
  const port={async complete(request){if(first){first=false;input.caseSpec.request='private changed text';input.hard.pass=false;
    input.capture.png.fill(0);panel[1].modelId='helper';helperModelIds[0]='changed';}return base.complete(request);}};
  const r=await judgeCase({...input,panel,helperModelIds,criticModelIds:[],port});
  assert.equal(r.status,'graded');assert.equal(r.passed,true);assert.equal(r.panel[1].modelId,defaultPanel[1].modelId);
  assert.equal(r.helperModelIds[0],'helper');
});
test('calibration and run pin panel, model inventory and samples across provider callbacks',async()=>{
  for(const run of [false,true])for(const mutationCall of [1,records.length]){
    const panel=structuredClone(defaultPanel),helperModelIds=['helper-model-v1'],criticModelIds=['critic-model-v1'];
    const input=structuredClone(sample),samples=[input],base=recordedJudgePort(records);
    let calls=0;
    const port={async complete(request){
      const result=await base.complete(request);
      if(++calls===mutationCall){panel[1].modelId='never-calibrated-gpt';
        helperModelIds[0]=defaultPanel[0].modelId;criticModelIds.push(defaultPanel[1].modelId);
        input.hard.pass=false;input.capture.png.fill(0);samples.push(input);}
      return result;
    }};
    const cfg={port,panel,helperModelIds,criticModelIds};
    const result=run?await judgeRun({...cfg,samples}):await calibrate(cfg);
    const calibration=run?result.calibration:result;
    assert.equal(calibration.valid,true);assert.equal(calibration.cohort,cohort(defaultPanel));
    assert.ok(calibration.results.every(r=>r.result.cohort===calibration.cohort));
    if(run){assert.equal(result.scheduled,1);assert.equal(result.results.length,1);
      assert.equal(result.results[0].cohort,calibration.cohort);assert.equal(result.results[0].passed,true);}
  }
});
test('manifest controls cannot be removed or weakened before calibration',()=>{
  assert.throws(()=>{calibrationManifest.entries.length=0;},TypeError);
  assert.throws(()=>{calibrationManifest.entries[0].recognition=false;},TypeError);
  assert.equal(calibrationManifest.entries.length,11);
});
test('provider-owned reply objects cannot change scored values after acceptance',async()=>{
  const base=recordedJudgePort(records);let first;
  const port={async complete(request){
    if(first)for(const d of dimensions)first.scores[d].score=5;
    const result=await base.complete(request);
    if(request.layer==='rubric'&&!first){first=result;for(const d of dimensions)result.scores[d].score=1;}
    return result;
  }};
  const result=await judgeCase({...config(),...sample,port});
  assert.equal(result.passed,false);
  assert.equal(result.judges[0].rubric.scores.detail.score,1);
  assert.equal(result.judges[0].rubric.attempts[0].reply.scores.detail.score,1);
});
test('changed request cannot reuse the frozen comparison cohort',async()=>{
  const r=await judgeCase({...config(),...sample,caseSpec:{...sample.caseSpec,request:'different request'}});
  assert.equal(r.status,'ungraded');assert.equal(r.reason,'invalid-prompt-cohort');
});
test('one wrong pairwise order invalidates calibration despite a correct median',async()=>{
  const base=recordedJudgePort(records);let mutated=false;
  const port={async complete(request){const r=await base.complete(request);if(!mutated&&request.layer==='pairwise'){
    mutated=true;r.winner=r.winner==='A'?'B':'A';}return r;}};
  const r=await calibrate({...config(),port});assert.equal(r.judgeDrift,true);assert.equal(r.valid,false);
});
const inventory=[{id:'cow-0',caseId:'cow'},{id:'tree-0',caseId:'tree'},{id:'tree-1',caseId:'tree'}];
const cohortId=cohort(defaultPanel);
const report=(patch={})=>summarize({runId:'run',cohort:cohortId,scheduled:inventory,
  results:inventory.map(s=>({id:s.id,status:'graded',passed:true,quality:s.caseId==='cow'?5:3,pairwise:1,imageDigest:digest(s.id),baselineIdentity:{runId:'opponent',runContentDigest:digest('opponent'),caseId:s.caseId,cohort:cohortId,imageDigest:digest(s.caseId),complete:true},cohort:cohortId})),
  calibration:{valid:true,cohort:cohortId},...patch});
test('all scheduled samples retained; errors, ungraded, stopped and missing are diagnostic only',()=>{
  const complete=report();assert.equal(complete.quality,4);assert.equal(complete.baselineEligible,true);assert.equal(complete.aggregateElo,1016);
  for(const status of ['errored','ungraded']){
    const rows=inventory.map((s,i)=>({id:s.id,status:i?status:'graded',passed:i?false:true,quality:5,pairwise:1,cohort:cohortId}));
    const r=report({results:rows});assert.equal(r.counts[status],2);assert.equal(r.coverage,1/3);assert.equal(r.passRate,1/3);
    assert.equal(r.quality,null);assert.equal(r.baselineEligible,false);assert.equal(compareRuns(r,complete).comparable,false);
  }
  const missing=report({results:[]});assert.equal(missing.counts.missing,3);assert.equal(missing.coverage,0);
  assert.equal(report({stopped:true}).baselineEligible,false);
  const invalid=report({calibration:{valid:false,cohort:cohortId}});assert.equal(invalid.quality,null);assert.equal(invalid.passRate,null);
  assert.throws(()=>report({results:[{id:'foreign',cohort:cohortId,status:'graded'}]}));
});
test('regression threshold both sides; changed cohort/inventory and partial comparisons rejected',()=>{
  const base=report(),candidate={...base,aggregateElo:986};assert.equal(compareRuns(candidate,base).regression,false);
  candidate.aggregateElo=985.99;assert.equal(compareRuns(candidate,base).regression,true);
  assert.equal(compareRuns({...base,cohort:'other'},base).comparable,false);
  assert.equal(compareRuns({...base,inventoryDigest:'other'},base).comparable,false);
});
