import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,instructionDispatchable} from '../instructions/index.js';
import {OwnerLimitedRuntime} from '../limits/index.js';
import {initialStorageMemory,storageStep,storageDispatchable} from '../core/storage-network.js';
import {context,body,owner,heard,move} from '../../evals/instructions/cases.mjs';
const delegate='p_friend';
const policy={epoch:'epoch-1',enabled:true,dataClass:'adult',allowMinors:false,delegates:[delegate]};
const ctx={...context,delegation:policy};
const init=(c=ctx)=>initialMemory(body,owner,c);
const instruction=(id='friend',player=delegate)=>heard(id,'Move stone from source to target.',{player});
const reply=out=>({kind:'llm.reply',body,correlation_id:out.memory.pending.correlation_id,payload:{reply:move()}});
const revoke=m=>step({kind:'instruction.context',body,payload:{...ctx,delegation:{...policy,delegates:[]}}},m);
const receipt=(a,code='stopped')=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code}});

test('delegation is opt-in, conservative for minors and never changes owner authority',()=>{
  for(const c of [context,{...ctx,delegation:{...policy,enabled:false}}, {...ctx,delegation:{...policy,dataClass:'minor'}}, {...ctx,delegation:{...policy,dataClass:'unknown'}}]) {
    assert.deepEqual(step(instruction(),init(c)).actions,[]);
    assert.equal(step(instruction('owner',owner),init(c)).actions[0].kind,'llm.complete');
  }
  assert.equal(step(instruction(),init()).actions[0].kind,'llm.complete');
  assert.equal(step(instruction(),init({...ctx,delegation:{...policy,dataClass:'minor',allowMinors:true}})).actions.length,1);
});

test('revocation awaiting model response parks request, rejects old reply and last-hop action',()=>{
  let out=step(instruction(),init()); const request=out.actions[0], late=reply(out);
  assert.equal(instructionDispatchable(request,out.memory),true);
  out=revoke(out.memory);
  assert.equal(out.memory.parkedRequests[0].id,'friend');
  assert.equal(instructionDispatchable(request,out.memory),false);
  out=step(late,out.memory); assert.deepEqual(out.actions,[]); assert.equal(out.memory.core.job,null);
});

test('independent job-dispatch checkpoint rejects a delegate revoked after model decision',()=>{
  let out=step(instruction('first'),init()); out=step(reply(out),out.memory);
  out=step(instruction('replacement'),out.memory);out=step(reply(out),out.memory);
  const stop=out.actions.find(a=>a.kind==='mc.stop'); assert.ok(stop);assert.ok(out.memory.ready);
  out=revoke(out.memory); assert.equal(out.memory.ready,null);
  out=step(receipt(stop),out.memory); assert.ok(!out.actions.some(a=>a.kind==='mc.goto'));
  assert.ok(out.memory.parkedRequests.some(p=>p.id==='replacement'));
});

test('delegate cannot replace or stop pending/active owner work; owner wins',()=>{
  let out=step(instruction('owner',owner),init()); const ownerModel=reply(out);
  assert.deepEqual(step(instruction('override'),out.memory).actions,[]);
  out=step(ownerModel,out.memory);const original=structuredClone(out.memory.core);
  assert.deepEqual(step(instruction('stop-owner'),out.memory).memory.core,original);
  let friend=step(instruction(),init());friend=step(reply(friend),friend.memory);
  friend=step(instruction('take-over',owner),friend.memory);friend=step(reply(friend),friend.memory);
  assert.equal(friend.memory.parked[0].player,delegate);assert.equal(friend.actions[0].kind,'mc.stop');
});

test('active held mutation is parked, preserves controller/inventory and captures late evidence without replay',()=>{
  let out=step(instruction(),init());out=step(reply(out),out.memory);
  const go=out.memory.core.inFlight;
  out=step({...receipt(go.action,'arrived'),payload:{status:'done',code:'arrived',evidence:{pos:go.expected.goal}}},out.memory);
  assert.equal(out.memory.core.inFlight.action.kind,'mc.dig');
  const held=out.memory.core.inFlight.action;
  out=step({kind:'mc.state',body,payload:{owner:{delegates:[delegate],delegation_epoch:'epoch-1'},inventory:[{item:'minecraft:stone',count:2}],near:[]}},out.memory);
  const saved=structuredClone(out.memory.core);
  out=revoke(out.memory); assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);
  const parked=out.memory.parked[0];
  assert.deepEqual(parked.core.history,saved.history);assert.deepEqual(parked.core.observation,saved.observation);
  assert.equal(instructionDispatchable(held,out.memory),false);
  out=step(receipt(held,'broken'),out.memory);assert.deepEqual(out.actions,[]);assert.equal(out.memory.parked[0].receipts.length,1);
  out=step({kind:'mc.state',body,payload:{owner:{delegates:[]},inventory:[{item:'minecraft:stone',count:3}],near:[]}},out.memory);
  assert.equal(out.memory.parked[0].observation.inventory[0].count,3);
  assert.equal(out.memory.parked[0].reconciliation,'observed-needs-review');
  out=step({kind:'instruction.context',body,payload:ctx},out.memory);
  assert.deepEqual(out.actions,[]);assert.equal(out.memory.parked[0].status,'parked');
});

