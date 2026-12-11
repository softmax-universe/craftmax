import {policy,median,updateElo} from './judge-policy.mjs';
import {digest} from './scan.mjs';
const contentDigest=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);
const baselineIdentity=(b,cohort)=>b&&typeof b.runId==='string'&&b.runId.trim().length>0
  &&contentDigest(b.runContentDigest)&&b.cohort===cohort&&b.complete===true;
// Every scheduled sample must name the same complete opponent run/content. Image
// identity stays sample-addressed: two cases (or repeats) may use different PNGs.
function commonBaseline(samples,cohort){
  let common=null;
  for(const s of samples){
    const b=s.baselineIdentity;
    if(!baselineIdentity(b,cohort)||b.caseId!==s.caseId||!contentDigest(b.imageDigest)
      ||!Number.isFinite(s.pairwise)||s.pairwise<0||s.pairwise>1)return null;
    const identity={runId:b.runId,runContentDigest:b.runContentDigest,cohort:b.cohort,complete:true};
    if(common&&digest(common)!==digest(identity))return null;
    common=identity;
  }
  return common;
}
// The caller supplies the immutable scheduled inventory, not only successful rows.
export function summarize({runId,cohort,scheduled,results,calibration,stopped=false}) {
  if(typeof runId!=='string'||!runId||typeof cohort!=='string'||!Array.isArray(scheduled)||!scheduled.length)throw new TypeError('invalid run inventory');
  const slots=new Map();
  for(const s of scheduled){if(!s||typeof s.id!=='string'||typeof s.caseId!=='string'||slots.has(s.id))throw new TypeError('duplicate/invalid scheduled sample');slots.set(s.id,s);}
  const rows=new Map();
  for(const r of results){if(!slots.has(r.id)||rows.has(r.id)||r.cohort!==cohort||!['graded','errored','ungraded'].includes(r.status))throw new TypeError('invalid result inventory/cohort');rows.set(r.id,r);}
  const counts={scheduled:slots.size,graded:0,passed:0,failed:0,errored:0,ungraded:0,missing:0};
  for(const id of slots.keys()){
    const r=rows.get(id);if(!r){counts.missing++;continue;}
    counts[r.status]++;
    if(r.status==='graded'){if(typeof r.passed!=='boolean')throw new TypeError('missing pass verdict');counts[r.passed?'passed':'failed']++;}
  }
  const valid=calibration?.valid===true&&calibration.cohort===cohort;
  const complete=!stopped&&counts.graded===counts.scheduled;
  // Retain candidate PNGs and the exact per-sample opponent binding in the
  // content digest; equal scores alone do not identify equal build content.
  const samples=scheduled.map(s=>{const r=rows.get(s.id);return {id:s.id,caseId:s.caseId,
    imageDigest:r?.imageDigest??null,pairwise:r?.pairwise??null,
    baselineIdentity:structuredClone(r?.baselineIdentity??null)};});
  const opponent=valid&&complete?commonBaseline(samples,cohort):null;
  const byCase={};
  if(valid)for(const s of scheduled){(byCase[s.caseId]??=[]).push(rows.get(s.id));}
  const cases=Object.fromEntries(Object.entries(byCase).map(([id,rows])=>[id,{
    passed:rows.every(r=>r?.status==='graded'&&r.passed),
    quality:rows.every(r=>r?.status==='graded'&&Number.isFinite(r.quality))?median(rows.map(r=>r.quality)):null,
    elo:opponent?
      rows.reduce((sum,r)=>sum+updateElo(policy.elo.initial,policy.elo.initial,r.pairwise).candidate,0)/rows.length:null
  }]));
  const quality=valid&&complete&&Object.values(cases).every(c=>c.quality!==null)?
    Object.values(cases).reduce((sum,c)=>sum+c.quality,0)/Object.keys(cases).length:null;
  const aggregateElo=valid&&complete&&Object.values(cases).every(c=>c.elo!==null)?
    Object.values(cases).reduce((sum,c)=>sum+c.elo,0)/Object.keys(cases).length:null;
  const report={runId,cohort,inventoryDigest:digest(scheduled),counts,coverage:counts.graded/counts.scheduled,
    passRate:valid?counts.passed/counts.scheduled:null,complete,valid,baselineEligible:valid&&complete&&quality!==null,
    quality,aggregateElo,cases,samples,baselineIdentity:opponent,diagnostic:!valid||!complete};
  return {...report,contentDigest:digest(report)};
}
function comparisonIdentity(report){
  if(!report?.baselineEligible||report.valid!==true||report.complete!==true||!Number.isFinite(report.aggregateElo)
    ||!report.cases||typeof report.cases!=='object'||!Array.isArray(report.samples)
    ||report.samples.length!==report.counts?.scheduled||!report.samples.length)return null;
  const ids=new Set();
  for(const s of report.samples){
    if(!s||typeof s.id!=='string'||typeof s.caseId!=='string'||ids.has(s.id)||!Object.hasOwn(report.cases,s.caseId))return null;
    ids.add(s.id);
  }
  const common=commonBaseline(report.samples,report.cohort);
  if(!common||digest(common)!==digest(report.baselineIdentity??null))return null;
  return digest({common,images:report.samples.map(s=>({id:s.id,caseId:s.caseId,imageDigest:s.baselineIdentity.imageDigest}))});
}
export function compareRuns(candidate,baseline){
  const candidateIdentity=comparisonIdentity(candidate),baselineIdentity=comparisonIdentity(baseline);
  if(!candidateIdentity||candidateIdentity!==baselineIdentity||candidate.cohort!==baseline.cohort
    ||candidate.inventoryDigest!==baseline.inventoryDigest)return {comparable:false,regression:null};
  const drop=baseline.aggregateElo-candidate.aggregateElo;
  return {comparable:true,regression:drop>policy.regression.aggregateEloDrop,drop};
}
