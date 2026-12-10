import {policy,median,updateElo} from './judge-policy.mjs';
import {digest} from './scan.mjs';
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
  const byCase={};
  if(valid)for(const s of scheduled){(byCase[s.caseId]??=[]).push(rows.get(s.id));}
  const cases=Object.fromEntries(Object.entries(byCase).map(([id,rows])=>[id,{
    passed:rows.every(r=>r?.status==='graded'&&r.passed),
    quality:rows.every(r=>r?.status==='graded'&&Number.isFinite(r.quality))?median(rows.map(r=>r.quality)):null,
    elo:rows.every(r=>r?.status==='graded'&&Number.isFinite(r.pairwise))?
      rows.reduce((sum,r)=>sum+updateElo(policy.elo.initial,policy.elo.initial,r.pairwise).candidate,0)/rows.length:null
  }]));
  const quality=valid&&complete&&Object.values(cases).every(c=>c.quality!==null)?
    Object.values(cases).reduce((sum,c)=>sum+c.quality,0)/Object.keys(cases).length:null;
  const aggregateElo=valid&&complete&&Object.values(cases).every(c=>c.elo!==null)?
    Object.values(cases).reduce((sum,c)=>sum+c.elo,0)/Object.keys(cases).length:null;
  const report={runId,cohort,inventoryDigest:digest(scheduled),counts,coverage:counts.graded/counts.scheduled,
    passRate:valid?counts.passed/counts.scheduled:null,complete,valid,baselineEligible:valid&&complete&&quality!==null,
    quality,aggregateElo,cases,diagnostic:!valid||!complete};
  return {...report,contentDigest:digest(report)};
}
export function compareRuns(candidate,baseline){
  if(!candidate.baselineEligible||!baseline.baselineEligible||candidate.cohort!==baseline.cohort
    ||candidate.inventoryDigest!==baseline.inventoryDigest||candidate.aggregateElo===null||baseline.aggregateElo===null)return {comparable:false,regression:null};
  const drop=baseline.aggregateElo-candidate.aggregateElo;
  return {comparable:true,regression:drop>policy.regression.aggregateEloDrop,drop};
}
