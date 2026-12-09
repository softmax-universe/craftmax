import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../pip-e2e/run.mjs';
import { judgeRun } from '../pip-e2e/judge.mjs';
import { bindEvidence, compareScorecards, validateScorecard, reconcileFeedback, SCORE_KEYS } from '../pip-e2e/loop.mjs';
import { stopLiveWriter } from '../pip-e2e/live.mjs';
import { SCENARIO_IDS } from '../pip-e2e/suite.mjs';
for(const code of ['REFUSED','TIMEOUT'])test(`failed cancel ${code} still fences writer before final observation`,async()=>{
 const order=[];
 await assert.rejects(stopLiveWriter({cancel:async()=>{order.push('cancel');throw Object.assign(Error(code),{code});},
  stop:()=>order.push('stop'),settle:async()=>order.push('settled')}),e=>e.code===code);
 order.push('snapshot');assert.deepEqual(order,['cancel','stop','settled','snapshot']);
});
const card=()=>({version:1,mode:'live',commit:'a'.repeat(40),judge:{provider:'test',model:'test'},passed:false,
 scenarios:SCENARIO_IDS.map(id=>({id,passed:false,scores:Object.fromEntries(SCORE_KEYS.map(k=>[k,2])),failures:[{class:'spatial_planning',reason:'refused',evidence:['/scenarios/0/trace']}]}))});
test('judge and loop reject missing, foreign and duplicate fixed-suite IDs before effects',async()=>{
 const original=await run({fixture:true});
 for(const mutate of [s=>s.splice(1),s=>{s[0].id='foreign';},s=>{s[1].id=s[0].id;}]){
  const input=structuredClone(original);mutate(input.scenarios);let called=false;
  await assert.rejects(judgeRun(input,{invoke:async()=>{called=true;}}),/six required/);
  assert.equal(called,false);
  const scorecard=card();mutate(scorecard.scenarios);
  assert.throws(()=>validateScorecard(scorecard),/six required|duplicate/);
  await assert.rejects(reconcileFeedback(scorecard,null,{issueApi:{list:()=>{throw Error('effect');}}}),/six required|duplicate/);
 }
});
test('run-local renaming does not create feedback; causal mismatch and real result changes do',async()=>{
 const evidence=(suffix,mismatch=false,code='not_in_claim')=>({scenarios:[{trace:[
  {type:'body_identity',body:'body-'+suffix,owner:'player-'+suffix},
  {type:'action_request',id:'request-'+suffix,params:{body:'body-'+suffix,args:{player:'player-'+suffix}}},
  {type:'body_state',params:{body:'body-'+suffix,data:{task:'request-'+suffix,owner:{player:'player-'+suffix}}}},
  {type:'action_receipt',id:(mismatch?'foreign-':'request-')+suffix,result:{code}}
 ]}]});
 const prior=bindEvidence(card(),evidence('A'));
 const same=bindEvidence(card(),evidence('B'));
 assert.ok(compareScorecards(same,prior).every(c=>!c.newEvidence&&!c.regression));
 const wrongPlayer=evidence('B');wrongPlayer.scenarios[0].trace[1].params.args.player='foreign-player';
 assert.ok(compareScorecards(bindEvidence(card(),wrongPlayer),prior).every(c=>c.newEvidence));
 const cited=card();cited.scenarios.forEach(s=>s.failures[0].evidence=['/scenarios/0/trace/2']);
 const old=bindEvidence(structuredClone(cited),evidence('A'));
 const shifted=evidence('B');shifted.scenarios[0].trace.unshift({type:'unrelated',text:'observer note'});
 cited.scenarios.forEach(s=>s.failures[0].evidence=['/scenarios/0/trace/3']);
 assert.ok(compareScorecards(bindEvidence(cited,shifted),old).every(c=>!c.newEvidence));
 assert.ok(compareScorecards(bindEvidence(card(),evidence('C',true)),prior).every(c=>c.newEvidence));
 assert.ok(compareScorecards(bindEvidence(card(),evidence('D',false,'stuck')),prior).every(c=>c.newEvidence));
 const issues=[];let comments=0;
 const api={list:async()=>structuredClone(issues),get:async n=>structuredClone(issues[n-1]),
  create:async x=>{const issue={...x,number:issues.length+1,state:'open',comments:[]};issues.push(issue);return structuredClone(issue);},
  comment:async()=>{comments++;},reopen:async()=>{throw Error('must not reopen');}};
 await reconcileFeedback(prior,null,{issueApi:api});
 issues.forEach(i=>i.state='closed');
 const result=await reconcileFeedback(same,prior,{issueApi:api});
 assert.ok(result.every(r=>r.action==='unchanged'));assert.equal(comments,0);assert.equal(issues.length,6);
});
