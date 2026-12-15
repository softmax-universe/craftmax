import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {runNightly,regressionAlert,baselineSamples} from '../nightly.mjs';
import {createSpendLedger} from '../spend.mjs';
import {recordedJudgePort} from '../judge.mjs';
import {promptSet} from '../prompts.mjs';
import {dimensions} from '../judge-policy.mjs';
import {renderReport,sparkline} from '../report.mjs';

const read=name=>JSON.parse(readFileSync(new URL(`../calibration/${name}.json`,import.meta.url),'utf8'));
const reference=read('reference-cow'),records=read('judge-replies').records;
const helper=['helper-model-v1'],critic=['critic-model-v1'];

// Offline orchestration doubles. Provenance flags are asserted by the nightly
// contract, so these doubles stand in for the live-paper host and live provider;
// they prove spend/baseline/Elo/report logic, NOT model quality.
function physical() {
  const states=new Map();let n=0;
  return {mode:'live-paper',
    async freshFixture({sample}){const f=structuredClone(reference),worldId=`orch-${sample.id}-${n++}`;states.set(worldId,f);return {worldId,region:f.region,groundY:f.groundY};},
    async scan({fixture,phase}){return states.get(fixture.worldId)[phase];},
    async sendOwnerChat(){},
    async nextEvent({fixture}){const f=states.get(fixture.worldId);
      if(!f.seen){f.seen=true;return {type:'preview',preview:{id:'p',expected:f.expected}};}return {type:'completion',status:'done'};},
    async confirmPreview(){},
    async quiesce({fixture}){return {quiescent:true,receiptsComplete:true,scopeEnforced:true,receipts:states.get(fixture.worldId).receipts};},
    async cleanup(){}};
}
function judgePort({onCall=()=>{}}={}) {
  const recorded=recordedJudgePort(records);let candidateCalls=0;
  return {mode:'live',async complete(request,opts) {
    onCall(request);
    try {return await recorded.complete(request,opts);}catch{}
    candidateCalls++;
    const layer=request.prompt.output.guesses?'recognition':request.prompt.output.scores?'rubric':'pairwise';
    if(layer==='recognition')return {binding:request.binding,guesses:['cow']};
    if(layer==='rubric')return {binding:request.binding,scores:Object.fromEntries(dimensions.map(d=>[d,{score:4,reason:'ok'}]))};
    return {binding:request.binding,winner:'tie',reason:'ok'};
  }};
}
const dirs=()=>({stateDir:mkdtempSync(join(tmpdir(),'bq4-state-')),outDir:mkdtempSync(join(tmpdir(),'bq4-out-'))});
const cfg=(d,extra={})=>({stateDir:d.stateDir,outDir:d.outDir,physicalPort:physical(),helperModelIds:helper,criticModelIds:critic,
  caseTimeoutMs:5000,operationTimeoutMs:5000,timeoutMs:5000,...extra});

