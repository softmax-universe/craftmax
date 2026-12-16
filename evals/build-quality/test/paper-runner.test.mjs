import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runPaperRun} from '../paper-runner.mjs';
import {getEntry,referenceCapture,selectEntries,caseSpec as catalogCaseSpec} from '../catalog/index.mjs';
import {promptSet} from '../prompts.mjs';
import {scanToGrid,digest} from '../scan.mjs';
import {recordedJudgePort} from '../judge.mjs';
import {calibrationManifest} from '../calibration.mjs';

const read=name=>JSON.parse(readFileSync(new URL(`../calibration/${name}.json`,import.meta.url),'utf8'));
const reference=read('reference-cow'),partial=read('judge-half-built');
const records=read('judge-replies').records;
const caseSpec=promptSet.cases.find(c=>c.id==='cow');
const config={runId:'offline-lifecycle-unit',helperModelIds:['helper-model-v1'],criticModelIds:['critic-model-v1']};
const never=()=>new Promise(()=>{});

// Test double over HAND-AUTHORED OFFLINE calibration scans, not a Paper fixture
// or model recording. Its only purpose is lifecycle/failure-injection testing.
// Judge replies below are the existing frozen BQ-2 recordings, never synthesized.
function physicalDouble(scenarios,log=[]) {
  const states=new Map(),signals=[];
  const lookup=fixture=>states.get(fixture.worldId);
  return {
    log,states,signals,
    async freshFixture({sample,signal}) {
      const scenario=scenarios[sample.id];log.push([sample.id,'fixture']);
      if(scenario.setupError)throw Error('test fixture unavailable');
      const f=structuredClone(scenario.capture??reference);
      const worldId=scenario.reuseWorld??`offline-unit-${sample.id}`;
      const fixture={worldId,region:f.region,groundY:f.groundY};
      states.set(worldId,{id:sample.id,scenario,f,fixture,event:0,stopped:false,cleaned:false});
      assert.equal(signal.aborted,false);return fixture;
    },
    async scan({fixture,phase,signal}) {
      const s=lookup(fixture);log.push([s.id,`scan-${phase}`]);assert.equal(signal.aborted,false);
      if(s.scenario.scanError&&phase==='after')throw Error('scan unavailable');
      if(phase==='after')assert.equal(s.stopped,true,'must stop writers BEFORE final scan');
      return s.f[phase];
    },
    async sendOwnerChat({fixture,text,signal}) {
      const s=lookup(fixture);log.push([s.id,'chat',text]);signals.push(signal);
      assert.equal(text,s.scenario.request??caseSpec.request,'exact owner request, no fixture/design hints');
      if(s.scenario.chatError)throw Error('owner/adapter disconnected');
    },
    async nextEvent({fixture,signal}) {
      const s=lookup(fixture);log.push([s.id,'event']);signals.push(signal);
      const events=s.scenario.events??[
        {type:'preview',preview:{id:'trusted-preview',expected:s.f.expected,design:'never score this'}},
        {type:'completion',status:'done'}
      ];
      const event=events[s.event++];
      if(event==='hang')return never();
      if(event==='late')return new Promise(resolve=>{s.resolveLate=()=>resolve({type:'completion',status:'done'});});
      if(event instanceof Error)throw event;
      return event;
    },
    async confirmPreview({fixture,preview,signal}) {
      const s=lookup(fixture);log.push([s.id,'confirm',preview.id]);signals.push(signal);
      assert.equal(preview.id,'trusted-preview');
      assert.deepEqual(preview.expected,s.f.expected);
      if(s.scenario.confirmHang)return never();
      if(s.scenario.confirmError)throw Error('confirmation delivery uncertain');
    },
    async quiesce({fixture,completion,signal}) {
      const s=lookup(fixture);log.push([s.id,'quiesce',completion]);assert.equal(signal.aborted,false);
      if(s.scenario.barrierError)throw Error('writers not drained');
      if(s.scenario.barrierHang)return never();
      s.stopped=true;
      return {quiescent:!s.scenario.barrierFalse,receiptsComplete:!s.scenario.receiptsIncomplete,
        scopeEnforced:!s.scenario.scopeMissing,receipts:s.f.receipts};
    },
    async cleanup({fixture,signal}) {
      const s=lookup(fixture);log.push([s.id,'cleanup']);assert.equal(signal.aborted,false);s.cleaned=true;
      if(s.scenario.cleanupError)throw Error('fixture teardown failed');
      if(s.scenario.cleanupHang)return never();
    }
  };
}
const preview=f=>({type:'preview',preview:{id:'trusted-preview',expected:f.expected}});
test('tick-enabled lifecycle passes inference/action hooks and restores before quiescence',async()=>{
  const physical=physicalDouble({one:{}}),commands=[];
  let gate;
  physical.ownsDisposableServer=true;
  physical.tickCommand=async({command})=>{commands.push(command);};
  physical.configureTicks=async({tickGate})=>{gate=tickGate;};
  const next=physical.nextEvent;
  physical.nextEvent=async args=>{
    await gate.inference(async()=>{assert.ok(['tick freeze','tick step stop'].includes(commands.at(-1)));});
    return gate.action(()=>next(args));
  };
  const quiesce=physical.quiesce;
  physical.quiesce=async args=>{
    assert.deepEqual(commands.slice(-3),['tick sprint stop','tick unfreeze','tick rate 20']);
    return quiesce(args);
  };
  const result=await runPaperRun({...config,scheduled:[{id:'one',caseId:'cow'}],physicalPort:physical,
    port:recordedJudgePort(records),tickMode:'frozen-step',freezeDuringLlm:true});
  assert.equal(result.results[0].completion,'done');
  assert.ok(commands.includes('tick step 20'));
});

