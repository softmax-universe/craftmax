// Resumable serial physical trial engine. Persist before mutation, never retry an admission.
import assert from 'node:assert/strict';
import { createModelPort, recordedBackend, recordingKey, canonicalJSON } from '../../minds/model-port/index.js';
import { TRIAL_PROFILES, VARIANTS, trialRequest } from './trial-requests.mjs';
import { trustedCase, judgeWorldDetails } from './trial-world.mjs';
import { summarize } from './score.mjs';
export function trialPlan(cases){
  return cases.flatMap(c=>TRIAL_PROFILES.flatMap(profile=>VARIANTS.map(variant=>({trialId:`${c.id}:${profile}:${variant}`,caseId:c.id,profile,variant,request:trialRequest(c,variant)}))));
}
export function newCampaign(cases,identity){
  return {version:1,kind:'recorded-physical-trials',identity,baselines:cases.map(c=>({caseId:c.id,status:'pending'})),
    trials:trialPlan(cases).map(p=>({...p,status:'pending'}))};
}
export function validateCampaign(state,cases,identity){
  assert.equal(state.version,1);assert.equal(state.kind,'recorded-physical-trials');
  assert.deepEqual(state.identity,identity,'campaign input/source/recording drift');
  assert.deepEqual(state.baselines.map(b=>b.caseId),cases.map(c=>c.id),'baseline plan drift');
  assert.deepEqual(state.trials.map(({trialId,caseId,profile,variant,request})=>({trialId,caseId,profile,variant,request})),trialPlan(cases),'trial plan drift');
  for(const r of [...state.baselines,...state.trials])assert.ok(['pending','running','done'].includes(r.status),'invalid checkpoint state');
  for(const b of state.baselines)if(b.status==='done')assert.ok(b.observation&&!b.error,'invalid trusted baseline');
  for(const row of state.trials){
    if(row.event)assert.equal(row.event.correlation_id,row.trialId,'reply correlation differs');
    if(row.status==='done')assert.ok(Boolean(row.error)!==Boolean(row.observation),'completed trial needs exactly observation or error');
    if(row.observation)assert.ok(row.event?.kind==='llm.reply'&&Array.isArray(row.event.payload?.reply?.acts)&&!row.event.payload.error,'physical observation missing successful raw reply');
  }
}
export async function runTrials(host,cases,state,{identity=state.identity,directory,persist=async()=>{},limit=Infinity,report=true}={}){
  validateCampaign(state,cases,identity);
  assert.ok(limit===Infinity||Number.isInteger(limit)&&limit>0,'invalid admission limit');
  // Interrupted baseline capture has no trusted comparison. Stop, never invent
  // idle data or silently retry it in the same campaign.
  assert.ok(state.baselines.every(b=>b.status!=='running'),'interrupted idle capture; start a new campaign');
  for(const b of state.baselines){
    if(b.status==='done'){trustedCase(cases.find(c=>c.id===b.caseId),b.observation);continue;}
    b.status='running';await persist(state);
    try{b.observation=await host.run(cases.find(c=>c.id===b.caseId).task,{slot:0,capture:true,audit:true,acts:[]});
      trustedCase(cases.find(c=>c.id===b.caseId),b.observation);
    }catch(error){b.error=String(error.message??error);await persist(state);throw error;}
    b.status='done';await persist(state);
  }
  for(const row of state.trials)if(row.status==='running'){
    row.status='done';row.error='interrupted-admission-no-retry';delete row.observation;
  }
  await persist(state);
  const ports=new Map(TRIAL_PROFILES.map(profile=>[profile,createModelPort({backend:recordedBackend({directory:new URL(`${profile}/`,directory)})})]));
  let admitted=0;
  for(const row of state.trials){
    if(row.status==='done')continue;
    if(admitted>=limit)break;
    admitted++;row.status='running';await persist(state);
    try{row.event=await ports.get(row.profile).dispatch({kind:'llm.complete',correlation_id:row.trialId,payload:row.request});}
    catch(error){row.event={kind:'llm.reply',correlation_id:row.trialId,payload:{error:{code:error.code==='MISSING_RECORDING'?'MISSING_RECORDING':'REPLAY_FAILURE'}}};}
    // Keep the exact request/event durably BEFORE admitting its physical work.
    await persist(state);
    if(row.event.payload.error){row.error=row.event.payload.error.code;}
    else try{row.observation=await host.run(cases.find(c=>c.id===row.caseId).task,{slot:0,capture:true,audit:true,acts:row.event.payload.reply.acts});}
    catch(error){row.error=String(error.message??error);if(error.receipts)row.receipts=error.receipts;if(error.partialObservation)row.partialObservation=error.partialObservation;}
    row.status='done';await persist(state);
  }
  return report?trialReport(cases,state):state;
}
export function trialReport(cases,state){
  const judged=state.trials.map(row=>{
    const c=cases.find(c=>c.id===row.caseId),idle=state.baselines.find(b=>b.caseId===row.caseId);
    const grade=row.status==='done'?judgeWorldDetails(c,idle.observation,row.observation,row.error):{error:null,score:null};
    return {trialId:row.trialId,caseId:c.id,profile:row.profile,variant:row.variant,skill:c.skill,level:c.level,status:row.status,
      ...grade};
  });
  const scored=judged.filter(r=>r.score).map(({trialId,caseId,skill,level,score})=>({trialId,caseId,skill,level,score}));
  const table=TRIAL_PROFILES.flatMap(profile=>VARIANTS.map(variant=>{
    const ids=new Set(judged.filter(r=>r.profile===profile&&r.variant===variant&&r.score).map(r=>r.trialId));
    const rows=scored.filter(r=>ids.has(r.trialId));
    return {profile,variant,planned:cases.length,pending:cases.length-rows.length,...(rows.length?summarize(rows):{total:0})};
  }));
  return {version:1,scope:'Authored recorded programs on disposable Paper; not live-model performance or launch clearance.',
    complete:judged.every(r=>r.status==='done'),planned:judged.length,completed:scored.length,
    errors:judged.filter(r=>r.error).length,judged,table,
    replies:state.trials.map(r=>({trialId:r.trialId,profile:r.profile,variant:r.variant,status:r.status,recordingKey:recordingKey(r.request),request:r.request,event:r.event??null})),
    inputKey:canonicalJSON(state.identity)};
}
