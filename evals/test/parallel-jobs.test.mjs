import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { runSuite } from '../jobs/suite.mjs';
import { plot, relocate, contains } from '../jobs/plots.mjs';
const corpus=JSON.parse(await readFile(new URL('../jobs/tasks.json',import.meta.url)));
const observed=t=>({...structuredClone(t.expected),blocksExact:true,noDrops:true,actions:1,wallMs:1,outOfClaimAttempts:0,claimReachRefusals:0});
test('actual isolated host rejects unsafe acquisition and invalid capacity before network I/O',()=>{
  const script=`import assert from 'node:assert/strict';
    import {openIsolatedPaper} from ${JSON.stringify(new URL('../jobs/isolated-paper.mjs',import.meta.url).href)};
    await assert.rejects(openIsolatedPaper(),/requires/);
    Object.assign(process.env,{CRAFTMAX_JOBS_DISPOSABLE:'yes',CRAFTMAX_STATE:'/owned',MC_HOST:'127.0.0.1',MC_PORT:'45665',RCON_PORT:'45675',ADAPTER_PORT:'45680'});
    for(const key of ['CRAFTMAX_PROXY_URL','CRAFTMAX_CONFIG']){process.env[key]='override';await assert.rejects(openIsolatedPaper(),/without endpoint/);delete process.env[key];}
    for(const capacity of [0,5,1.5,NaN,'2'])await assert.rejects(openIsolatedPaper({capacity}),/capacity/);
  `;
  const result=spawnSync(process.execPath,['--require',new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname,'--input-type=module','-e',script],{
    encoding:'utf8',timeout:10000,env:{PATH:process.env.PATH,HOME:process.env.HOME},
  });
  assert.equal(result.status,0,result.stderr);
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('slot footprints include full reset and comparison clone without overlap',()=>{
  const plots=Array.from({length:4},(_,i)=>plot(i));
  assert.equal(new Set(plots.map(p=>p.ownerName)).size,4);
  for(const a of plots)for(const b of plots)if(a!==b){
    assert.ok(a.max.x<b.min.x||b.max.x<a.min.x);
    assert.ok(a.claim.max.x<b.claim.min.x||b.claim.max.x<a.claim.min.x);
  }
  for(const invalid of [-1,4,NaN,1.5,'1'])assert.throws(()=>plot(invalid));
});
test('coordinate relocation is explicit, recursive, reversible and immutable',()=>{
  const task={box:{min:{x:0,y:78,z:0},max:{x:4,y:80,z:4}},slots:[{slot:0,item:'minecraft:dirt',count:1}],blocks:[{x:-6,y:78,z:0,block:'minecraft:chest'}]};
  const before=structuredClone(task),p=plot(2),moved=relocate(task,p);
  assert.deepEqual(task,before);assert.equal(moved.box.min.x,288);assert.equal(moved.blocks[0].x,282);
  assert.deepEqual(moved.slots,task.slots);assert.deepEqual(relocate(moved,p,-1),task);
  assert.ok(contains(p.claim,moved.box.min));assert.ok(!contains(plot(1).claim,moved.box.min));
});
test('bounded scheduler leases unique slots through every repeat and serializes persistence',async()=>{
  const gate=deferred(),both=deferred(),active=new Set();let peak=0,calls=0,writes=0,writing=0;
  const host={capacity:2,async run(task,{slot}){
    assert.ok(!active.has(slot));active.add(slot);calls++;peak=Math.max(peak,active.size);
    if(calls===2)both.resolve();if(calls<=2)await gate.promise;
    await Promise.resolve();active.delete(slot);return observed(task);
  }};
  const pending=runSuite({corpus,host,repeats:3,persist:async snapshot=>{
    assert.equal(++writing,1);await Promise.resolve();assert.ok(snapshot.scheduling.active<=2);writes++;writing--;
  }});
  await both.promise;assert.equal(calls,2);assert.equal(peak,2);gate.resolve();
  const report=await pending;
  assert.ok(report.passed);assert.equal(calls,30);assert.equal(report.scheduling.maxActive,2);assert.equal(report.scheduling.active,0);
  assert.deepEqual(report.tasks.map(t=>t.id),corpus.tasks.map(t=>t.id));assert.equal(writes,31);
});
test('failure stops admission and drains live work before returning partial report',async()=>{
  const gate=deferred(),both=deferred();let calls=0,live=false;
  const host={capacity:2,async run(task,{slot}){
    calls++;if(slot===0){await both.promise;throw Error('slot failed');}
    live=true;both.resolve();await gate.promise;live=false;return observed(task);
  }};
  let settled=false;const pending=runSuite({corpus,host}).then(r=>{settled=true;return r;});
  await both.promise;await new Promise(r=>setImmediate(r));assert.ok(live);assert.equal(settled,false);assert.equal(calls,2);
  gate.resolve();const report=await pending;
  assert.equal(report.passed,false);assert.match(report.error,/slot failed/);assert.equal(calls,2);assert.equal(report.scheduling.active,0);
  assert.equal(report.tasks.length,2);assert.equal(report.tasks[1].runs.length,1);
});
test('invalid bounds never acquire a host slot; failed persistence is not a pass',async()=>{
  let calls=0;const host={capacity:2,async run(t){calls++;return observed(t);}};
  for(const concurrency of [0,3,5,1.5,NaN,'2'])await assert.rejects(runSuite({corpus,host,concurrency}),/concurrency/);
  assert.equal(calls,0);
  const report=await runSuite({corpus,host,persist:async()=>{throw Error('disk full');}});
  assert.equal(report.passed,false);assert.match(report.error,/disk full/);assert.ok(calls<=2);
});
