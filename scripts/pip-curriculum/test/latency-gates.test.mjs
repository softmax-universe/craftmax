import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateEpisode, liveGates, querySpin, zombieGoals, normalizeActions, DEFAULT_BUDGET } from '../scorecard.mjs';
const latency = {submit_to_first_reply_ms:8000,submit_to_first_action_ms:20000};
const op = (id, name='mc.query', extra={}) => ({id, body:'pip',op:name,phase:'dispatch-attempt',args:{what:'blocks'},...extra});
test('latency gates accept equality and zero, reject missing, invalid and over-budget measurements',()=>{
 assert.equal(liveGates({latency}).passed,true);
 assert.equal(liveGates({latency:{submit_to_first_reply_ms:0,submit_to_first_action_ms:0}}).passed,true);
 for(const v of [null,undefined,NaN,-1,8001]) assert.equal(liveGates({latency:{...latency,submit_to_first_reply_ms:v}}).passed,false);
 assert.equal(liveGates({latency:{...latency,submit_to_first_action_ms:20001}}).passed,false);
 assert.throws(()=>liveGates({latency,budget:{maxRedundantQuerySpin:NaN}}),/Invalid/);
});
test('query spin counts adjacent identical requests only and gates longest redundant run',()=>{
 const rows=[op('1'),op('2'),op('3'),op('4')];
 assert.deepEqual(querySpin(rows),{redundant:3,longestRun:3});
 assert.equal(liveGates({latency,actions:rows}).passed,false);
 assert.equal(liveGates({latency,actions:rows.slice(0,3)}).passed,true);
 assert.equal(querySpin([op('1'),op('2','mc.place'),op('3')]).redundant,0);
 assert.equal(querySpin([op('1'),op('2','mc.query',{args:{what:'inventory'}})]).redundant,0);
 assert.equal(querySpin([op('1'),op('2','mc.query',{body:'dot'})]).redundant,0);
});
test('cancelled goals cannot dispatch again, mirrored terminal receipts are not resurrection',()=>{
 const cancel={...op('a','mc.follow'),phase:'result',status:'cancelled'};
 assert.equal(zombieGoals([cancel,{...cancel}]).length,0);
 assert.equal(zombieGoals([cancel,op('a','mc.follow')]).length,1);
 assert.equal(liveGates({latency,actions:[cancel,op('a','mc.follow')]}).passed,false);
 assert.equal(zombieGoals([op('b','mc.place'),op('f','mc.follow')],{forbidFollowAfterBuild:true}).length,1);
 assert.equal(zombieGoals([op('b','mc.place'),op('f','mc.follow',{body:'dot'})],{forbidFollowAfterBuild:true}).length,0);
});
test('scorecard gates slow later turns, spin, and zombie resurrections with mirrored event normalization',async()=>{
 const episode=JSON.parse(await readFile(new URL('fixtures/passing.json',import.meta.url)));
 episode.events.push({type:'turn.latency',data:{id:'slow',submit_to_first_reply_ms:8001,submit_to_first_action_ms:20001}});
 let card=evaluateEpisode(episode);
 assert.equal(card.defects.filter(d=>d.code==='latency-budget').length,2);
 assert.equal(card.efficiency.submit_to_first_reply_ms,8001);
 episode.events.push(...[1,2,3,4].map(i=>({id:'spin-test-'+i,type:'trace.action',data:op('spin-test-'+i)})));
 const cancel={...op('old','mc.follow'),phase:'result',status:'cancelled'};
 episode.events.push({id:'cancel',type:'trace.action',data:cancel},{id:'mirror',type:'action.result',data:{...cancel,receipt:{source:'adapter',result:{status:'cancelled'}}}},{id:'zombie',type:'trace.action',data:op('old','mc.follow')});
 card=evaluateEpisode(episode);
 assert.ok(card.defects.some(d=>d.code==='mc-query-spin'));
 assert.equal(card.efficiency.zombieGoalResurrections,1);
 assert.equal(normalizeActions(episode.events).filter(d=>d.id==='old').length,2);
 episode.events.splice(episode.events.length-3,0,{id:'initial-old-dispatch',type:'trace.action',data:op('old','mc.follow')});
 assert.equal(evaluateEpisode(episode).efficiency.zombieGoalResurrections,1);
});
test('a fast turn cannot conceal missing latency on another submitted turn',async()=>{
 const e=JSON.parse(await readFile(new URL('fixtures/passing.json',import.meta.url)));
 e.latencyBudget=DEFAULT_BUDGET;
 e.events.push({type:'turn.latency',data:{id:'fast',submit_to_first_reply_ms:100,submit_to_first_action_ms:200}},
  {type:'turn.latency',data:{id:'missing',submit_to_first_reply_ms:null,submit_to_first_action_ms:null}});
 const card=evaluateEpisode(e);
 assert.equal(card.status,'incomplete');
 for(const key of ['submit_to_first_reply_ms','submit_to_first_action_ms']) assert.ok(card.coverage.missing.includes(`latency:${key}`));
});
test('explicit scorecard missing latency budgets are incomplete, never zero/pass',async()=>{
 const e=JSON.parse(await readFile(new URL('fixtures/passing.json',import.meta.url)));
 e.events=e.events.filter(e=>e.type!=='turn.latency'); delete e.initial;
 e.latencyBudget=DEFAULT_BUDGET;
 assert.ok(evaluateEpisode(e).coverage.missing.includes('latency:submit_to_first_reply_ms'));
});