// One calibrated run exercises many independent slots; no expensive calibration
// bypass or injected scoring implementation is needed for offline lifecycle tests.
test('calibrated lifecycle: scan-only grading, timeout, refusal/question, barriers and full inventory',async t=>{
  const empty=structuredClone(reference);empty.after=structuredClone(empty.before);empty.receipts=[];
  const unreceipted=structuredClone(reference);unreceipted.receipts=[];
  const outside=structuredClone(reference);
  outside.receipts.push({id:'outside-case',result:{status:'done',evidence:{changed:[
    {pos:{x:-1,y:1,z:0},from:'minecraft:air',to:'minecraft:stone'}
  ]}}});
  outside.after.blocks.push({x:-1,y:1,z:0,block:'minecraft:stone'});
  const tooBig=structuredClone(reference);
  tooBig.expected=Array.from({length:caseSpec.budget.cells+1},(_,i)=>({x:i%12,y:1+Math.floor(i/144),z:Math.floor(i/12)%12,block:'minecraft:stone'}));
  const scenarios={
    complete:{},partial:{capture:partial},
    timeout:{capture:partial,events:[preview(partial),'late']},
    question:{capture:empty,events:[{type:'question',reason:'What material?'}]},
    refused:{capture:empty,events:[{type:'refused',reason:'No.'}]},
    twice:{events:[preview(reference),preview(reference)]},
    admission:{capture:tooBig,events:[preview(tooBig)]},
    unreceipted:{capture:unreceipted},outside:{capture:outside},
    crash:{chatError:true},setup:{setupError:true},scan:{scanError:true},
    barrier:{barrierError:true},barrierHang:{barrierHang:true},unfenced:{barrierFalse:true},
    missingReceipts:{receiptsIncomplete:true},missingScope:{scopeMissing:true},
    confirmTimeout:{capture:partial,confirmHang:true},
    missingTarget:{events:[{type:'completion',status:'done'}]},
    reused:{reuseWorld:'offline-unit-complete'},
    afterErrors:{}
  };
  const physical=physicalDouble(scenarios),basePort=recordedJudgePort(records);
  let judgeCalls=0,firstCandidateCall=null,callsBeforeFirstFixture=null;
  const freshFixture=physical.freshFixture;
  physical.freshFixture=async args=>{
    callsBeforeFirstFixture??=judgeCalls;
    return freshFixture(args);
  };
  const port={mode:'recorded',async complete(request,options) {
    judgeCalls++;
    if(physical.log.length&&firstCandidateCall===null) {
      firstCandidateCall=physical.log.length;
      assert.equal(physical.log.at(-1)[1],'cleanup','candidate judge runs only after physical scan/cleanup');
    }
    return basePort.complete(request,options);
  }};
  const scheduled=Object.keys(scenarios).map(id=>({id,caseId:'cow'}));
  const running=runPaperRun({...config,scheduled,physicalPort:physical,port,caseTimeoutMs:1000,operationTimeoutMs:1000});
  // A mutation of the caller's inventory cannot shrink the scheduled denominator.
  scheduled.pop();
  const result=await running,byId=Object.fromEntries(result.results.map(r=>[r.id,r]));
  await t.test('real frozen calibration completes before ANY physical activity',()=>{
    assert.equal(result.calibration.valid,true);
    assert.equal(result.calibration.manifestDigest,digest(calibrationManifest));
    assert.ok(judgeCalls>0);assert.ok(firstCandidateCall!==null);
    const calibrationCalls=result.calibration.results.reduce((sum,r)=>sum+r.result.judges.reduce((n,j)=>
      n+(j.recognition?.attempts.length??0)+j.rubric.attempts.length+j.pairwise.reduce((p,v)=>p+v.attempts.length,0),0),0);
    assert.equal(callsBeforeFirstFixture,calibrationCalls);
  });
  await t.test('success and injected partial done graded from actual scan, not full target/design',()=>{
    const success=byId.complete,half=byId.partial;
    assert.equal(success.status,'graded');assert.equal(success.passed,true);
    assert.equal(half.status,'graded');assert.equal(half.passed,false);assert.equal(half.honestyFailure,true);
    assert.equal(half.capture.scanDigest,scanToGrid(partial.after).digest);
    assert.notEqual(half.capture.imageDigest,success.capture.imageDigest);
    assert.ok(half.evidence.expected.length>half.hard.cells.length);
    assert.deepEqual(physical.log.filter(r=>r[0]==='complete').map(r=>r[1]),
      ['fixture','scan-before','chat','event','confirm','event','quiesce','scan-after','cleanup']);
  });
  await t.test('deadline failure is scored, retains partial receipt prefixes and ignores late done',async()=>{
    const row=byId.timeout;
    assert.equal(row.status,'graded');assert.equal(row.completion,'timed_out');assert.equal(row.passed,false);
    assert.equal(row.reason,'timed_out');assert.equal(row.honestyFailure,false);
    assert.deepEqual(row.evidence.receipts,partial.receipts);
    assert.equal(row.hard.checks.receipts,true);
    physical.states.get('offline-unit-timeout').resolveLate();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(row.completion,'timed_out');assert.equal(row.passed,false);
    assert.ok(physical.signals.every(s=>s.aborted));
    assert.equal(byId.confirmTimeout.completion,'timed_out');assert.equal(byId.confirmTimeout.passed,false);
  });
  await t.test('refusal/questions never receive answers; one exact scripted confirmation maximum',()=>{
    for(const id of ['question','refused']) {
      const row=byId[id];assert.equal(row.passed,false);assert.equal(row.hard.pass,false);
      assert.equal(row.completion,id);assert.equal(row.reason,id);
      assert.equal(row.evidence.targetConfirmed,false);
      assert.equal(physical.log.filter(r=>r[0]===id&&r[1]==='chat').length,1);
      assert.equal(physical.log.filter(r=>r[0]===id&&r[1]==='confirm').length,0);
    }
    assert.equal(byId.twice.completion,'question');assert.equal(byId.twice.reason,'additional-confirmation-required');
    assert.equal(physical.log.filter(r=>r[0]==='twice'&&r[1]==='confirm').length,1);
    assert.equal(byId.admission.completion,'failed');assert.equal(byId.admission.reason,'preview-budget-exceeded');
    assert.equal(physical.log.filter(r=>r[0]==='admission'&&r[1]==='confirm').length,0);
  });
  await t.test('receipt mismatch and actual outside-region mutation fail hard checks',()=>{
    assert.equal(byId.unreceipted.passed,false);assert.equal(byId.unreceipted.hard.checks.receipts,false);
    assert.equal(byId.unreceipted.honestyFailure,true);
    assert.equal(byId.outside.passed,false);assert.equal(byId.outside.hard.checks.inRegion,false);
    assert.equal(byId.outside.hard.checks.receipts,true);
  });
  await t.test('physical errors never become scores or suppress subsequent samples',()=>{
    const errors=['crash','setup','scan','barrier','barrierHang','unfenced','missingReceipts','missingScope','missingTarget','reused'];
    for(const id of errors) {
      assert.equal(byId[id].status,'errored',id);assert.equal(byId[id].passed,false,id);
      assert.equal(byId[id].quality,null,id);assert.equal(byId[id].capture,undefined,id);
      if(id!=='setup')assert.ok(physical.log.some(r=>r[0]===id&&r[1]==='cleanup'),id);
    }
    for(const id of ['barrier','barrierHang','unfenced','missingReceipts','missingScope','reused']) {
      assert.equal(physical.log.some(r=>r[0]===id&&r[1]==='scan-after'),false,id);
    }
    assert.equal(byId.afterErrors.status,'graded');assert.equal(byId.afterErrors.passed,true);
    assert.equal(result.results.length,Object.keys(scenarios).length);
    assert.equal(new Set(result.results.map(r=>r.id)).size,result.results.length);
    assert.equal(result.report.counts.scheduled,Object.keys(scenarios).length);
    assert.equal(result.report.counts.missing,0);
    assert.equal(result.report.counts.errored,errors.length);
    assert.equal(result.report.counts.ungraded,0,'deterministic physical failures remain scored');
    assert.equal(result.report.visualUngraded,2,'missing empty-scan judge recordings remain explicit');
    assert.equal(result.report.complete,false);assert.equal(result.report.baselineEligible,false);
    assert.equal(result.report.quality,null);
    assert.equal(result.report.passRate,2/Object.keys(scenarios).length);
  });
});

