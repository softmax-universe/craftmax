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
