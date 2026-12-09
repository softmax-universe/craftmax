import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSnapshot, validateLayout } from '../pip-e2e/layout.mjs';
import { clearInFlight, runScenarios } from '../pip-e2e/evidence.mjs';
import { bindEvidence, compareScorecards, SCORE_KEYS } from '../pip-e2e/loop.mjs';
import { SCENARIO_IDS } from '../pip-e2e/suite.mjs';
const bounds={min:{x:0,y:0,z:0},max:{x:1,y:0,z:0}};
const sparse={bounds,encoding:'sparse-air',capturedCells:2,defaultBlock:'minecraft:air',blocks:[]};
test('capture admission rejects holes, false sparse counts, foreign cells and false diffs',()=>{
  assert.equal(decodeSnapshot(sparse).blocks.length,2);
  assert.throws(()=>decodeSnapshot({bounds,blocks:[]}));
  assert.throws(()=>decodeSnapshot({...sparse,capturedCells:1}));
  assert.throws(()=>decodeSnapshot({...sparse,blocks:[{x:9,y:0,z:0,block:'stone'}]}));
  assert.throws(()=>validateLayout({before:sparse,after:sparse,diff:[{x:0,y:0,z:0,before:'air',after:'stone'}]}));
  validateLayout({before:sparse,after:sparse,diff:[]});
});
test('clear pivot requires this body, matching active task, and no terminal receipt',()=>{
  const action={type:'action_request',id:'task-a',method:'mc.dig',params:{body:'pip'}};
  assert.equal(clearInFlight([action],{task:'task-a'},'pip'),action);
  assert.equal(clearInFlight([action],{task:'task-b'},'pip'),null);
  assert.equal(clearInFlight([action],{task:'task-a'},'foreign'),null);
  assert.equal(clearInFlight([action,{type:'action_receipt',id:'task-a'}],{task:'task-a'},'pip'),null);
});
test('abort preserves finished evidence and explicitly marks all unstarted scenarios',async()=>{
  const controller=new AbortController();let opens=0,closes=0;
  const definition={id:'a',prompts:[{text:'do work'}],rubric:{},timeoutMs:100};
  const suite={arena:bounds,scenarios:[definition,{...definition,id:'b'}]};
  const trace=[];
  const snapshot={bounds,blocks:[{x:0,y:0,z:0,block:'minecraft:air'},{x:1,y:0,z:0,block:'minecraft:air'}]};
  const result=await runScenarios(suite,{mode:'fixture',commit:'a'.repeat(40),signal:controller.signal,openSession:async()=>{
    opens++;return {trace,reset:async()=>{},snapshot:async()=>snapshot,send:async()=>trace.push({type:'prompt_sent',at:1}),
      wait:async()=>controller.abort(),quiesce:async()=>{},usage:async()=>null,close:async()=>closes++};
  }});
  assert.equal(result.interrupted,true);assert.equal(result.scenarios.length,2);assert.equal(opens,1);assert.equal(closes,1);
  assert.ok(result.scenarios[0].trace.length);assert.equal(result.scenarios[1].errors[0].code,'cancelled_before_start');
});
test('evidence fingerprint tracks observations, ignores paraphrases and clock-only changes',()=>{
  const raw=()=>({version:1,mode:'live',commit:'a'.repeat(40),judge:{provider:'test',model:'test'},passed:false,
    scenarios:SCENARIO_IDS.map(id=>({id,passed:false,scores:Object.fromEntries(SCORE_KEYS.map(k=>[k,2])),failures:[{class:'spatial_planning',reason:'missing roof',evidence:['/scenarios/0/after']}]}))});
  const evidence={scenarios:[{after:{blocks:['air'],at:1}}]};
  const before=bindEvidence(raw(),evidence);
  const same=raw();same.scenarios[0].failures[0].reason='roof absent';
  assert.equal(compareScorecards(bindEvidence(same,{scenarios:[{after:{blocks:['air'],at:99}}]}),before)[0].newEvidence,false);
  assert.equal(compareScorecards(bindEvidence(raw(),{scenarios:[{after:{blocks:['stone'],at:1}}]}),before)[0].newEvidence,true);
  assert.throws(()=>bindEvidence(raw(),{}),/Dangling/);
});