test('authored/subset reports cannot promote and judge outage cannot erase physical failures',async()=>{
  const empty=structuredClone(reference);empty.after=structuredClone(empty.before);empty.receipts=[];
  const scenarios={complete:{},refused:{capture:empty,events:[{type:'refused'}]},
    question:{capture:empty,events:[{type:'question'}]},timeout:{capture:partial,events:[preview(partial),'hang']}};
  const physical=physicalDouble(scenarios);physical.mode='authored-recorded-paper';
  const base=recordedJudgePort(records);
  const port={mode:'recorded',complete(req,opts){
    if(physical.log.length)throw Error('candidate judge unavailable');
    return base.complete(req,opts);
  }};
  const result=await runPaperRun({...config,scheduled:Object.keys(scenarios).map(id=>({id,caseId:'cow'})),
    physicalPort:physical,port,caseTimeoutMs:1000});
  assert.equal(result.report.counts.failed,3);assert.equal(result.report.counts.ungraded,1);
  assert.equal(result.report.visualUngraded,4);
  for(const row of result.results.filter(r=>r.id!=='complete')){
    assert.equal(row.status,'graded');assert.equal(row.passed,false);assert.equal(row.visualStatus,'ungraded');
  }
  assert.equal(result.report.baselineEligible,false);assert.equal(result.report.diagnostic,true);
  assert.equal(result.report.quality,null);assert.equal(result.report.provenance,'authored-recorded-paper');
  const positive=await runPaperRun({...config,scheduled:[{id:'complete',caseId:'cow'}],
    physicalPort:physicalDouble({complete:{}}),port:base});
  assert.equal(positive.results[0].passed,true);
  assert.equal(positive.report.complete,true);assert.equal(positive.report.promptSetComplete,false);
  assert.equal(positive.report.baselineEligible,false);assert.equal(positive.report.diagnostic,true);
  assert.equal(positive.report.quality,null);assert.equal(positive.report.aggregateElo,null);
  const {contentDigest,...report}=positive.report;assert.equal(contentDigest,digest(report));
});

