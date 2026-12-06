import {test} from 'node:test';
import assert from 'node:assert/strict';
import {awayStep,initialAwayMemory} from '../away/index.js';
import {body,configuration,endpoint} from '../test-support/recovery-endpoint.js';
function rig(setting='on') {
  const ep=endpoint('build'), c=configuration('build');
  let memory=initialAwayMemory(body),queue=[];
  const feed=e=>{const out=awayStep({...e,body:e.body??body},memory);memory=out.memory;if(out.discard)queue=[];if(out.dropText)queue=queue.filter(a=>a.kind!=='mc.reply'&&a.kind.startsWith('mc.'));queue.push(...out.actions);return out;};
  const state=(online,away_work=setting)=>feed({kind:'mc.state',payload:{owner:{online,away_work}}});
  const flush=()=>{let n=0;while(queue.length){assert.ok(++n<300);feed(ep.apply(queue.shift()));}};
  feed({kind:'away.context',payload:{online:true,away_work:setting}});
  feed({kind:c.context.kind,payload:c.context.payload});feed(c.event);
  return {ep,c,feed,state,flush,get memory(){return memory;},get queue(){return queue;}};
}
test('away on: real build reducer finishes eight cells without text/model, exactly one return summary',()=>{
  const r=rig();r.state(false);r.flush();
  assert.equal(r.memory.core.job.status,'done');assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
  assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply'||!a.kind.startsWith('mc.')).length,0);
  r.state(true);assert.equal(r.queue.length,1);assert.match(r.queue[0].payload.text,/Build complete: 8 \/ 8/);
  r.flush();r.state(true);r.flush();assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,1);
  assert.equal(r.memory.policy.summary.status,'shown');
});
test('away off: discard unsent work, ignore uncertain receipts and reconcile rather than replay on return',()=>{
  const r=rig('off'),old=r.queue[0];r.state(false);assert.equal(r.queue.length,0);
  for(let i=0;i<10;i++)r.feed({kind:'job.tick',payload:{}});
  r.feed(r.ep.apply(old));assert.equal(r.queue.length,0);assert.equal(r.ep.mutations.length,0);
  r.state(true);r.flush();assert.match(r.ep.sent.at(-1).payload.text,/0 \/ 8/);
  assert.equal(r.memory.policy.parked.reason,'owner_away');
  r.feed({kind:'away.resume',payload:{...r.c.admission,session:'return-1'}});
  assert.equal(r.queue[0].kind,'mc.stop');r.flush();assert.equal(r.memory.core.job.status,'done');
  assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
  assert.equal(new Set(r.ep.sent.map(a=>a.correlation_id)).size,r.ep.sent.length);
});
test('cap parks before core failure accounting, retaining exact verified progress and original goal',()=>{
  const r=rig();r.state(false);let count=0;
  while(r.queue.length) {
    const a=r.queue.shift();
    if(a.kind==='mc.place'&&++count===4){r.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'rejected',code:'away_cap'}});break;}
    r.feed(r.ep.apply(a));
  }
  assert.equal(r.queue.length,0);assert.equal(r.memory.policy.parked.reason,'away_cap');
  assert.equal(r.memory.core.job.completed.length,3);assert.equal(r.memory.core.banned.length,0);
  assert.equal(r.memory.core.job.failure,undefined);assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,3);
  r.state(true);assert.match(r.queue[0].payload.text,/away cap: 3 \/ 8/);r.flush();
  r.feed({kind:'away.resume',payload:{...r.c.admission,session:'cap-return'}});r.flush();
  assert.equal(r.memory.core.job.status,'done');assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
});
test('delayed away refusals after owner return still park without banning or failures',()=>{
  for(const code of ['away_cap','owner_away']) {
    const r=rig();r.state(false);let count=0,pending;
    while(r.queue.length) {
      const a=r.queue.shift();
      if(a.kind==='mc.place'&&++count===4){pending=a;break;}
      r.feed(r.ep.apply(a));
    }
    assert.ok(pending);r.state(true);r.flush();
    r.feed({kind:'mc.result',correlation_id:pending.correlation_id,payload:{status:'rejected',code}});
    assert.equal(r.memory.policy.parked.reason,code);
    assert.equal(r.memory.core.job.failure,undefined);assert.deepEqual(r.memory.core.banned,[]);
    assert.equal(r.memory.core.job.completed.length,3);assert.equal(r.queue.length,0);
    r.feed({kind:'away.resume',payload:{...r.c.admission,session:`late-${code}`}});r.flush();
    assert.equal(r.memory.core.job.status,'done');assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
  }
});
test('stuck while offline parks and emits only one safety stop, no escalation/model or retry',()=>{
  const r=rig();r.state(false);const id=r.queue[0].correlation_id;
  r.feed({kind:'mc.stuck',correlation_id:id,payload:{text:'UNTRUSTED'}});
  assert.deepEqual(r.queue.map(a=>a.kind),['mc.stop']);r.flush();
  r.feed({kind:'mc.stuck',correlation_id:id,payload:{}});r.flush();
  assert.equal(r.ep.sent.length,1);assert.equal(r.memory.policy.parked.reason,'stuck');
  assert.equal(JSON.stringify(r.memory).includes('UNTRUSTED'),false);
});
test('offline starts, foreign events, missing context and malformed opt-in never grant work',()=>{
  let m=initialAwayMemory(body);const c=configuration('build');
  for(const e of [c.event,{kind:'away.context',payload:{online:true,away_work:true}},c.event]) {
    const out=awayStep({...e,body},m);assert.deepEqual(out.actions,[]);m=out.memory;
  }
  const r=rig();r.state(false);const saved=structuredClone(r.memory);
  r.feed({kind:'job.start',payload:{...c.event.payload,id:'new-offline'}});
  assert.deepEqual(r.memory,saved);
  const out=awayStep({kind:'mc.state',body:'foreign',payload:{owner:{online:true,away_work:'on'}}},saved);
  assert.deepEqual(out.memory,saved);assert.deepEqual(out.actions,[]);
  r.state(false,undefined); // setting intentionally omitted below (default parameter otherwise fills it)
  r.feed({kind:'mc.state',payload:{owner:{online:false}}});assert.equal(r.queue.length,0);
  assert.equal(r.memory.policy.away_work,'off');
});
test('changed/expired admission never continues after return; no new model or hidden automatic retry',()=>{
  for(const admission of [{claimRevision:'changed'},{nowMs:2000}]) {
    const r=rig('off');r.state(false);r.state(true);r.flush();
    r.feed({kind:'away.resume',payload:{...r.c.admission,...admission,session:'invalid-return'}});r.flush();
    assert.equal(r.memory.core.job.status,'needs-help');assert.equal(r.ep.mutations.length,0);
  }
});
test('toggle off does not resume until return, owner_away is not a failure, failed summary never retries',()=>{
  const r=rig();r.state(false);const a=r.queue.shift();
  r.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'cancelled',code:'owner_away'}});
  assert.equal(r.memory.policy.parked.reason,'owner_away');assert.equal(r.memory.core.job.failure,undefined);
  r.state(false,'on');r.feed({kind:'away.resume',payload:{...r.c.admission,session:'offline'}});assert.equal(r.queue.length,0);
  r.state(true);const reply=r.queue.shift();r.feed({kind:'mc.result',correlation_id:reply.correlation_id,payload:{status:'rejected',code:'moderation_dropped'}});
  r.state(true);assert.equal(r.queue.length,0);assert.equal(r.memory.policy.summary.status,'not-shown');
});
test('queued online completion text is removed at departure in both settings',()=>{
  for(const setting of ['on','off']) {
    const r=rig(setting);
    while(r.queue[0]?.kind!=='mc.reply')r.feed(r.ep.apply(r.queue.shift()));
    assert.equal(r.memory.core.job.status,'done');
    r.state(false);assert.equal(r.queue.length,0);r.state(true);r.flush();
    assert.equal(r.ep.sent.filter(a=>a.kind==='mc.reply').length,0,'already-completed online job has no away episode');
  }
});
test('every unsent and committed build action boundary parks without duplicate effects',()=>{
  const baseline=rig();baseline.flush();
  const cuts=baseline.ep.sent.filter(a=>a.kind!=='mc.reply').length;
  for(let cut=0;cut<cuts;cut++)for(const committed of [false,true]) {
    const r=rig('off');for(let i=0;i<cut;i++)r.feed(r.ep.apply(r.queue.shift()));
    const pending=r.queue.shift(),receipt=committed?r.ep.apply(pending):null;
    r.state(false);if(receipt)r.feed(receipt);r.flush();
    assert.equal(r.queue.length,0);
    r.state(true);r.flush();
    r.feed({kind:'away.resume',payload:{...r.c.admission,session:`cut-${cut}-${committed}`}});r.flush();
    assert.equal(r.memory.core.job.status,'done');assert.deepEqual(r.ep.result(),baseline.ep.result());
    assert.equal(r.ep.mutations.filter(a=>a.kind==='mc.place').length,8);
  }
});
test('offline material wait emits no text and return reports waiting rather than completion',()=>{
  const r=rig();r.ep.world.source={};r.state(false);r.flush();
  assert.equal(r.memory.core.job.status,'waiting-material');assert.equal(r.ep.sent.some(a=>a.kind==='mc.reply'),false);
  r.state(true);assert.match(r.queue[0].payload.text,/waiting for materials: 0 \/ 8/);
});
test('terminal removal before policy initialization is never forgotten',()=>{
  let memory=initialAwayMemory(body);const c=configuration('build');
  for(const e of [{kind:'body.gone',payload:{}},{kind:'away.context',payload:{online:true,away_work:'on'}},c.context,c.event,
    {kind:'away.resume',payload:{...c.admission,session:'after-gone'}}]) {
    const out=awayStep({...e,body},memory);memory=out.memory;assert.deepEqual(out.actions,[]);
  }
  assert.equal(memory.policy.parked.reason,'terminal');assert.equal(memory.core.job,null);
});
test('terminal helper cannot be resurrected; repeated return state and JSON reopen do not duplicate summary',()=>{
  const r=rig('off');r.state(false);r.feed({kind:'body.gone',payload:{}});r.state(true);r.flush();
  r.feed({kind:'away.resume',payload:{...r.c.admission,session:'terminal'}});assert.equal(r.queue.length,0);
  const saved=JSON.parse(JSON.stringify(r.memory));
  const out=awayStep({kind:'mc.state',body,payload:{owner:{online:true,away_work:'off'}}},saved);
  assert.deepEqual(out.actions,[]);assert.equal(out.memory.policy.parked.reason,'terminal');
});
