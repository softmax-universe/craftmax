import {performance} from 'node:perf_hooks';
import {createTickGate,validateTickOptions} from '../tick-control.mjs';
import {promptSet} from './prompts.mjs';
import {axes,bounds,position,block,inside,key,scanToGrid,digest} from './scan.mjs';
import {checkCapture} from './checks.mjs';
import {caseSpec as catalogCaseSpec,checkCatalogCapture,getEntry,selectEntries} from './catalog/index.mjs';
import {captureScan} from './capture.mjs';
import {calibrate} from './calibration.mjs';
import {judgeCase} from './judge.mjs';
import {defaultPanel,cohort} from './judge-policy.mjs';
import {summarize} from './scoring.mjs';

const methods=['freshFixture','scan','sendOwnerChat','nextEvent','confirmPreview','quiesce','cleanup'];
const terminals=['done','failed','cancelled','timed_out','refused','question'];
const clone=structuredClone;
class Deadline extends Error { constructor(){super('case deadline exceeded');this.name='Deadline';} }
const milliseconds=(n,name)=>{if(!Number.isFinite(n)||n<=0||n>2147483647)throw new TypeError(`invalid ${name}`);return n;};

// Timeout aborts the in-flight call, but an AbortSignal is NOT a writer barrier.
// quiesce must revoke this fixture's helper admission, cancel/drain every writer
// (including stale callbacks), then return all ordered adapter mutation receipts.
async function bounded(call,timeoutMs,controller=new AbortController(),drain=false) {
  let timer;
  const pending=Promise.resolve().then(()=>call(controller.signal));
  try {
    return await Promise.race([
      pending,
      new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Deadline());},timeoutMs);})
    ]);
  } catch(error) {
    if(drain&&error instanceof Deadline) {
      // Setup owns partial-fixture teardown. Do not admit another world while
      // its abort handler is still closing clients or stopping Paper.
      clearTimeout(timer);
      const settled=await Promise.race([
        pending.then(()=>false,error=>!(error instanceof AggregateError)),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);})
      ]);
      error.undrained=!settled;
    }
    throw error;
  } finally {clearTimeout(timer);}
}
function fixtureGeometry(fixture) {
  if(!fixture||typeof fixture.worldId!=='string'||!fixture.worldId.trim())throw new TypeError('missing fresh world identity');
  const region=bounds(fixture.region),groundY=fixture.groundY;
  if(!Number.isSafeInteger(groundY)||region.min.y!==groundY+1)throw new TypeError('invalid fixture ground/region');
  return {region,groundY};
}
function validatePreview(preview,region,caseSpec) {
  if(!preview||typeof preview.id!=='string'||!preview.id||!Array.isArray(preview.expected)||!preview.expected.length)throw new TypeError('invalid trusted preview');
  if(preview.expected.length>caseSpec.budget.cells)return false;
  const seen=new Set();
  for(const p of preview.expected) {
    position(p);block(p.block);
    if(!inside(p,region)||seen.has(key(p)))throw new TypeError('preview outside region or duplicate cell');
    if(p.properties!==undefined&&(!p.properties||Array.isArray(p.properties)||typeof p.properties!=='object'
      ||Object.values(p.properties).some(v=>typeof v!=='string')))throw new TypeError('invalid preview properties');
    seen.add(key(p));
  }
  // This is admission, not a score. Only the final WORLD SCAN is rendered/graded.
  return preview.expected.length<=caseSpec.budget.cells&&axes.every(a=>
    Math.max(...preview.expected.map(p=>p[a]))-Math.min(...preview.expected.map(p=>p[a]))+1<=caseSpec.budget.dimensions[a]);
}
function validateBaseline(scan,region) {
  const grid=scanToGrid(scan);
  if(axes.some(a=>grid.bounds.min[a]>region.min[a]-1||grid.bounds.max[a]<region.max[a]+1))throw new TypeError('missing complete audit halo');
}