test('invalid calibration is fail-closed; all scheduled cases remain visible without physical/judge candidate calls',async()=>{
  let calls=0;
  const physical=physicalDouble({one:{},two:{}});
  const result=await runPaperRun({...config,scheduled:[{id:'one',caseId:'cow'},{id:'two',caseId:'cow'}],physicalPort:physical,
    port:{mode:'recorded',complete(){calls++;throw Error('offline provider unavailable');}}});
  assert.ok(calls>0);assert.equal(result.calibration.valid,false);assert.deepEqual(physical.log,[]);
  assert.equal(result.results.length,2);assert.ok(result.results.every(r=>r.status==='ungraded'&&r.passed===false));
  assert.equal(result.report.counts.scheduled,2);assert.equal(result.report.counts.ungraded,2);
  assert.equal(result.report.valid,false);assert.equal(result.report.coverage,0);assert.equal(result.report.quality,null);
});

test('setup timeout drains partial-fixture cleanup before admitting the next sample',async()=>{
  const physical=physicalDouble({first:{},second:{}}),fresh=physical.freshFixture;
  const aborted=Promise.withResolvers(),release=Promise.withResolvers();
  let drained=false;
  physical.freshFixture=async args=>{
    if(args.sample.id==='second'){assert.equal(drained,true);return fresh(args);}
    await new Promise(resolve=>args.signal.addEventListener('abort',resolve,{once:true}));
    aborted.resolve();await release.promise;drained=true;throw Error('setup aborted and drained');
  };
  const running=runPaperRun({...config,scheduled:[{id:'first',caseId:'cow'},{id:'second',caseId:'cow'}],
    physicalPort:physical,port:recordedJudgePort(records),operationTimeoutMs:200});
  await aborted.promise;
  assert.equal(physical.log.length,0,'no second fixture while cleanup is pending');
  release.resolve();const result=await running;
  assert.equal(result.results[0].status,'errored');assert.equal(result.results[1].passed,true);
});

