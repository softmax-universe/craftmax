import test from 'node:test';
import assert from 'node:assert/strict';
import { blockDiff, measure, runScenarios, until } from '../pip-e2e/evidence.mjs';
import { run, loadSuite, SCENARIO_IDS } from '../pip-e2e/run.mjs';
import { validateEvidence } from '../pip-e2e/judge.mjs';

test('all six scenarios execute the explicit fixture capture path, preserving provenance and ground damage',async()=>{
  const evidence=await run({fixture:true});
  validateEvidence(evidence);
  assert.equal(evidence.mode,'fixture');
  assert.deepEqual(evidence.scenarios.map(s=>s.id),SCENARIO_IDS);
  for(const s of evidence.scenarios){assert.equal(s.status,'completed');assert.equal(s.before.capturedCells,s.after.capturedCells);assert.equal(s.after.encoding,'sparse-air');assert.ok(s.trace.some(e=>e.type==='fixture_only'));}
  assert.ok(evidence.scenarios.at(-1).diff.some(d=>d.y===77&&d.after==='minecraft:air'));
  assert.equal(evidence.scenarios.at(-1).trace.filter(e=>e.type==='prompt_sent').length,2);
});
test('missing spend and HUD remain unknown, disconnects count, latency covers all prompts',()=>{
  assert.deepEqual(measure([],null),{disconnects:0,hudLatencyMs:null,tokens:null,usd:null});
  const trace=[{type:'prompt_sent',at:1},{type:'hud',at:10,busy:true},{type:'disconnect',at:11},{type:'hud',at:11.5,busy:false},{type:'prompt_sent',at:12}];
  assert.equal(measure(trace,{tokens:0,usd:0}).hudLatencyMs,null);
  trace.push({type:'hud',at:15,busy:true});
  assert.deepEqual(measure(trace,{tokens:0,usd:0}),{disconnects:1,hudLatencyMs:9,tokens:0,usd:0});
});
test('voxel diff refuses incomplete or duplicate layouts and retains door property changes',()=>{
  const bounds={min:{x:0,y:0,z:0},max:{x:0,y:0,z:0}};
  const before={bounds,blocks:[{x:0,y:0,z:0,block:'minecraft:oak_door',properties:{open:false}}]};
  const after=structuredClone(before);after.blocks[0].properties.open=true;
  assert.equal(blockDiff(before,after).length,1);
  assert.throws(()=>blockDiff(before,{bounds,blocks:[]}));
  assert.throws(()=>blockDiff(before,{bounds,blocks:[...before.blocks,...before.blocks]}));
});
test('timeout preserves trace and final layout, closes owned session once',async()=>{
  const suite=loadSuite();suite.scenarios=suite.scenarios.slice(0,1);let closed=0;
  const blocks=[];const snapshot={bounds:suite.arena,blocks};
  const trace=[];
  const evidence=await runScenarios(suite,{mode:'fixture',commit:'a'.repeat(40),openSession:async()=>({
    trace,reset:async()=>{},snapshot:async()=>snapshot,send:async()=>trace.push({type:'prompt_sent',at:1}),moveOwner:async()=>{},
    wait:async()=>{throw Object.assign(Error('secret error must not leak'),{code:'TIMEOUT'});},quiesce:async()=>{},usage:async()=>null,close:async()=>closed++,
  })});
  assert.equal(closed,1);assert.ok(evidence.scenarios[0].trace.length);
  assert.ok(!JSON.stringify(evidence).includes('secret error'));
  // Incomplete voxel capture overrides timeout with a capture error, never a pass.
  assert.equal(evidence.scenarios[0].status,'error');
});