export function selectRunCases(catalog) {
  return catalog===undefined?clone(promptSet.cases):selectEntries(catalog).map(catalogCaseSpec);
}

/**
 * Reusable BQ-3 orchestration; no Minecraft/model simulation is implemented here.
 *
 * physicalPort (trusted host boundary), all methods async, single object arg:
 * - freshFixture({sample,caseSpec,signal}) -> {worldId,region,groundY,...handle}
 *   Must create a NEW flat Paper 1.21.8 world, online owned test owner, enforced
 *   claim, stocked source chest sized for the case; no helper edits via RCON.
 *   It owns cleanup of partial setup on rejection/abort. worldId cannot repeat.
 * - scan({fixture,phase:'before'|'after',signal}) -> complete world snapshot
 *   Includes build region + >= one-cell halo/support plane, independent of plans.
 * - sendOwnerChat({fixture,text,signal}) sends the exact request on real owner chat.
 * - nextEvent({fixture,signal}) -> {type:'preview',preview:{id,expected,...}},
 *   {type:'completion',status}, {type:'refused'|'question',reason?}, or
 *   {type:'progress'}. Preview is trusted pipeline output, not parsed owner prose.
 * - confirmPreview({fixture,preview,signal}) performs ONLY the scripted owner
 *   approval of this exact preview. No answering questions/material coaching.
 * - quiesce({fixture,completion,signal}) ->
 *   {quiescent:true,receiptsComplete:true,scopeEnforced:true,receipts:[raw results]}
 *   Mandatory physical writer barrier, even on timeout/refusal/error; receipts
 *   include every failed/cancelled/timed-out changed prefix, not only successes.
 * - cleanup({fixture,signal}) removes this fixture/world after scan, even on error.
 *
 * No artifact/preview is accepted in place of scan. Ports receive private copies
 * of caller configuration. Returned evidence is diagnostic, NOT physical proof
 * without a real implementation of the above boundary (offline tests are units).
 *
 * catalog: optional selector {case} or {tier}, or {} for the full catalog.
 * scheduled: immutable inventory [{id,caseId,baseline?,baselineIdentity?}].
 * Returns {calibration,results,report}; results retain actual snapshots, hard
 * checks, PNG capture and BQ-2 judge result. All scheduled slots get a result.
 */
