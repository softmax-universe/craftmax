import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runSuite} from '../jobs/suite.mjs';
const base=JSON.parse(await readFile(new URL('../jobs/tasks.json',import.meta.url)));
const observed=t=>({...structuredClone(t.expected),blocksExact:true,noDrops:true,actions:1,wallMs:1,outOfClaimAttempts:0,claimReachRefusals:0});
const tick=()=>new Promise(r=>setImmediate(r));
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('exclusive scene waits for every admitted task and prevents subsequent admission',async()=>{
 const tasks=base.tasks.slice(0,5),first=gate(),exclusive=gate();let live=0,calls=[];
 const host={capacity:2,exclusive:t=>t.id===tasks[2].id,async run(t){
  calls.push(t.id);live++;
  if(calls.length<=2)await first.promise;
  if(t.id===tasks[2].id){assert.equal(live,1);await exclusive.promise;}
  live--;return observed(t);
 }};
 const pending=runSuite({corpus:{version:1,tasks},host});
 await tick();assert.deepEqual(calls,tasks.slice(0,2).map(t=>t.id));
 first.resolve();await tick();assert.equal(calls.length,3);assert.equal(live,1);
 exclusive.resolve();const report=await pending;
 assert.ok(report.passed);assert.equal(calls.length,5);assert.equal(live,0);
 assert.equal(report.scheduling.maxActive,2);
});
test('exclusive-first reservation blocks a second worker before active accounting yields',async()=>{
 const tasks=base.tasks.slice(0,3),hold=gate();let calls=0,live=0;
 const pending=runSuite({corpus:{version:1,tasks},host:{capacity:2,exclusive:t=>t.id===tasks[0].id,async run(t){
  calls++;live++;if(t.id===tasks[0].id)assert.equal(live,1);await hold.promise;live--;return observed(t);
 }}});
 await tick();assert.equal(calls,1);hold.resolve();assert.ok((await pending).passed);
});
test('failure drains an exclusive-boundary waiter without admitting the exclusive task',async()=>{
 const tasks=base.tasks.slice(0,4),hold=gate();let calls=0;
 const pending=runSuite({corpus:{version:1,tasks},host:{capacity:2,exclusive:t=>t.id===tasks[2].id,async run(t){
  calls++;await hold.promise;if(t.id===tasks[0].id)throw Error('real failure');return observed(t);
 }}});
 await tick();assert.equal(calls,2);hold.resolve();const report=await pending;
 assert.equal(report.passed,false);assert.equal(calls,2);assert.equal(report.scheduling.active,0);
});