test('recovery journal preserves calibration and scans before grading and the next fixture',async()=>{
  const d=dirs(),p=physical(),fresh=p.freshFixture;let fixtures=0,checked=false;
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const journal=join(d.stateDir,'runs',hash('interrupted'));
  p.freshFixture=async args=>{
    assert.equal(JSON.parse(readFileSync(join(d.outDir,'calibration.json'),'utf8')).valid,true);
    if(++fixtures===2){
      const progress=JSON.parse(readFileSync(join(journal,'progress.json'),'utf8'));
      assert.equal(progress.scheduled.length,promptSet.cases.length*3);
      assert.equal(progress.completed.length,1);
      assert.equal(progress.quality,null);assert.equal(progress.aggregateElo,null);
      assert.equal(progress.diagnostic,true);assert.equal(progress.status,'running');
      const physical=JSON.parse(readFileSync(join(journal,`${hash(progress.completed[0].id)}-physical.json`),'utf8'));
      assert.ok(physical.evidence.before);assert.ok(physical.evidence.after);
      assert.ok(existsSync(join(journal,`${hash(progress.completed[0].id)}.png`)));
      assert.equal(existsSync(join(d.stateDir,'baseline.json')),false);
      assert.equal(existsSync(join(d.outDir,'summary.json')),false);
      checked=true;
    }
    return fresh(args);
  };
  await runNightly({...cfg(d,{physicalPort:p}),runId:'interrupted',date:'2026-12-15',ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  assert.equal(fixtures,promptSet.cases.length*3);assert.equal(checked,true,'checkpoint assertions must not be swallowed as fixture errors');
});

test('SIGKILL after a sample retains private scans and calibration without promotion',async()=>{
  const d=dirs(),hash=s=>createHash('sha256').update(s).digest('hex');
  const journal=join(d.stateDir,'runs',hash('killed'));
  const moduleURL=name=>new URL(name,import.meta.url).href;
  const code=`
    import {readFileSync} from 'node:fs';
    import {runNightly} from ${JSON.stringify(moduleURL('../nightly.mjs'))};
    import {createSpendLedger} from ${JSON.stringify(moduleURL('../spend.mjs'))};
    import {recordedJudgePort} from ${JSON.stringify(moduleURL('../judge.mjs'))};
    import {dimensions} from ${JSON.stringify(moduleURL('../judge-policy.mjs'))};
    const reference=JSON.parse(readFileSync(new URL(${JSON.stringify(moduleURL('../calibration/reference-cow.json'))}),'utf8'));
    const records=JSON.parse(readFileSync(new URL(${JSON.stringify(moduleURL('../calibration/judge-replies.json'))}),'utf8')).records;
    ${physical.toString()}
    ${judgePort.toString()}
    const p=physical(),fresh=p.freshFixture;let n=0;
    p.freshFixture=async a=>{if(++n===2){console.log('checkpoint-ready');await new Promise(()=>{});}return fresh(a);};
    await runNightly({runId:'killed',date:'2026-12-15',...${JSON.stringify(d)},physicalPort:p,
      helperModelIds:['helper-model-v1'],criticModelIds:['critic-model-v1'],
      ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  `;
  const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});
  let stderr='';child.stderr.on('data',b=>{stderr+=b;});
  const exit=once(child,'exit');let timer;
  try {
    await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('checkpoint timeout: '+stderr)),60000);
      child.stdout.on('data',b=>{if(String(b).includes('checkpoint-ready'))resolve();});
      child.once('exit',()=>reject(Error('child exited before checkpoint: '+stderr)));
      child.once('error',reject);
    });
    child.kill('SIGKILL');await exit;
    const progress=JSON.parse(readFileSync(join(journal,'progress.json'),'utf8'));
    assert.equal(progress.completed.length,1);assert.equal(progress.scheduled.length,promptSet.cases.length*3);
    assert.equal(progress.quality,null);assert.equal(progress.aggregateElo,null);
    assert.equal(progress.diagnostic,true);assert.equal(progress.status,'running');
    const sample=JSON.parse(readFileSync(join(journal,`${hash(progress.completed[0].id)}-sample.json`),'utf8'));
    assert.ok(sample.evidence.before);assert.ok(sample.evidence.after);
    assert.ok(existsSync(join(journal,`${hash(progress.completed[0].id)}.png`)));
    assert.equal(JSON.parse(readFileSync(join(d.outDir,'calibration.json'),'utf8')).valid,true);
    for(const file of ['baseline.json','history.json'])assert.equal(existsSync(join(d.stateDir,file)),false);
    assert.equal(existsSync(join(d.outDir,'summary.json')),false);
  } finally {clearTimeout(timer);child.kill('SIGKILL');await exit;}
});