test('owner-wide limiter shares owner budgets and priority across helpers',()=>{
  const r=new OwnerLimitedRuntime({config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-123456'});
  r.register(body,owner,ctx);r.register('second',owner,ctx);
  assert.equal(r.step(instruction('owner',owner),0).actions.length,1);
  assert.deepEqual(r.step({...instruction(),body:'second'},1).actions,[]);
  assert.equal(r.metrics().owners[0].modelRequests,1);
});

function recoveringOwner() {
  let out=step(instruction('owner',owner),init());
  out=step(reply(out),out.memory);
  const action=out.memory.core.inFlight.action;
  return step({kind:'mc.result',body,correlation_id:action.correlation_id,
    payload:{status:'failed',code:'stuck'}},out.memory);
}
test('owner recovery stop and model custody outrank delegates until both settle',()=>{
  const out=recoveringOwner();
  assert.equal(out.memory.core.job.status,'stopped');
  assert.ok(out.memory.core.stop);assert.ok(out.memory.core.model);
  assert.deepEqual(step(instruction('override-recovery'),out.memory).actions,[]);
  for(const retained of ['stop','model']) {
    const m=structuredClone(out.memory);
    m.core[retained==='stop' ? 'model' : 'stop']=null;
    assert.deepEqual(step(instruction(`override-${retained}`),m).actions,[]);
  }
  const r=new OwnerLimitedRuntime({config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-123456'});
  r.register(body,owner,ctx);r.register('second',owner,ctx);
  let a=r.step(instruction('owner',owner),0).actions[0];
  a=r.step({kind:'llm.reply',body,correlation_id:a.correlation_id,payload:{reply:move()}},1).actions[0];
  r.step({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'failed',code:'stuck'}},2);
  assert.ok(r.memory(body).core.model);
  assert.deepEqual(r.step({...instruction('other-helper'),body:'second'},3).actions,[]);
});
test('final gate admits exact retained core recovery stop, retires it after receipt',()=>{
  let out=recoveringOwner();
  const stop=out.actions.find(a=>a.kind==='mc.stop');assert.ok(stop);
  assert.equal(instructionDispatchable(stop,out.memory),true);
  assert.equal(instructionDispatchable({...stop,correlation_id:'forged'},out.memory),false);
  assert.equal(instructionDispatchable({...stop,payload:{forged:true}},out.memory),false);
  out=step(receipt(stop),out.memory);
  assert.equal(instructionDispatchable(stop,out.memory),false);
  // A host safety stop remains admissible after authority is revoked; it only
  // cancels the old task and is not authority to start delegated work.
  let friend=step(instruction(),init());friend=step(reply(friend),friend.memory);
  friend=revoke(friend.memory);
  assert.equal(instructionDispatchable(friend.actions[0],friend.memory),true);
});

test('delegate answer text retains attribution and is fenced after revocation',()=>{
  let out=step(instruction(),init());
  out=step({...reply(out),payload:{reply:{type:'answer',topic:'status'}}},out.memory);
  const a=out.actions[0];assert.deepEqual(a.delegation,{player:delegate,epoch:'epoch-1'});
  assert.equal(instructionDispatchable(a,out.memory),true);
  out=revoke(out.memory);assert.equal(instructionDispatchable(a,out.memory),false);
});
test('dispatch binds exact retained payload and epoch; regrant cannot revive old effects',()=>{
  let out=step(instruction(),init());const request=out.actions[0];
  assert.equal(instructionDispatchable({...request,payload:{prompt:'forged'}},out.memory),false);
  out=step(reply(out),out.memory);const action=out.actions[0];
  assert.equal(instructionDispatchable(action,out.memory),true);
  assert.equal(instructionDispatchable({...action,payload:{...action.payload,x:999}},out.memory),false);
  out=revoke(out.memory);
  out=step({kind:'instruction.context',body,payload:{...ctx,delegation:{...policy,epoch:'epoch-2'}}},out.memory);
  assert.equal(instructionDispatchable(action,out.memory),false);
});
test('owner clarification on another helper outranks delegates, and authority updates cover the shard',()=>{
  const r=new OwnerLimitedRuntime({config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-123456'});
  r.register(body,owner,ctx);r.register('second',owner,ctx);
  const model=r.step(instruction('owner',owner),0).actions[0];
  r.step({kind:'llm.reply',body,correlation_id:model.correlation_id,payload:{reply:{type:'ask',question:'where'}}},1);
  assert.ok(r.memory(body).clarification);
  assert.deepEqual(r.step({...instruction(),body:'second'},2).actions,[]);
  assert.ok(r.memory(body).clarification);
  const other=new OwnerLimitedRuntime({config:{instructionsPerMinute:10,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-123456'});
  other.register(body,owner,ctx);other.register('second',owner,ctx);
  const pending=other.step(instruction(),0).actions[0];
  other.step({kind:'instruction.context',body:'second',payload:{...ctx,delegation:{...policy,delegates:[]}}},1);
  assert.equal(other.dispatchable(pending),false);
  assert.equal(other.memory(body).pending,null);
  assert.deepEqual(other.step({kind:'llm.reply',body,correlation_id:pending.correlation_id,payload:{reply:move()}},2).actions,[]);
});

function storage() {
  const pos=x=>({x,y:64,z:0});
  const m=initialStorageMemory({owner:'owner',session:'session',claimRevision:'claim',custodyRevision:'custody',
    claim:{min:{x:0,y:60,z:0},max:{x:10,y:80,z:10}},members:[{body:'helper',owner:'owner',inventoryStacks:9,
      ops:['mc.stop','mc.query','mc.goto','mc.view_container','mc.take','mc.store']}],
    sources:[{pos:pos(1),slots:27}],destinations:[{pos:pos(4),slots:27}],stackLimits:{'minecraft:stone':64},delegation:policy});
  m.status='ready';m.index['1,64,0']={pos:pos(1),slots:27,items:[{slot:0,item:'minecraft:stone',count:20}]};
  return m;
}
const se=(kind,payload={})=>({kind,owner:'owner',session:'session',payload});
const admit=(id,player)=>se('storage.admit',{id,body:'helper',player,supplies:[{item:'minecraft:stone',count:4}]});
test('revoked queued and suspended storage work remains parked with partial receipts/cargo, reservations released',()=>{
  let m=storage();m=storageStep(admit('queued',delegate),m).memory;m=storageStep(admit('suspended',delegate),m).memory;
  m.jobs[1].status='suspended';m.jobs[1].cargo=[{item:'minecraft:stone',count:2}];m.jobs[1].ledger[0].confirmedStored=1;
  const before=structuredClone(m.jobs);
  const out=storageStep(se('storage.authority',{...policy,delegates:[]}),m);
  assert.equal(out.memory.jobs.length,2);assert.deepEqual(out.memory.reservations,{});
  for(let i=0;i<2;i++)assert.deepEqual(out.memory.jobs[i],{...before[i],status:'parked',reason:'authority-revoked'});
  assert.deepEqual(storageStep(se('storage.run'),out.memory).actions,[]);
});
test('parked storage reconciles only fresh full holdings after stop; reconnect never resumes it',()=>{
  let m=storageStep(admit('active',delegate),storage()).memory;
  m.index['4,64,0']={pos:{x:4,y:64,z:0},slots:27,items:[]};
  m.active='active';m.status='running';const j=m.jobs[0];j.status='running';
  j.baseline=structuredClone(m.index);j.observed=structuredClone(m.index);
  j.mutation={kind:'mc.take',item:'minecraft:stone',count:4,actual:null,pos:{x:1,y:64,z:0}};
  m.pending={kind:'mc.take',body:'helper',correlation_id:'held',payload:{}};
  let out=storageStep(se('storage.authority',{...policy,delegates:[]}),m);
  const observations={id:'active',inventory:[{item:'minecraft:stone',count:2}],containers:[
    {pos:{x:1,y:64,z:0},items:[{slot:0,item:'minecraft:stone',count:18}]},{pos:{x:4,y:64,z:0},items:[]}]};
  out=storageStep(se('storage.reconcile',observations),out.memory);assert.equal(out.memory.jobs[0].reconciled,undefined);
  const stop=out.memory.stops[0];
  let disconnected=storageStep(se('transport.disconnected'),out.memory);
  disconnected=storageStep(se('storage.reconcile',observations),disconnected.memory);
  assert.equal(disconnected.memory.jobs[0].reconciled,undefined,'disconnect is not a stop receipt');
  disconnected=storageStep(se('storage.reconnect',{session:'fresh-session',claimRevision:'claim',custodyRevision:'custody'}),disconnected.memory);
  const fresh=(kind,payload,extra={})=>({kind,owner:'owner',session:'fresh-session',payload,...extra});
  disconnected=storageStep(fresh('mc.result',{status:'done',code:'stopped'},{body:'helper',correlation_id:stop.correlation_id}),disconnected.memory);
  disconnected=storageStep(fresh('storage.reconcile',observations),disconnected.memory);
  assert.equal(disconnected.memory.jobs[0].reconciled,undefined,'old-session stop cannot fence fresh work');
  const freshStop=disconnected.memory.stops[0];
  const failed=storageStep(fresh('mc.result',{status:'rejected',code:'killed'},{body:'helper',correlation_id:freshStop.correlation_id}),disconnected.memory);
  assert.equal(storageStep(fresh('storage.reconcile',observations),failed.memory).memory.jobs[0].reconciled,undefined);
  disconnected=storageStep(fresh('mc.result',{status:'done',code:'stopped'},{body:'helper',correlation_id:freshStop.correlation_id}),disconnected.memory);
  disconnected=storageStep(fresh('storage.reconcile',observations),disconnected.memory);
  assert.equal(disconnected.memory.jobs[0].reconciliation,'reconciled');
  assert.equal(disconnected.memory.jobs[0].reconciled.ledger[0].confirmedTaken,2);
  assert.equal(disconnected.memory.jobs[0].status,'parked');assert.deepEqual(disconnected.actions,[]);
  out=storageStep({...se('mc.result',{status:'done',code:'stopped'}),body:'helper',correlation_id:stop.correlation_id},out.memory);
  out=storageStep(se('storage.reconcile',observations),out.memory);
  assert.equal(out.memory.jobs[0].reconciliation,'reconciled');
  assert.equal(out.memory.jobs[0].reconciled.ledger[0].confirmedTaken,2);
  assert.equal(out.memory.jobs[0].mutation.actual,null);assert.deepEqual(out.actions,[]);
  out=storageStep(se('transport.disconnected'),out.memory);
  out=storageStep(se('storage.reconnect',{session:'new-session',claimRevision:'claim',custodyRevision:'custody'}),out.memory);
  const fence=out.memory.stops[0];
  out=storageStep({kind:'mc.result',owner:'owner',session:'new-session',body:'helper',correlation_id:fence.correlation_id,payload:{status:'done',code:'stopped'}},out.memory);
  assert.equal(out.memory.status,'parked');assert.deepEqual(out.actions,[]);
});
test('active storage revocation retires unsent mutation; held receipt is retained and never replayed',()=>{
  let m=storageStep(admit('active',delegate),storage()).memory;
  m.active='active';m.status='running';m.jobs[0].status='running';m.jobs[0].mutation={kind:'mc.take',item:'minecraft:stone',count:4,actual:null,pos:{x:1,y:64,z:0}};
  const held={kind:'mc.take',body:'helper',correlation_id:'held',payload:{x:1,y:64,z:0,item:'minecraft:stone',count:4}};m.pending=held;
  let out=storageStep(se('storage.authority',{...policy,delegates:[]}),m);
  assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop']);assert.equal(storageDispatchable(held,out.memory),false);
  const late={...se('mc.result',{status:'done',code:'taken',evidence:{item:'minecraft:stone',count:2}}),body:'helper',correlation_id:'held'};
  out=storageStep(late,out.memory);assert.deepEqual(out.actions,[]);assert.equal(out.memory.jobs[0].receipts.length,1);
  assert.equal(out.memory.jobs[0].mutation.actual,null,'receipt alone cannot establish holdings');
  out=storageStep({...se('mc.state',{inventory:[{item:'minecraft:stone',count:2}]}),body:'helper'},out.memory);
  assert.equal(out.memory.jobs[0].freshState.inventory[0].count,2);assert.equal(out.memory.jobs[0].status,'parked');
  out=storageStep(se('storage.authority',policy),out.memory);assert.deepEqual(storageStep(se('storage.run'),out.memory).actions,[]);
});
