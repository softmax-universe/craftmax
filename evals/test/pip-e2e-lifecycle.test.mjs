import test from 'node:test';
import assert from 'node:assert/strict';
import { hudCompleted, hudLatency, movedCloser, measure, until } from '../pip-e2e/evidence.mjs';
test('continuous busy across pivot has observed zero latency and waits for later idle',()=>{
 const trace=[{type:'prompt_sent',at:1},{type:'hud',at:2,busy:true},{type:'prompt_sent',at:3}];
 assert.equal(hudLatency(trace,3),0);assert.equal(hudCompleted(trace,3),false);
 trace.push({type:'hud',at:4,busy:false});assert.equal(hudCompleted(trace,3),true);
 assert.equal(measure(trace,null).hudLatencyMs,1);
 trace.push({type:'hud',at:5,busy:true});assert.equal(hudCompleted(trace,3),false);
 assert.equal(hudCompleted([],3),false);
});
test('follow start/HUD idle before owner movement cannot satisfy later physical motion barrier',async()=>{
 const target={x:6,y:78,z:6};const trace=[{type:'hud',at:1,busy:true},{type:'hud',at:2,busy:false},
  {type:'body_state',at:2.5,params:{body:'pip',data:{pos:target}}}];
 assert.equal(hudCompleted(trace,0),true);
 assert.ok(!movedCloser(trace,'pip',target,8,3));
 trace.push({type:'body_state',at:4,params:{body:'foreign',data:{pos:target}}});
 assert.ok(!movedCloser(trace,'pip',target,8,3));
 let observed=false;
 const waiting=until(()=>movedCloser(trace,'pip',target,8,3),1000).then(()=>{observed=true;});
 await new Promise(resolve=>setTimeout(resolve,35));assert.equal(observed,false);
 trace.push({type:'body_state',at:5,params:{body:'pip',data:{pos:{x:3,y:78,z:3}}}});
 await waiting;assert.equal(observed,true);
});