test('complete live-provenance run seeds a baseline, schedules the full prompt set and publishes a report',async()=>{
  const d=dirs(),ledger=createSpendLedger({capUsd:15});
  const r=await runNightly({...cfg(d),runId:'n1',date:'2026-12-10',ledger,port:judgePort()});
  assert.equal(r.report.counts.scheduled,promptSet.cases.length*3);
  assert.equal(r.report.counts.missing,0);
  assert.equal(r.report.baselineEligible,true);assert.equal(r.report.diagnostic,false);
  assert.equal(r.summary.seededBaseline,true);assert.ok(existsSync(join(d.stateDir,'baseline.json')));
  assert.equal(r.alert.status,'no-reference');assert.equal(r.exitCode,0);
  const html=readFileSync(join(d.outDir,'report.html'),'utf8');
  assert.match(html,/Coverage 100\.0%/);assert.match(html,/Spend \$0\.0000 of \$15\.00/);
  assert.doesNotMatch(html,/<script|worldId|orch-/);
  for(const c of promptSet.cases)assert.ok(html.includes(`>${c.id}<`),c.id);
});

test('later runs pair against the SAME stored baseline; ties keep Elo flat and no alert fires',async()=>{
  const d=dirs();
  await runNightly({...cfg(d),runId:'n1',date:'2026-12-09',ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  const second=await runNightly({...cfg(d),runId:'n2',date:'2026-12-10',ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  assert.deepEqual([...new Set(second.report.samples.map(s=>s.baselineIdentity.runId))],['n1']);
  assert.equal(second.report.aggregateElo,1000);assert.equal(second.alert.status,'no-reference');
  const third=await runNightly({...cfg(d),runId:'n3',date:'2026-12-11',ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  assert.deepEqual([...new Set(third.report.samples.map(s=>s.baselineIdentity.runId))],['n1'],'baseline is not silently rolled forward');
  assert.equal(third.alert.status,'ok');assert.equal(third.alert.referenceRun,'n2');assert.equal(third.alert.drop,0);assert.equal(third.exitCode,0);
  assert.equal(JSON.parse(readFileSync(join(d.stateDir,'history.json'),'utf8')).length,3);
  assert.match(readFileSync(join(d.outDir,'report.html'),'utf8'),/<polyline/);
  // Real report, reference raised by exactly the frozen threshold, then past it (strictly greater alerts).
  const ref=elo=>[{runId:'ref',report:{...third.report,runId:'ref',aggregateElo:elo}}];
  assert.equal(regressionAlert(third.report,ref(1030)).status,'ok');
  const bad=regressionAlert(third.report,ref(1032));
  assert.deepEqual([bad.status,bad.drop,bad.threshold],['regression',32,30]);
  assert.equal(regressionAlert({...third.report,cohort:'new-panel'},ref(1100)).status,'no-reference');
});

test('missing or corrupt baseline never silently removes pairwise opponents',()=>{
  const d=dirs(),imageDigest='sha256:'+'0'.repeat(64);
  const baseline={cohort:'c',samples:[{id:'cow',caseId:'cow',imageDigest}]};
  assert.throws(()=>baselineSamples(d.stateDir,baseline,'c',[{id:'cow'}]),/baseline image missing/);
  mkdirSync(join(d.stateDir,'png'));writeFileSync(join(d.stateDir,'png',`${imageDigest.slice(7)}.png`),'corrupt');
  assert.throws(()=>baselineSamples(d.stateDir,baseline,'c',[{id:'cow'}]),/baseline image corrupt/);
  assert.equal(baselineSamples(d.stateDir,baseline,'new-cohort',[{id:'cow'}]),null);
});

test('regressionAlert: strictly greater than the frozen threshold, same opponent only',()=>{
  const base={runId:'a',cohort:'c',baselineEligible:true,aggregateElo:1016};
  assert.equal(regressionAlert({...base,runId:'b',baselineEligible:false},[]).status,'not-evaluated');
  assert.equal(regressionAlert({...base,runId:'b'},[]).status,'no-reference');
  assert.equal(regressionAlert({...base,runId:'b',aggregateElo:null},[{report:base}]).status,'no-reference');
  assert.equal(regressionAlert({...base,runId:'b'},[{report:{...base,cohort:'other'}}]).status,'no-reference');
});

test('partial run at the spend cap is diagnostic: no quality/Elo, no baseline, report marked partial',async()=>{
  const d=dirs(),ledger=createSpendLedger({capUsd:15});let calls=0;
  const port=judgePort({onCall:()=>{calls++;}});
  const gated={mode:'live',async complete(q,o){const r=await port.complete(q,o);if(calls>=130)ledger.reserve(15)?.settle(15);return r;}};
  const r=await runNightly({...cfg(d),runId:'p1',date:'2026-12-10',ledger,port:gated});
  assert.equal(r.report.stopped,true);assert.equal(r.report.diagnostic,true);assert.equal(r.report.baselineEligible,false);
  assert.equal(r.report.quality,null);assert.equal(r.report.aggregateElo,null);
  assert.ok(r.report.counts.ungraded>0);
  assert.equal(r.report.counts.scheduled,promptSet.cases.length*3,'denominator never shrinks');
  assert.equal(existsSync(join(d.stateDir,'baseline.json')),false);
  assert.equal(r.exitCode,3);assert.match(readFileSync(join(d.outDir,'report.html'),'utf8'),/PARTIAL/);
  assert.ok(r.summary.spend.stopped);
});

test('non-live physical provenance is diagnostic only',async()=>{
  const d=dirs(),p=physical();p.mode='authored-recorded-paper';
  const r=await runNightly({...cfg(d,{physicalPort:p}),runId:'x',date:'2026-12-10',ledger:createSpendLedger({capUsd:15}),port:judgePort()});
  assert.equal(r.report.diagnostic,true);assert.equal(r.report.baselineEligible,false);assert.equal(r.report.quality,null);
});

test('judge drift: invalid calibration yields no quality result and no candidate world',async()=>{
  const d=dirs();let fixtures=0;const p=physical();const f=p.freshFixture;p.freshFixture=async a=>{fixtures++;return f(a);};
  const broken={mode:'live',async complete(q,o){const r=await judgePort().complete(q,o);
    return r.guesses?{...r,guesses:['pig']}:r;}};
  const r=await runNightly({...cfg(d,{physicalPort:p}),runId:'d',date:'2026-12-10',ledger:createSpendLedger({capUsd:15}),port:broken});
  assert.equal(r.report.calibration.valid,false);assert.equal(r.report.quality,null);assert.equal(fixtures,0);
  assert.match(readFileSync(join(d.outDir,'report.html'),'utf8'),/NO QUALITY RESULT/);
});

test('calibration diagnostics retain safe layer failure reasons without provider payloads',async()=>{
  const d=dirs();let fixtures=0;const p=physical();p.freshFixture=async()=>{fixtures++;throw Error('must not start');};
  const unavailable={mode:'live',async complete(){throw Error('private provider body must not be retained');}};
  const r=await runNightly({...cfg(d,{physicalPort:p}),runId:'unavailable',date:'2026-12-11',ledger:createSpendLedger({capUsd:15}),port:unavailable});
  const text=readFileSync(join(d.outDir,'calibration.json'),'utf8'),cal=JSON.parse(text);
  assert.equal(r.exitCode,3);assert.equal(fixtures,0);
  assert.equal(cal.controls[0].judges[0].recognitionStatus,'ungraded');
  assert.equal(cal.controls[0].judges[0].recognitionReason,'provider-unavailable');
  assert.equal(cal.controls[0].judges[0].rubricReason,null);
  assert.doesNotMatch(text,/private provider body/);
});

test('report escapes content and renders a trend only with at least two points',()=>{
  assert.match(sparkline([1000]),/Not enough/);assert.match(sparkline([1000,1010,990]),/<polyline/);
  const html=renderReport({report:{runId:'<x>',cohort:'sha256:'+'a'.repeat(64),provenance:'live-paper',counts:{scheduled:1,graded:1,passed:0,failed:1,errored:0,ungraded:0,missing:0},coverage:1,calibration:{valid:true},panel:[]},
    rows:[{caseId:'<img onerror=1>',status:'graded',passed:false}],trend:[],spend:{spentUsd:1,capUsd:15,calls:2,unknownCostCalls:0},alert:{status:'regression',drop:40,threshold:30},date:'d'});
  assert.doesNotMatch(html,/<img onerror|<x>/);assert.match(html,/REGRESSION/);
});
