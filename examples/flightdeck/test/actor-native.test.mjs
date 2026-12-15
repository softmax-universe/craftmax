// Real upstream ActorRunner + NativeProduct; authored guest and adapter ports.
// These are offline wiring tests, not live inference/Paper evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';
import { actorFor } from '../actor/native.mjs';
import { until } from '../../../connector/test/endpoint.mjs';
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return {promise,resolve}; };
const done = {source:'adapter',result:{status:'done'}};
const stopped = {source:'adapter',result:{status:'done',code:'stopped'}};
const corr = '1'.repeat(32);
function fixture(t, { body = 'h_pip', program = 'build_plan', params = {steps:[{op:'mc.place',args:{x:0,y:1,z:0,block:'minecraft:stone'}}]}, act } = {}) {
  const connector = new EventEmitter(), calls = [], events = [], telemetry = [];
  connector.routes = new Map([[body,{server:'paper',generation:1,capabilities:{ops:['mc.place','mc.clear_area','mc.goto','mc.follow','mc.stop']}}]]);
  connector.act = async (op, target, args, options) => {
    if (!options.admit()()) return {source:'local',result:{status:'cancelled'}};
    calls.push({op,target,args});
    return act ? act(op,args) : op === 'mc.stop' ? stopped : done;
  };
  let emit, plans = 0;
  const output = (type,args) => emit({type,guest:'product',action:{id:'2'.repeat(32),correlation_id:corr,args}});
  const host = {close(){},trace:()=>[],event:async (_guest,event) => {
    events.push(event);
    if (event.kind === 'user.request') emit({type:'llm.complete',guest:'product',request:{id:'3'.repeat(32),model:'minecraft-planner',correlation_id:corr,input:{prompt:'plan'}}});
    if (event.kind === 'model.result') output('actor.assign_program',{args_json:JSON.stringify({program,params})});
    if (event.kind === 'body.receipt') output('product.report',{status:'done'});
    if (event.kind === 'body.not_dispatched') output('product.report',{status:'cancelled'});
  }};
  const product = new NativeProduct({connector,server:'paper',body,owner:'p_owner',
    modelPort:{dispatch:async message => {plans++; return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply:{action:null}}};}},
    createHost:options => {emit=options.onOutput; return host;},onAction:(kind,data)=>telemetry.push({kind,data})});
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body,data:{owner:{player:'p_owner',online:true}}}}});
  t.after(()=>product.close());
  product.rememberReceipt = async () => {};
  return {product,connector,calls,events,telemetry,plans:()=>plans};
}
for (const program of ['clear_area','build_plan']) test(`${program}: one planning call, continuous 30 receipts and live progress`, async t => {
  const params = program === 'clear_area' ? {x:0,y:1,z:0,x2:9,y2:3,z2:3,floor_y:0} : {steps:Array.from({length:30},(_,x)=>({op:'mc.place',args:{x,y:1,z:0,block:'minecraft:stone'}}))};
  const f=fixture(t,{program,params});
  await f.product.chat('Do the complete program',{correlation_id:corr});
  assert.equal(f.plans(),1); assert.equal(f.calls.length,30);
  assert.equal(f.events.filter(e=>e.kind==='body.receipt').length,1);
  assert.equal(JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json).result.status,'done');
  assert.equal(f.telemetry.filter(e=>e.kind==='actor.progress').length,6);
});
test('steer cancels a pending mutation immediately but retains drain before guest reconciliation', async t => {
  const physical=deferred(), stop=deferred();
  const f=fixture(t,{act:op=>op==='mc.stop'?stop.promise:physical.promise});
  const chat=f.product.chat('Build',{correlation_id:corr});
  await until(()=>f.calls.length===1);
  const started=performance.now(); await f.product.steer('Skip the roof');
  await until(()=>f.calls.some(c=>c.op==='mc.stop'));
  assert.ok(performance.now()-started<200);
  stop.resolve(stopped); await new Promise(r=>setTimeout(r,30));
  assert.equal(f.events.some(e=>e.kind==='body.not_dispatched'),false);
  const retained=[]; f.product.rememberReceipt=async (...args)=>retained.push(args);
  const changed={source:'adapter',result:{status:'done',evidence:{changed:[{pos:{x:0,y:1,z:0},to:'minecraft:stone'}]}}};
  physical.resolve(changed); await chat;
  assert.equal(retained.length,1); assert.deepEqual(retained[0][2],changed); assert.equal(retained[0][3],false);
  assert.equal(f.telemetry.find(e=>e.kind==='action.result').data.superseded,true);
  assert.equal(f.calls.filter(c=>c.op==='mc.place').length,1);
  assert.equal(f.events.filter(e=>e.kind==='body.not_dispatched').length,0);
  assert.equal(JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json).result.status,'cancelled');
  assert.equal(f.product.closed,false);
});
test('unconfirmed Stop retains late physical history without admitting replacement', async t => {
  const physical=deferred(), stop=deferred();
  const f=fixture(t,{act:op=>op==='mc.stop'?stop.promise:physical.promise});
  f.product.activeGoal='test';
  const retained=[]; f.product.rememberReceipt=async (...args)=>retained.push(args);
  const actor=await actorFor(f.product);
  const assignment={program:'build_plan',params:{steps:[{op:'mc.place',args:{}}]}};
  const first=actor.assignProgram(assignment);
  await until(()=>f.calls.length===1);
  const next=actor.replaceProgram(assignment);
  await until(()=>f.calls.some(c=>c.op==='mc.stop'));
  stop.resolve({source:'adapter',result:{status:'rejected',code:'stop_failed'}});
  await until(()=>f.product.needsRecovery);
  const changed={source:'adapter',result:{status:'done',evidence:{changed:[{pos:{x:0,y:1,z:0},to:'minecraft:stone'}]}}};
  physical.resolve(changed);
  assert.equal((await first.done).status,'cancelled');
  assert.notEqual((await next.done).status,'completed');
  assert.equal(f.product.needsRecovery,true);
  assert.equal(f.calls.filter(c=>c.op==='mc.place').length,1);
  assert.equal(retained.length,1); assert.deepEqual(retained[0][2],changed); assert.equal(retained[0][3],false);
  assert.equal(f.telemetry.find(e=>e.kind==='action.result').data.superseded,true);
});
test('two body Actors execute concurrently; stopping Pip does not stop Dot', async t => {
  const a=deferred(),b=deferred();
  const pip=fixture(t,{act:op=>op==='mc.stop'?stopped:a.promise});
  const dot=fixture(t,{body:'h_dot',act:op=>op==='mc.stop'?stopped:b.promise});
  const jobs=[pip.product.chat('Build',{correlation_id:corr}),dot.product.chat('Build',{correlation_id:corr})];
  await until(()=>pip.calls.length===1&&dot.calls.length===1);
  pip.product.actor.interrupt(); await until(()=>pip.calls.length===2);
  assert.equal(dot.calls.length,1); a.resolve(done); b.resolve(done); await Promise.all(jobs);
  assert.equal(pip.telemetry.some(e=>e.kind==='actor.escalate'),false);
  assert.equal(dot.telemetry.at(-1).data.reason,'completed');
});
test('same-body replacement waits for Stop AND old receipt, then starts fresh', async t => {
  const old=deferred(), stop=deferred(); let acts=0;
  const f=fixture(t,{act:op=>op==='mc.stop'?stop.promise:++acts===1?old.promise:done});
  f.product.activeGoal='test';
  const actor=await actorFor(f.product);
  const first=actor.assignProgram({program:'build_plan',params:{steps:[{op:'mc.place',args:{}}]}});
  await until(()=>acts===1);
  const next=actor.replaceProgram({program:'build_plan',params:{steps:[{op:'mc.place',args:{}}]}});
  await until(()=>f.calls.some(c=>c.op==='mc.stop')); stop.resolve(stopped);
  await new Promise(r=>setTimeout(r,20)); assert.equal(acts,1);
  old.resolve(done); assert.equal((await first.done).status,'cancelled');
  assert.equal((await next.done).status,'completed'); assert.equal(acts,2);
});
test('adapter refusal escalates needs_help, never program completion', async t => {
  const f=fixture(t,{act:()=>({source:'adapter',result:{status:'rejected',code:'not_in_claim'}})});
  await f.product.chat('Build',{correlation_id:corr});
  const receipt=f.events.find(e=>e.kind==='body.receipt');
  assert.equal(JSON.parse(receipt.payload.outcome_json).result.status,'needs_help');
  assert.equal(f.telemetry.find(e=>e.kind==='actor.escalate').data.reason,'needs_help');
});
for (const evidence of [{skipped:[{code:'not_in_claim'}]}, {truncated:true}, {skipped:'invalid'}])
  test('partial/truncated done receipt escalates: '+JSON.stringify(evidence), async t => {
    const f=fixture(t,{program:'clear_area',params:{x:0,y:1,z:0,x2:9,y2:1,z2:0,floor_y:0},
      act:()=>({source:'adapter',result:{status:'done',evidence}})});
    await f.product.chat('Clear everything',{correlation_id:corr});
    assert.equal(f.calls.length,1);
    assert.equal(JSON.parse(f.events.find(e=>e.kind==='body.receipt').payload.outcome_json).result.status,'needs_help');
  });
test('Factory learned recipe runs continuously in the upstream executable runtime', async t => {
  const params = {steps:Array.from({length:20},(_,x)=>({op:'mc.goto',args:{x,y:70,z:0}}))};
  const f=fixture(t,{program:'learned_dance',params});
  await f.product.chat('Perform the learned dance',{correlation_id:corr});
  assert.equal(f.plans(),1); assert.equal(f.calls.length,20);
  assert.equal(f.events.filter(e=>e.kind==='body.receipt').length,1);
  assert.equal(f.telemetry.filter(e=>e.kind==='actor.progress').length,4);
});
