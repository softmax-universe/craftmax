import test from 'node:test';
import assert from 'node:assert/strict';
import { PROGRAMS, baselineActs, expectedFromIdle, gradeWorld, gradeFairness, validateIdle } from '../counterfactual/fairness.mjs';
import { loadFairCases, runFairness, fairnessSummary } from '../counterfactual/fair-paper.mjs';
import { executeSavedActs } from '../jobs/observed-world.mjs';
import { plot } from '../jobs/plots.mjs';
const cases=await loadFairCases();
// Deliberately synthetic fixtures for grader controls only, never Paper proof.
function idle(task){
  const s={bounds:{min:{x:-24,y:77,z:-24},max:{x:24,y:89,z:24}},blocks:[],source:task.world.source??[],destination:task.world.destination??[],hand:task.world.hand??[],expectedWorld:false,noDrops:true};
  const inside=(p,b)=>['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
  for(let x=-24;x<=24;x++)for(let y=77;y<=89;y++)for(let z=-24;z<=24;z++){
    let block=y===77?'minecraft:stone':'minecraft:air';
    if(task.category==='mine'&&inside({x,y,z},task.world.box))block='minecraft:dirt';
    const b=task.world.blocks?.find(b=>b.x===x&&b.y===y&&b.z===z);if(b)block=b.block;
    if(y===78&&z===0&&(task.category==='mine'?x===-3:task.category==='build'?x===-6:x===-6||x===6))block='minecraft:chest';
    s.blocks.push({x,y,z,block,properties:block==='minecraft:chest'?{facing:'north',type:'single',waterlogged:false}:{}});
  }
  return structuredClone(s);
}
function successful(task,s){return {...expectedFromIdle(task,s),expectedWorld:true};}
const provenance={slot:0,owner:'SyntheticOwner',body:'synthetic-body',origin:{x:96,y:0,z:0},start:{x:96,y:79,z:0},receipts:[]};
function runs(task){const s=idle(task);return PROGRAMS.map(program=>({program,observation:{provenance:structuredClone(provenance),snapshot:program==='solution'?successful(task,s):structuredClone(s)}}));}
test('ten nontrivial saved jobs cover all skills and levels, have bounded baseline programs',()=>{
  assert.equal(cases.length,10);assert.deepEqual([...new Set(cases.map(c=>c.skill))].sort(),['build','haul','mine']);assert.deepEqual([...new Set(cases.map(c=>c.level))].sort(),[1,2,3]);
  for(const {task} of cases){
    assert.equal(baselineActs(task,'solution'),undefined);assert.deepEqual(baselineActs(task,'idle'),[]);
    assert.equal(baselineActs(task,'literal').length,1);assert.ok(baselineActs(task,'naive').length>1);
    assert.throws(()=>baselineActs(task,'random'));
  }
});
test('independent complete world grader accepts all ten synthetic solution controls and rejects idle',()=>{
  for(const {task} of cases){const s=idle(task);validateIdle(task,s);assert.equal(gradeWorld(task,s,successful(task,s)).passed,true);assert.equal(gradeWorld(task,s,s).passed,false);assert.equal(gradeFairness(task,runs(task)).passed,true);}
});
test('a passing baseline cannot be hidden by program status or receipt counts',()=>{
  const task=cases[0].task;
  for(const program of ['idle','naive','literal']){const r=runs(task);r.find(r=>r.program===program).observation.snapshot=successful(task,idle(task));assert.equal(gradeFairness(task,r).passed,false);}
});
test('throws, missing observations, refusals without observation and invalid trial snapshots cannot prove fairness',()=>{
  const task=cases[0].task;
  for(const program of PROGRAMS){
    for(const change of [r=>{r.error='transport failed';},r=>{delete r.observation;},r=>{r.observation.snapshot.blocks.pop();}]){
      const rows=runs(task);change(rows.find(r=>r.program===program));assert.equal(gradeFairness(task,rows).passed,false);
    }
  }
});
test('complete domain plus every inventory, world state, tile comparison and drops gate matter',()=>{
  const task=cases[0].task,s=idle(task),good=successful(task,s);
  for(const mutate of [x=>{x.blocks.pop();},x=>{x.blocks[0]=x.blocks[1];},x=>{x.blocks[0].properties={waterlogged:true};},x=>{x.source=[{slot:0,item:'minecraft:stone',count:1}];},x=>{x.destination[0].count--;},x=>{x.hand=[{item:'minecraft:stone',count:1}];},x=>{x.expectedWorld=false;},x=>{x.noDrops=false;}]){
    const bad=structuredClone(good);mutate(bad);assert.equal(gradeWorld(task,s,bad).passed,false);
  }
});
test('idle is pinned to the independently saved world, not merely a trusted-looking trial',()=>{
  const task=cases[0].task;
  for(const mutate of [s=>{s.source[0].count--;},s=>{s.blocks[0].block='minecraft:dirt';},s=>{s.blocks[0].properties={axis:'x'};},s=>{s.noDrops=false;}]){
    const r=runs(task);mutate(r[0].observation.snapshot);assert.equal(gradeFairness(task,r).passed,false);
  }
});
test('rows must contain all four distinct planned programs',()=>{
  const task=cases[0].task;assert.throws(()=>gradeFairness(task,runs(task).slice(1)));
  const r=runs(task);r[1].program='idle';assert.throws(()=>gradeFairness(task,r));
  for(const field of ['slot','owner','origin','start']){
    const rows=runs(task);rows[1].observation.provenance[field]=null;
    assert.equal(gradeFairness(task,rows).passed,false);
  }
});
test('baseline act executor retains real refusal results, binds body and relocates once',async()=>{
  const sent=[],f={p:plot(0),body:'bound-body',c:{act:async(kind,body,payload)=>{sent.push({kind,body,payload});return {result:{status:'rejected',code:'out_of_reach'}};}}};
  const acts=baselineActs(cases[0].task,'literal'),before=structuredClone(acts);
  const rows=await executeSavedActs(f,acts,{actions:1,wallMs:1000});
  assert.equal(sent.length,1);assert.equal(sent[0].body,f.body);assert.equal(sent[0].payload.x,90);assert.deepEqual(acts,before);assert.equal(rows[0].result.code,'out_of_reach');
  await assert.rejects(()=>executeSavedActs(f,[...acts,...acts],{actions:1,wallMs:1000}));
  await assert.rejects(()=>executeSavedActs(f,[{kind:'llm.complete',payload:{}}],{actions:1,wallMs:1000}));
  const n=sent.length;
  await assert.rejects(()=>executeSavedActs(f,[...acts,{kind:'mc.dig',payload:{x:0,y:150,z:0,expectedBlock:'minecraft:dirt'}}],{actions:2,wallMs:1000}),/escapes observed plot/);
  assert.equal(sent.length,n,'validate the whole program before any prefix executes');
});
test('timed out/cancelled/failed baseline receipts invalidate fairness and are retained end to end',async()=>{
  const task=cases[0].task;
  for(const status of ['timed_out','cancelled','failed']){
    const f={p:plot(0),body:'bound-body',c:{act:async()=>({id:'actual-id',result:{status,code:'deadline',note:'',evidence:{}}})}};
    let failure;
    try{await executeSavedActs(f,baselineActs(task,'literal'),task.budget);}catch(error){failure=error;}
    assert.ok(failure);assert.equal(failure.receipts[0].id,'actual-id');assert.equal(failure.receipts[0].result.status,status);
    const forged=runs(task);forged[3].observation.provenance.receipts=failure.receipts;
    assert.equal(gradeFairness(task,forged).passed,false,'valid-looking snapshots cannot hide unsettled receipts');
    let count=0;
    const report=await runFairness({run:async(t,options)=>{
      if(++count===4)throw failure;
      const s=idle(t);return {provenance:structuredClone(provenance),snapshot:options.acts===undefined?successful(t,s):s};
    }},[cases[0]]);
    assert.equal(report.cases[0].fairness.passed,false);assert.equal(report.cases[0].runs[3].receipts[0].result.status,status);
  }
});
test('campaign keeps all forty planned rows, serial persistence and errors',async()=>{
  const seen=[],saved=[];
  const host={run:async(task,options)=>{seen.push([task.id,options]);if(seen.length===2)throw Error('actual failure');const s=idle(task);return {provenance:structuredClone(provenance),snapshot:options.acts===undefined?successful(task,s):s};}};
  const result=await runFairness(host,cases,{persist:async r=>saved.push({firstRuns:r.cases[0].runs.length,complete:r.complete})}),summary=fairnessSummary(result);
  assert.equal(summary.runs,40);assert.equal(summary.errors,1);assert.equal(summary.fair,9);assert.equal(result.passed,false);assert.equal(saved[0].firstRuns,1);assert.equal(saved.at(-1).complete,true);
  assert.equal(seen.every(([,o])=>o.slot===0&&o.capture===true),true);
});
test('persist failure stops admission, never manufactures completed runs',async()=>{
  let n=0;await assert.rejects(()=>runFairness({run:async()=>{n++;return {}; }},cases,{persist:async()=>{throw Error('disk failure');}}),/disk failure/);assert.equal(n,1);
});
