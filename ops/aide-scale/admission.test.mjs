import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {admissions,stage} from './admission.mjs';
import {recordedInstruction} from './contract.mjs';
import {FakeOwner,FakeAdapter} from '../../evals/owner/fake.mjs';
test('simultaneous recorded instructions cannot steal the last other-owner event',async()=>{
  const adapter=new FakeAdapter(),owners=Array.from({length:8},(_,i)=>new FakeOwner(adapter,`owner-${i}`));
  await Promise.all(owners.map(o=>o.logOn()));
  const events=await Promise.all(owners.map((o,i)=>recordedInstruction(adapter,o,`Pip, move ${i}.`)));
  for(const [i,event] of events.entries()){
    assert.equal(event.params.body,adapter.state(owners[i].id).helper);
    assert.equal(event.params.data.text,`Pip, move ${i}.`);
  }
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const until=async predicate=>{for(let i=0;i<100&&!predicate();i++)await sleep(2);assert.ok(predicate());};

test('preparation overlaps but reservations and backend jobs remain bounded; due is unchanged',async()=>{
  const rows=[],release=deferred(),running=deferred();let prep=0,peakPrep=0,live=0,peakLive=0;
  const task=admissions({count:6,rounds:1,periodMs:60,start:100,capacity:3,preparations:2,now:()=>1000,
    prepare:async(i,tick,due)=>{
      rows.push({i,tick,due});peakPrep=Math.max(peakPrep,++prep);await release.promise;prep--;
      peakLive=Math.max(peakLive,++live);return {completion:running.promise.then(()=>live--)};
    }});
  await until(()=>rows.length===2);assert.equal(peakPrep,2);release.resolve();
  await until(()=>rows.length===3);await sleep(20);assert.equal(rows.length,3);assert.equal(peakLive,3);
  running.resolve();await task;assert.equal(rows.length,6);assert.ok(peakLive<=3);assert.ok(peakPrep<=2);
  assert.deepEqual(rows.map(v=>v.due),[100,110,120,130,140,150]);
});
test('a helper is reserved before preparation; next round cannot reset an unfinished body',async()=>{
  const release=deferred(),rows=[];
  await assert.rejects(admissions({count:1,rounds:2,periodMs:1,start:0,capacity:2,preparations:2,now:()=>100,
    prepare:async(i,t,due)=>{rows.push(t);return {completion:release.promise};}}),/overlapping/);
  assert.deepEqual(rows,[0]);release.resolve();
});
test('preparation failure stops new admissions and surfaces the original error',async()=>{
  const rows=[];
  await assert.rejects(admissions({count:10,rounds:1,periodMs:1,start:0,capacity:2,preparations:1,now:()=>100,
    prepare:async i=>{rows.push(i);throw new Error('reset refused');}}),/reset refused/);
  assert.deepEqual(rows,[0]);
});
test('stage timeout records failure and fences late mutation boundaries',async()=>{
  const rows=[],release=deferred(),effects=[];
  await assert.rejects(stage('setup',10,rows,async signal=>{await release.promise;signal.throwIfAborted();effects.push('spawn');}),/fixture deadline/);
  assert.equal(rows[0].status,'failed');assert.ok(rows[0].wallMs>=0);release.resolve();await sleep(10);assert.deepEqual(effects,[]);
});
test('aborted workload exits without waiting for an unfinished job or admitting more',async()=>{
  const controller=new AbortController(),running=deferred(),rows=[];
  const task=admissions({count:10,rounds:1,periodMs:1,start:0,capacity:1,preparations:1,now:()=>100,signal:controller.signal,
    prepare:async i=>{rows.push(i);return {completion:running.promise};}});
  await until(()=>rows.length===1);controller.abort(new Error('operator stop'));
  await assert.rejects(task,/operator stop/);assert.deepEqual(rows,[0]);running.resolve();
});
test('successful stages retain timing and operation failures are not relabelled timeouts',async()=>{
  const rows=[];assert.equal(await stage('ok',100,rows,async()=>42),42);
  await assert.rejects(stage('bad',100,rows,async()=>{throw new Error('wire refused');}),/wire refused/);
  assert.deepEqual(rows.map(r=>r.status),['complete','failed']);
});