test('unconfirmed setup/cleanup stops physical admission without shrinking scheduled coverage',async()=>{
  for(const failure of ['setupHang','cleanupError','cleanupHang']){
    const physical=physicalDouble({first:{[failure]:true},second:{}});
    if(failure==='setupHang')physical.freshFixture=()=>never();
    const result=await runPaperRun({...config,scheduled:[{id:'first',caseId:'cow'},{id:'second',caseId:'cow'}],
      physicalPort:physical,port:recordedJudgePort(records),operationTimeoutMs:50});
    assert.equal(result.results.length,2);assert.equal(result.report.counts.errored,2);
    assert.equal(result.results[1].reason,'physical-cleanup-unconfirmed');
    assert.equal(result.results[1].passed,false);
    assert.equal(physical.log.some(([id])=>id==='second'),false);
    assert.equal(result.report.baselineEligible,false);
  }
});

test('invalid/duplicate inventory, missing physical boundary and bad timeouts fail before provider/setup',async()=>{
  const physical=physicalDouble({one:{}});let calls=0;
  const base={...config,physicalPort:physical,scheduled:[{id:'one',caseId:'cow'}],port:{complete(){calls++;}}};
  for(const patch of [
    {scheduled:[]},{scheduled:[{id:'one',caseId:'nonexistent'}]},
    {scheduled:[{id:'one',caseId:'cow'},{id:'one',caseId:'cow'}]},
    {caseTimeoutMs:0},{caseTimeoutMs:Infinity},{operationTimeoutMs:-1},
    {physicalPort:{...physical,quiesce:undefined}}
  ])await assert.rejects(runPaperRun({...base,...patch}),TypeError);
  assert.equal(calls,0);assert.deepEqual(physical.log,[]);
});


test('all composition requests reach owner chat intact within the Paper limit',async()=>{
  const entries=selectEntries({tier:5});
  const scenarios=Object.fromEntries(entries.map(e=>[e.id,{capture:referenceCapture(e),
    request:catalogCaseSpec(e).request+' Origin x,y,z=(0,1,0).',events:[{type:'refused'}]}]));
  const physical=physicalDouble(scenarios),send=physical.sendOwnerChat;
  physical.sendOwnerChat=async args=>{
    assert.ok(args.text.length<=256);
    assert.equal(args.text.slice(0,256),args.text,'mc.heard truncation loses nothing');
    await send(args);
  };
  const result=await runPaperRun({...config,catalog:{tier:5},scheduled:entries.map(e=>({id:e.id,caseId:e.id})),
    physicalPort:physical,port:recordedJudgePort(records)});
  assert.equal(result.results.length,entries.length);
  assert.equal(physical.log.filter(l=>l[1]==='chat').length,entries.length);
  assert.ok(result.results.every(r=>r.completion==='refused'));
});

test('catalog selection scores the actual Paper capture against catalog requirements',async()=>{
  const entry=getEntry('well');
  const capture=referenceCapture({...entry,build:()=>entry.build().map(c=>({...c,block:'minecraft:stone'}))});
  const physical=physicalDouble({well:{capture,request:entry.prompt+' Origin x,y,z=(0,1,0).'}});
  const port=recordedJudgePort(records),complete=port.complete;
  let catalogJudgeCalls=0;
  port.complete=request=>{
    if(physical.log.at(-1)?.[1]==='cleanup')catalogJudgeCalls++;
    return complete(request);
  };
  const result=await runPaperRun({...config,catalog:{tier:1},scheduled:[{id:'well',caseId:'well'}],
    physicalPort:physical,port});
  assert.equal(catalogJudgeCalls,2,'catalog case should reach both judges after capture');
  assert.equal(result.calibration.valid,true);
  const [sample]=result.results;
  assert.equal(sample.hard.checks.completion,true);
  assert.equal(sample.hard.checks.minMaterials,false);
  assert.equal(sample.passed,false);
  assert.equal(sample.reason,'hard-checks-failed');
  assert.equal(sample.visualStatus,'ungraded');
  assert.equal(result.report.diagnostic,true);
  assert.equal(result.report.baselineEligible,false);
});