export async function runPaperRun({runId,scheduled,catalog,physicalPort,port,panel=defaultPanel,
  helperModelIds,criticModelIds,caseTimeoutMs=600000,operationTimeoutMs=30000,timeoutMs=30000,
  tickMode='realtime',freezeDuringLlm=false}) {
  validateTickOptions({tickMode,freezeDuringLlm});
  if((tickMode!=='realtime'||freezeDuringLlm)&&
    (physicalPort?.ownsDisposableServer!==true||typeof physicalPort.tickCommand!=='function'||typeof physicalPort.configureTicks!=='function'))
    throw new TypeError('tick control requires an owned disposable physical port with inference hooks');
  ({runId,scheduled,panel,helperModelIds,criticModelIds}=clone({runId,scheduled,panel,helperModelIds,criticModelIds}));
  milliseconds(caseTimeoutMs,'case timeout');milliseconds(operationTimeoutMs,'operation timeout');
  if(typeof runId!=='string'||!runId.trim()||!Array.isArray(scheduled)||!scheduled.length)throw new TypeError('invalid run inventory');
  if(!physicalPort||methods.some(m=>typeof physicalPort[m]!=='function'))throw new TypeError('incomplete physical port');
  const cases=new Map(selectRunCases(catalog).map(c=>[c.id,c])),ids=new Set();
  for(const s of scheduled) {
    if(!s||typeof s.id!=='string'||!s.id.trim()||ids.has(s.id)||!cases.has(s.caseId))throw new TypeError('invalid/duplicate scheduled sample');
    ids.add(s.id);
  }
  const catalogRun=catalog!==undefined;
  const inventory=scheduled.map(({id,caseId})=>({id,caseId})),cohortId=cohort(panel);
  const config={port,panel,helperModelIds,criticModelIds,timeoutMs};
  let calibration;
  try {calibration=await calibrate(config);}
  catch {calibration={valid:false,cohort:cohortId,reason:'calibration-error'};}
  const results=[],worlds=new Set();
  let unsafeToContinue=false;
  for(const sample of scheduled) {
    const identity={id:sample.id,caseId:sample.caseId,cohort:cohortId};
    if(unsafeToContinue) {
      results.push({...identity,status:'errored',passed:false,quality:null,reason:'physical-cleanup-unconfirmed'});continue;
    }
    if(calibration.valid!==true||calibration.cohort!==cohortId) {
      results.push({...identity,status:'ungraded',passed:false,reason:'invalid-calibration'});continue;
    }
    const caseSpec=cases.get(sample.caseId);
    const entry=catalogRun?getEntry(sample.caseId):undefined;
    const physical=await captureCase({physicalPort,sample,caseSpec,entry,worlds,caseTimeoutMs,operationTimeoutMs,tickMode,freezeDuringLlm});
    unsafeToContinue=physical.unsafeToContinue===true;
    if(physical.status==='errored') {results.push({...physical,...identity});continue;}
    let judged;
    try {
      judged=await judgeCase({caseSpec:clone(caseSpec),hard:physical.hard,capture:physical.capture,catalog:catalogRun,
        baseline:sample.baseline,baselineIdentity:sample.baselineIdentity,...config});
    } catch {judged={status:'ungraded',passed:false,reason:'judge-error'};}
    // Deterministic physical failure is a scored failure even if vision is
    // unavailable. Keep visual coverage separately; never invent judge scores.
    const physicalFailure=physical.completion!=='done'||!physical.hard.pass;
    results.push({...physical,...judged,...identity,
      status:physicalFailure?'graded':judged.status,visualStatus:judged.status,
      passed:judged.passed===true&&!physicalFailure,
      reason:physical.failureReason??judged.reason??null});
  }
  const summary=summarize({runId,cohort:cohortId,scheduled:inventory,results,calibration});
  const counts=new Map();for(const s of scheduled)counts.set(s.caseId,(counts.get(s.caseId)??0)+1);
  const promptSetComplete=!catalogRun&&cases.size===counts.size&&new Set(counts.values()).size===1;
  const provenance=physicalPort.mode??'unspecified';
  // Fixture grades are useful assertions, never model-quality/promotion evidence.
  const diagnostic=summary.diagnostic||!promptSetComplete||provenance!=='live-paper'||port.mode!=='live';
  const {contentDigest:_,...report}=summary;
  Object.assign(report,{provenance,promptSetComplete,diagnostic,
    visualUngraded:results.filter(r=>r.visualStatus==='ungraded').length,
    baselineEligible:summary.baselineEligible&&!diagnostic,
    quality:diagnostic?null:summary.quality,aggregateElo:diagnostic?null:summary.aggregateElo});
  return {calibration,results,report:{...report,contentDigest:digest(report)}};
}

