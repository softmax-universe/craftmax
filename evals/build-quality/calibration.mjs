import {readFileSync} from 'node:fs';
import {digest} from './scan.mjs';
import {promptSet,hardPolicy} from './prompts.mjs';
import {captureScan} from './capture.mjs';
import {checkCapture} from './checks.mjs';
import {defaultPanel,cohort,policy,rubric,dimensions,recognitionMatch,calibrationCorpus} from './judge-policy.mjs';
import {judgeCase} from './judge.mjs';
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
export const calibrationManifest=freeze(JSON.parse(readFileSync(new URL('./calibration/judge-manifest.json',import.meta.url))));
export async function calibrate({port,panel=defaultPanel,helperModelIds,criticModelIds,timeoutMs}) {
  // Pin the whole calibration cohort before any provider callback can mutate
  // caller-owned identities or the exported manifest.
  ({panel,helperModelIds,criticModelIds}=structuredClone({panel,helperModelIds,criticModelIds}));
  const manifest=structuredClone(calibrationManifest),results=[],cohortId=cohort(panel);
  if(manifest.version!==calibrationCorpus.version||manifest.corpusDigest!==digest(calibrationCorpus))throw new Error('calibration corpus drift');
  if(manifest.promptSetDigest!==digest(promptSet)||manifest.hardPolicyDigest!==digest(hardPolicy)
    ||manifest.policyDigest!==digest(policy)||manifest.rubricDigest!==digest(rubric))throw new Error('calibration policy drift');
  // Expected outcomes are frozen, but model IDs may be changed for a new
  // cohort. A recorded port then fails closed unless it has those exact replies.
  const captures=new Map();
  for(const e of manifest.entries){
    const f=JSON.parse(readFileSync(new URL(`./calibration/${e.file}`,import.meta.url)));
    if(digest(f)!==e.fixtureDigest)throw new Error('calibration fixture drift');
    const capture=captureScan(f.after,f.region);
    if(capture.imageDigest!==e.imageDigest)throw new Error('calibration render drift');
    captures.set(e.id,{f,capture});
  }
  let judgeDrift=false,hardDrift=false,ungraded=false;
  for(const e of manifest.entries){
    const {f,capture}=captures.get(e.id),c=promptSet.cases.find(c=>c.id===e.caseId),hard=checkCapture(f,c);
    const hardOK=digest(hard.checks)===digest(e.hardChecks);
    const baseline=e.baselineId?captures.get(e.baselineId).capture:null;
    const result=await judgeCase({caseSpec:c,hard,capture,baseline,panel,helperModelIds,criticModelIds,port,timeoutMs,
      baselineIdentity:baseline?{runId:`calibration-${manifest.version}`,runContentDigest:digest(manifest),caseId:c.id,cohort:cohort(panel),imageDigest:baseline.imageDigest,complete:true}:null});
    const graded=result.status==='graded';
    const recognitionOK=graded&&(e.recognition===null||result.judges.every(j=>recognitionMatch(j.recognition.guesses,c)===e.recognition));
    // The frozen expectation is the overall visual verdict, not a demand
    // that a negative control score poorly in every independent dimension.
    const visualOK=graded&&(dimensions.every(d=>result.medians[d]>=policy.rubric.cutoffs[d])===e.rubricPass);
    const pairwiseOK=graded&&(e.pairwise===null||result.judges.every(j=>j.pairwise.every(p=>
      (p.winner==='tie'?.5:p.winner===['A','B'][p.candidateIndex]?1:0)===e.pairwise)));
    hardDrift ||= !hardOK;ungraded ||= !graded;
    judgeDrift ||= graded&&(!recognitionOK||!visualOK||!pairwiseOK);
    results.push({id:e.id,hardOK,recognitionOK,visualOK,pairwiseOK,result});
  }
  ungraded ||= results.some(r=>r.result.cohort!==cohortId);
  return {valid:!judgeDrift&&!hardDrift&&!ungraded,judgeDrift,hardDrift,ungraded,results,
    manifestDigest:digest(manifest),cohort:cohortId,mode:port.mode??'external'};
}
// Calibration failure never reaches candidate calls, including a live custom port.
export async function judgeRun({samples,port,...config}){
  // Keep the same private configuration and scheduled samples for the entire
  // run, not merely within each individual judgeCase call.
  ({samples,config}=structuredClone({samples,config}));
  config.port=port;
  const calibration=await calibrate(config);
  if(!calibration.valid)return {status:'invalid',quality:null,calibration,scheduled:samples.length,results:[]};
  const results=[];
  for(const sample of samples)results.push(await judgeCase({...sample,...config}));
  return {status:'graded',calibration,scheduled:samples.length,results};
}
