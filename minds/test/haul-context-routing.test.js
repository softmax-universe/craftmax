import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../core/index.js';
const body='haul-context-routing';
const observed={createdAtMs:10,claimRevision:'claim',custodyRevision:'lease',session:'first'};
const walking={claim:{min:{x:-8,y:-64,z:-8},max:{x:20,y:319,z:7}},pos:{x:3,y:78,z:0},capabilities:{moves:'walk',inventory_stacks:9,reach:4}};
const params={from:{x:0,y:78,z:0},to:{x:12,y:78,z:0}};
const feed=(memory,kind,payload,correlation_id)=>step({kind,body,payload,correlation_id},memory);
function emptyJob(memory,context,id) {
  memory=feed(memory,'haul.context',context).memory;
  let out=feed(memory,'job.start',{id,kind:'haul',params});
  const queue=[...out.actions];memory=out.memory;
  for(let count=0;queue.length;count++) {
    assert.ok(count<20);
    const a=queue.shift(),codes={'mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.reply':'shown'};
    assert.ok(codes[a.kind],a.kind);
    const evidence=a.kind==='mc.query'?{what:'inventory',inventory:[]}:a.kind==='mc.goto'?{pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}}:{items:[]};
    out=feed(memory,'mc.result',{status:'done',code:codes[a.kind],evidence},a.correlation_id);
    memory=out.memory;queue.push(...out.actions);
  }
  assert.equal(memory.job.status,'done');return memory;
}
for(const [name,first,second] of [['observed to walking',observed,walking],['walking to observed',walking,observed]]) {
  test(`public haul routing: ${name} requires a fresh context and keeps both controllers`,()=>{
    let m=emptyJob(initialMemory(body),first,'first');
    m=emptyJob(m,second,'second');
    assert.equal(!!m.job.walking,second===walking);
    assert.equal(!!m.haulObserved,second===observed);
    assert.deepEqual(m.seenJobs,['first','second']);
  });
}
test('public haul routing: mixed or malformed context cannot downgrade an admitted context',()=>{
  for(const context of [observed,walking]) {
    const m=feed(initialMemory(body),'haul.context',context).memory;
    for(const payload of [{...observed,...walking},{capabilities:{}},{session:'bad'},null]) {
      assert.deepEqual(feed(m,'haul.context',payload).memory,m);
    }
  }
});
test('public haul routing: active work, uncertain recovery and stop prevent cross-controller replacement',()=>{
  for(const [context,other] of [[observed,walking],[walking,observed]]) {
    let m=feed(initialMemory(body),'haul.context',context).memory;
    m=feed(m,'job.start',{id:'active',kind:'haul',params}).memory;
    assert.deepEqual(feed(m,'haul.context',other).memory,m);
    for(const fence of [{haulResumeEligible:true},{haulRecovery:{phase:'stop'}},{stop:{correlation_id:'pending'}}]) {
      const fenced={...m,job:{...m.job,status:'stopped'},inFlight:null,...fence};
      assert.deepEqual(feed(fenced,'haul.context',other).memory,fenced);
    }
  }
});