async function captureCase({physicalPort:physical,sample,caseSpec,entry,worlds,caseTimeoutMs,operationTimeoutMs,tickMode,freezeDuringLlm}) {
  let tickGate;
  let fixture,geometry,before,after,barrier,expected,completion='failed',failureReason=null,errorPhase=null;
  let targetConfirmed=false,phase='fixture',barrierAttempted=false,unsafeToContinue=false;
  const controller=new AbortController();
  const op=(method,args)=>bounded(signal=>physical[method]({...args,signal}),operationTimeoutMs,
    new AbortController(),method==='freshFixture'||method==='cleanup');
  try {
    fixture=await op('freshFixture',{sample:{id:sample.id,caseId:sample.caseId},caseSpec:clone(caseSpec)});
    geometry=fixtureGeometry(fixture);
    if(worlds.has(fixture.worldId))throw new TypeError('fixture reused a world');
    worlds.add(fixture.worldId);
    phase='baseline';before=clone(await op('scan',{fixture,phase:'before'}));validateBaseline(before,geometry.region);
    const deadline=performance.now()+caseTimeoutMs;
    const build=(method,args)=>{
      const remaining=deadline-performance.now();
      if(remaining<=0)throw new Deadline();
      return bounded(signal=>physical[method]({...args,signal}),remaining,controller);
    };
    phase='ticks';
    if(tickMode!=='realtime'||freezeDuringLlm){
      tickGate=createTickGate({tickMode,freezeDuringLlm,owned:true,command:command=>op('tickCommand',{fixture,command})});
      await op('configureTicks',{fixture,tickGate});
      await tickGate.start();
    }
    phase='chat';
    const origin=entry?` Origin x,y,z=(${geometry.region.min.x},${geometry.region.min.y},${geometry.region.min.z}).`:'';
    const text=caseSpec.request+origin;
    if(entry&&text.length>256)throw new RangeError('catalog owner request exceeds mc.heard limit');
    await build('sendOwnerChat',{fixture,text});
    for(;;) {
      phase='event';const event=clone(await build('nextEvent',{fixture}));
      if(event?.type==='progress')continue;
      if(event?.type==='preview') {
        if(targetConfirmed){completion='question';failureReason='additional-confirmation-required';break;}
        if(!validatePreview(event.preview,geometry.region,caseSpec)){completion='failed';failureReason='preview-budget-exceeded';break;}
        phase='confirmation';
        await build('confirmPreview',{fixture,preview:clone(event.preview)});
        expected=clone(event.preview.expected);targetConfirmed=true;continue;
      }
      if(event?.type==='refused'||event?.type==='question') {
        completion=event.type;failureReason=event.type;break;
      }
      if(event?.type==='completion'&&terminals.includes(event.status)) {
        completion=event.status;failureReason=completion==='done'?null:completion;break;
      }
      throw new TypeError('invalid helper lifecycle event');
    }
  } catch(error) {
    if(error instanceof Deadline&&['chat','event','confirmation'].includes(phase)) {
      completion='timed_out';failureReason='timed_out';
    } else {
      errorPhase=phase;unsafeToContinue=error.undrained===true||(phase==='fixture'&&error instanceof AggregateError);
      console.error(`BQ physical ${phase}:`,error.message);
    }
  } finally {
    controller.abort();
    if(tickGate)try{await tickGate.close();}catch{errorPhase??='ticks';unsafeToContinue=true;}
  }
  // Never infer quiescence from a helper's "done", an abort or a socket close.
  if(fixture) {
    try {
      phase='quiesce';barrierAttempted=true;
      barrier=clone(await op('quiesce',{fixture,completion}));
      if(barrier?.quiescent!==true||barrier.receiptsComplete!==true||barrier.scopeEnforced!==true||!Array.isArray(barrier.receipts))throw new TypeError('missing writer barrier/receipt/scope proof');
      if(!errorPhase) {phase='final-scan';after=clone(await op('scan',{fixture,phase:'after'}));}
    } catch {errorPhase??=phase;}
  }
  let result;
  if(!errorPhase) {
    try {
      phase='capture';
      const evidence={...geometry,before,after,expected,targetConfirmed,receipts:barrier.receipts,completion};
      const hard=entry?checkCatalogCapture(evidence,entry):checkCapture(evidence,caseSpec);
      const capture=captureScan(after,geometry.region);
      result={completion,failureReason:failureReason??hard.failureReason??(hard.pass?null:'hard-checks-failed'),worldId:fixture.worldId,evidence,hard,capture};
    } catch {errorPhase=phase;}
  }
  if(fixture) {
    try {await op('cleanup',{fixture});}
    catch {errorPhase='cleanup';unsafeToContinue=true;}
  }
  if(errorPhase)return {status:'errored',passed:false,quality:null,reason:`physical-${errorPhase}-error`,
    completion,worldId:fixture?.worldId??null,barrierAttempted,unsafeToContinue};
  return result;
}
