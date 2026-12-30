import test from 'node:test';
import assert from 'node:assert/strict';
import {McpHttpFence} from '../src/mcp-http-fence.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const done={status:'done',code:'following'};
function setup({pending=false}={}) {
  const stop=deferred(),running=deferred(),calls=[];
  const fence=new McpHttpFence({mcpFence:()=>({
    current:()=>true,
    act:async op=>{calls.push(op);return pending?running.promise:done;},
    stop:async()=>{calls.push('mc.stop');return stop.promise;}
  })},{capacity:1});
  const holder=fence.select(1);
  const action=(id,op='mc.follow')=>fence.action(holder,{
    op,body:'h_unit',args:{},input:{},request:{params:{}},
    extra:{requestId:id,signal:new AbortController().signal}
  });
  return {fence,holder,action,stop,running,calls};
}

test('acknowledged follow releases custody only after confirmed Stop; evicted IDs never dispatch',async()=>{
  const s=setup();
  assert.deepEqual(await s.action(1),done);
  const record=s.holder.records.get(1);
  assert.ok(s.holder.active.has(record));
  const cancelled=s.fence.cancelRequest(s.holder,1);
  const duplicateCancel=s.fence.cancelRequest(s.holder,1);
  await tick();
  assert.ok(s.holder.active.has(record));
  await assert.rejects(s.action(2,'mc.dig'),/operation_capacity/);
  await assert.rejects(s.action(1),/operation_outcome_unknown/);
  assert.deepEqual(s.calls,['mc.follow','mc.stop']);
  s.stop.resolve({body:'h_unit'});
  await Promise.all([cancelled,duplicateCancel]);
  assert.equal(s.holder.active.size,0);
  assert.ok(s.holder.records.has(1),'keep cancelled tombstone until safe eviction');
  await assert.rejects(s.action(1),/operation_outcome_unknown/);
  assert.deepEqual(await s.action(2,'mc.dig'),done);
  assert.ok(!s.holder.records.has(1));
  await assert.rejects(s.action(1),/operation_outcome_unknown/);
  assert.deepEqual(s.calls,['mc.follow','mc.stop','mc.dig']);
  // Repeat in the same generation, rather than relying on generation reset.
  for(const id of [3,4,5]) {
    await s.action(id);
    await s.fence.cancelRequest(s.holder,id);
    await assert.rejects(s.action(id),/operation_outcome_unknown/);
    assert.equal(s.holder.active.size,0);
  }
  await s.fence.close();
});

for(const stopFirst of [true,false])test(`pre-acknowledgement cancellation retains unknown fence (Stop first: ${stopFirst})`,async()=>{
  const s=setup({pending:true});
  const action=s.action(1),rejected=assert.rejects(action,/operation_outcome_unknown/);
  await tick();
  const cancelled=s.fence.cancelRequest(s.holder,1);
  await tick();
  if(stopFirst) {s.stop.resolve({body:'h_unit'});await cancelled;}
  else {s.running.resolve(done);await tick();}
  assert.equal(s.holder.active.size,1);
  await assert.rejects(s.action(2,'mc.dig'),/operation_capacity/);
  s.stop.resolve({body:'h_unit'});s.running.resolve(done);
  await Promise.all([cancelled,rejected]);
  assert.equal(s.holder.active.size,1,'unknown effect is not a safely retired acknowledgement');
  await assert.rejects(s.action(1),/operation_outcome_unknown/);
  await assert.rejects(s.action(2,'mc.dig'),/operation_capacity/);
  assert.deepEqual(s.calls,['mc.follow','mc.stop']);
  await s.fence.close();
});

for(const mode of ['unconfirmed','rejected'])test(`acknowledged follow with ${mode} Stop stays fail-closed`,async()=>{
  const s=setup();await s.action(1);
  const cancelled=assert.rejects(s.fence.cancelRequest(s.holder,1),/cancellation_unconfirmed/);
  await tick();
  await assert.rejects(s.action(2,'mc.dig'),/operation_capacity/);
  if(mode==='unconfirmed')s.stop.resolve(null);else s.stop.reject(Error('transport lost'));
  await cancelled;
  assert.equal(s.holder.active.size,1);
  assert.equal(s.fence.closed,true);
  await assert.rejects(s.action(1),/stale_generation/);
  await assert.rejects(s.action(2,'mc.dig'),/stale_generation/);
  assert.throws(()=>s.fence.select(2),/http_closed/);
  assert.deepEqual(s.calls,['mc.follow','mc.stop']);
});
