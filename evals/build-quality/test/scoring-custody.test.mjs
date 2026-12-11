import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '../scan.mjs';
import {policy} from '../judge-policy.mjs';
import {summarize,compareRuns} from '../scoring.mjs';
const cohort='same-frozen-cohort';
const scheduled=[{id:'cow-0',caseId:'cow'},{id:'tree-0',caseId:'tree'},{id:'tree-1',caseId:'tree'}];
const opponent={runId:'fixed-opponent',runContentDigest:digest('opponent-content'),cohort,complete:true};
const rows=()=>scheduled.map(s=>({id:s.id,cohort,status:'graded',passed:true,quality:s.caseId==='cow'?5:3,
  imageDigest:digest(`candidate-${s.id}`),pairwise:1,
  baselineIdentity:{...opponent,caseId:s.caseId,imageDigest:digest(`opponent-${s.id}`)}}));
const report=(patch={})=>summarize({runId:'run',cohort,scheduled,results:rows(),calibration:{valid:true,cohort},...patch});
const incomparable=(a,b)=>assert.deepEqual(compareRuns(a,b),{comparable:false,regression:null});

test('common run/content identity and per-sample PNG bindings survive summary and JSON round-trip',()=>{
  const input=rows(),r=report({results:input});
  assert.deepEqual(r.baselineIdentity,opponent);
  assert.deepEqual(r.samples.map(s=>s.baselineIdentity),input.map(s=>s.baselineIdentity));
  assert.equal(r.quality,4);assert.equal(r.aggregateElo,1016);assert.equal(r.baselineEligible,true);
  assert.deepEqual(compareRuns(JSON.parse(JSON.stringify(r)),report({runId:'second-run'})),{comparable:true,regression:false,drop:0});
  input[0].baselineIdentity.imageDigest=digest('mutated');
  assert.notEqual(r.samples[0].baselineIdentity.imageDigest,input[0].baselineIdentity.imageDigest);
});

test('quality-only initial baseline remains eligible, but cannot manufacture Elo/regression',()=>{
  const input=rows().map(({baselineIdentity,pairwise,...r})=>r),initial=report({results:input});
  assert.equal(initial.baselineEligible,true);assert.equal(initial.quality,4);
  assert.equal(initial.aggregateElo,null);assert.equal(initial.baselineIdentity,null);
  assert.ok(Object.values(initial.cases).every(c=>c.elo===null));
  incomparable(initial,report());incomparable(report(),initial);
  // An old/pre-custody report with an initialized or hand-supplied Elo is no comparison.
  incomparable({...initial,aggregateElo:1000},report());
});

for(const [name,patch] of [
  ['missing identity',null],['missing content digest',{runContentDigest:undefined}],
  ['empty content digest',{runContentDigest:''}],['malformed content digest',{runContentDigest:'sha256:bad'}],
  ['missing run ID',{runId:undefined}],['blank run ID',{runId:' '}],
  ['different cohort',{cohort:'other'}],['incomplete opponent',{complete:false}],
  ['wrong case',{caseId:'tree'}],['missing image digest',{imageDigest:undefined}],
  ['malformed image digest',{imageDigest:'wrong'}],
  ['different opponent run',{runId:'other-run'}],['different opponent content',{runContentDigest:digest('other')}]
])test(`one sample with ${name} suppresses all pairwise Elo, not quality`,()=>{
  const input=rows();input[0].baselineIdentity=patch===null?null:{...input[0].baselineIdentity,...patch};
  const r=report({results:input});
  assert.equal(r.quality,4);assert.equal(r.baselineEligible,true);assert.equal(r.aggregateElo,null);
  assert.equal(r.baselineIdentity,null);assert.ok(Object.values(r.cases).every(c=>c.elo===null));
  incomparable(r,report());incomparable({...r,aggregateElo:1000},report());
});

for(const pairwise of [null,undefined,NaN,Infinity,-.01,1.01,'1'])test(`invalid pairwise score ${String(pairwise)} cannot supply Elo`,()=>{
  const input=rows();input[0].pairwise=pairwise;
  const r=report({results:input});assert.equal(r.aggregateElo,null);incomparable(r,report());
});

test('equal numeric Elo against different complete opponents is not comparable',()=>{
  const base=report();
  for(const patch of [{runId:'different-run'},{runContentDigest:digest('different-content')}]){
    const input=rows().map(r=>({...r,baselineIdentity:{...r.baselineIdentity,...patch}}));
    const other=report({results:input});assert.equal(other.aggregateElo,base.aggregateElo);
    incomparable(other,base);
  }
});

test('same opponent run/content does not excuse cross-case or repeat-sample image substitution',()=>{
  const base=report();
  for(const [a,b] of [[0,1],[1,2]]){
    const input=rows();
    [input[a].baselineIdentity.imageDigest,input[b].baselineIdentity.imageDigest]=
      [input[b].baselineIdentity.imageDigest,input[a].baselineIdentity.imageDigest];
    const other=report({results:input});assert.equal(other.aggregateElo,base.aggregateElo);
    incomparable(other,base);
  }
});

test('content digest binds scanned candidate PNG and exact opponent identity, not just score',()=>{
  const base=report();
  for(const field of ['candidate-image','opponent-image','opponent-content']){
    const input=rows();
    if(field==='candidate-image')input[0].imageDigest=digest('other');
    if(field==='opponent-image')input[0].baselineIdentity.imageDigest=digest('other');
    if(field==='opponent-content')for(const r of input)r.baselineIdentity.runContentDigest=digest('other');
    const changed=report({results:input});assert.equal(changed.quality,base.quality);
    assert.notEqual(changed.contentDigest,base.contentDigest);
  }
});

test('equal-case/equal-within-case weighting and strict >30 threshold remain frozen',()=>{
  const input=rows();input[0].pairwise=0;
  const weighted=report({results:input});assert.equal(weighted.aggregateElo,1000);
  const base=report(),loss=report({results:rows().map(r=>({...r,pairwise:0}))});
  assert.equal(policy.regression.aggregateEloDrop,30);
  assert.deepEqual(compareRuns(loss,base),{comparable:true,regression:true,drop:32});
  assert.deepEqual(compareRuns({...loss,aggregateElo:986},base),{comparable:true,regression:false,drop:30});
  assert.equal(compareRuns({...loss,aggregateElo:985.99},base).regression,true);
});

test('complete/cohort/inventory and finite scores still fence comparisons',()=>{
  const base=report();
  for(const patch of [{stopped:true},{calibration:{valid:false,cohort}},
    {results:rows().slice(1)},{cohort:'other',results:rows().map(r=>({...r,cohort:'other'})),calibration:{valid:true,cohort:'other'}}]){
    const r=report(patch);assert.equal(r.aggregateElo,null);incomparable(r,base);
  }
  for(const patch of [{aggregateElo:null},{aggregateElo:NaN},{aggregateElo:Infinity},{inventoryDigest:digest('other')},
    {samples:undefined},{baselineIdentity:null},{complete:false},{valid:false}])incomparable({...base,...patch},base);
  const samples=structuredClone(base.samples);samples[1].id=samples[0].id;
  incomparable({...base,samples},base);
});
