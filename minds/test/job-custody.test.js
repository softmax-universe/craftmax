import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {CustodiedJobRuntime} from '../memory/custody.js';
import {ObservedJobRuntime} from '../memory/recovery.js';
import {configuration,endpoint,body} from '../test-support/recovery-endpoint.js';
function setup(t,kind='move-block') {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'custody-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const options={authorize:()=>true},rt=new CustodiedJobRuntime(root,body,options),c=configuration(kind),ep=endpoint(kind);
  rt.connect(c.admission);rt.accept({body,...c.context});rt.accept({body,...c.event});
  return {rt,c,ep,root,options};
}
async function settle(rt,c,ep) {
  for(let n=0;n<30;n++) {
    rt.observe(ep.state());await rt.drain(a=>ep.apply(a));
    if(['done','unsupported','blocked'].includes(rt.status().status))return;
  }
  assert.fail('did not settle');
}
test('state acceptance rejects foreign helpers without changing checkpoint or pending reconciliation',async t=>{
  const {rt,c,ep}=setup(t);
  for(const reconnect of [false,true]) {
    if(reconnect){rt.interrupt();rt.connect(c.admission);}
    const before=rt.snapshot(),awaiting=structuredClone(rt.awaitingState);
    const current=fs.readFileSync(path.join(rt.store.directory,'CURRENT'),'utf8');
    assert.throws(()=>rt.accept({kind:'mc.state',body:'b_wrong_helper',payload:ep.state()}),/wrong helper event/);
    assert.deepEqual(rt.snapshot(),before);
    assert.deepEqual(rt.awaitingState,awaiting);
    assert.equal(fs.readFileSync(path.join(rt.store.directory,'CURRENT'),'utf8'),current);
  }
});
test('durable admission, interrupted reopen, fresh-state gate and observed delta prevent duplicate effects',async t=>{
  const {rt,c,ep,root,options}=setup(t);
  let landed;
  await assert.rejects(rt.drain(a=>{
    assert.equal(rt.snapshot().core.job.id,c.event.payload.id,'intent committed before every effect');
    const receipt=ep.apply(a);
    if(a.kind==='mc.dig'){landed=a;throw Error('lost receipt');}
    return receipt;
  }),/lost receipt/);
  assert.ok(landed);assert.equal(rt.status().status,'interrupted');
  const next=new CustodiedJobRuntime(root,body,options);
  assert.equal(next.status().status,'interrupted');next.connect(c.admission);
  await next.drain(a=>{assert.equal(a.kind,'mc.stop','only observation request before fresh state');return ep.apply(a);});
  next.observe({});await next.drain(()=>assert.fail('invalid state is not a witness'));
  await settle(next,c,ep);
  assert.equal(next.status().status,'done');
  assert.equal(ep.mutations.filter(a=>a.kind==='mc.dig').length,1);
  assert.equal(ep.mutations.filter(a=>a.kind==='mc.place').length,1);
  assert.equal(ep.sent.filter(a=>a.correlation_id===landed.correlation_id).length,1);
});
test('pause is independent of unresolved task, retains ledger, survives reopen; resume rechecks inventory/world',async t=>{
  const {rt,c,ep,root,options}=setup(t);let late;
  const draining=rt.drain(a=>{
    if(a.kind==='mc.dig')return new Promise(resolve=>{late=()=>resolve(ep.apply(a));});
    return ep.apply(a);
  });
  for(let n=0;n<100&&!late;n++)await new Promise(r=>setTimeout(r,1));assert.ok(late);
  const ledger=structuredClone(rt.snapshot().core.job.baseline),epoch=rt.status().epoch;
  rt.pause();await draining;
  assert.equal(rt.status().status,'paused');assert.ok(rt.status().epoch>epoch);
  assert.deepEqual(rt.snapshot().core.job.baseline,ledger);
  const before=rt.snapshot();rt.observe(ep.state());assert.deepEqual(rt.snapshot(),before);
  // Delivering an obsolete success may reflect a real effect, but cannot revive
  // scheduling. The next observation, not this callback, accounts for that effect.
  late();await new Promise(r=>setImmediate(r));assert.deepEqual(rt.snapshot(),before);
  rt.interrupt();const next=new CustodiedJobRuntime(root,body,options);next.connect(c.admission);
  assert.equal(next.status().status,'paused');await next.drain(a=>ep.apply(a));next.resume(c.admission);
  const start=ep.sent.length;await next.drain(a=>{
    assert.equal(a.kind,'mc.stop','only an observation-triggering stop before newer state');return ep.apply(a);
  });
  await settle(next,c,ep);
  const actions=ep.sent.slice(start);assert.equal(actions[0].kind,'mc.stop');
  assert.deepEqual(actions.filter(a=>a.kind==='mc.query').slice(0,2).map(a=>a.payload.what),['inventory','nearest_blocks']);
  assert.equal(next.status().status,'done');assert.equal(ep.mutations.filter(a=>a.kind==='mc.dig').length,1);
});
test('cancel is durable, monotonic and terminal for resume; late replies cannot revive goal',async t=>{
  const {rt,c,ep,root,options}=setup(t);const epoch=rt.status().epoch;
  rt.cancel();await rt.drain(a=>ep.apply(a));const saved=rt.snapshot();
  assert.equal(saved.custody.status,'cancelled');assert.ok(saved.custody.epoch>epoch);
  assert.deepEqual(rt.resume(c.admission),saved);
  assert.throws(()=>rt.accept({kind:'llm.reply',body,correlation_id:'late',payload:{reply:{plan:[]}}}),/suspended/);
  const reopened=new CustodiedJobRuntime(root,body,options);
  assert.deepEqual(reopened.snapshot(),saved);
});
test('status reads are byte-for-byte job/outbox isolated for active and paused goals',async t=>{
  const {rt,ep}=setup(t);
  for(const pause of [false,true]) {
    if(pause){rt.pause();await rt.drain(a=>ep.apply(a));}
    const before=rt.snapshot(),current=fs.readFileSync(path.join(rt.store.directory,'CURRENT'),'utf8');
    const view=rt.status();view.goal.params.block='minecraft:gold_block';
    assert.deepEqual(rt.snapshot(),before);
    assert.equal(fs.readFileSync(path.join(rt.store.directory,'CURRENT'),'utf8'),current);
  }
});
test('unaccounted inventory blocks without replacing or dropping the admitted goal',async t=>{
  const {rt,c,ep}=setup(t);rt.pause();await rt.drain(a=>ep.apply(a));rt.resume(c.admission);
  ep.world.held={item:'minecraft:glass',count:1};await settle(rt,c,ep);
  assert.equal(rt.status().status,'blocked');assert.equal(rt.status().reason.code,'reconciliation_required');
  assert.deepEqual(rt.status().goal,{id:c.event.payload.id,kind:c.event.payload.kind,params:c.event.payload.params});
  assert.equal(ep.mutations.length,0);
});

test('blocked reopen retains disposition and explicit resume requests stationary state',async t=>{
  const {rt,c,ep,root,options}=setup(t);rt.pause();await rt.drain(a=>ep.apply(a));rt.resume(c.admission);
  ep.world.held={item:'minecraft:glass',count:1};await settle(rt,c,ep);
  const goal=rt.status().goal;assert.equal(rt.status().status,'blocked');rt.interrupt();
  const next=new CustodiedJobRuntime(root,body,options);next.connect(c.admission);
  await next.drain(a=>ep.apply(a));next.observe(ep.state());
  assert.equal(next.status().status,'blocked');assert.deepEqual(next.status().goal,goal);
  ep.world.held=null;next.resume(c.admission);
  let requested=false;
  await next.drain(a=>{
    const receipt=ep.apply(a);
    if(!requested){assert.equal(a.kind,'mc.stop');requested=true;next.observe(ep.state());}
    return receipt;
  });
  assert.ok(requested);assert.equal(next.status().status,'done');assert.deepEqual(next.status().goal,goal);
});

for(const kind of ['build','haul','mine','collect','come'])test(`${kind}: pause retains admitted parameters and explicit resume reconciles`,async t=>{
  const {rt,c,ep}=setup(t,kind),goal=rt.status().goal;
  rt.pause();await rt.drain(a=>ep.apply(a));assert.deepEqual(rt.status().goal,goal);
  rt.resume(c.admission);await settle(rt,c,ep);assert.equal(rt.status().status,'done');
  assert.deepEqual(rt.status().goal,goal);
});

test('pure custody control transition fences a pending model correlation without discarding ledger',t=>{
  const {rt}=setup(t),before=rt.snapshot();
  before.core.model={correlation_id:'delayed-model'};
  const paused=rt.reduce(before,{kind:'custody.control',body,payload:{status:'paused'}});
  assert.equal(paused.core.model,null);assert.deepEqual(paused.core.job.params,before.core.job.params);
  const after=rt.reduce(paused,{kind:'llm.reply',body,correlation_id:'delayed-model',payload:{reply:{plan:[]}}});
  assert.equal(after.custody.status,'paused');assert.equal(after.outbox.length,0);
  assert.deepEqual(after.core.job,paused.core.job);
  assert.equal(before.core.model.correlation_id,'delayed-model','pure transition leaves input untouched');
});

test('idle pause with lost stop reconnects and resumes before first job',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'idle-custody-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const options={authorize:()=>true},c=configuration('move-block'),ep=endpoint('move-block');
  const rt=new CustodiedJobRuntime(root,body,options);rt.connect(c.admission);
  rt.pause();const oldStop=rt.snapshot().custody.stopId;rt.interrupt();
  const reopened=new CustodiedJobRuntime(root,body,options);reopened.connect(c.admission);
  assert.notEqual(reopened.snapshot().custody.stopId,oldStop);
  await reopened.drain(a=>ep.apply(a));reopened.resume(c.admission);
  assert.equal(reopened.status().status,'idle');
  reopened.accept({body,...c.context});reopened.accept({body,...c.event});
  await settle(reopened,c,ep);assert.equal(reopened.status().status,'done');
  assert.equal(ep.sent.some(a=>a.correlation_id===oldStop),false);
});

test('pause with lost stop receipt reconnects through a fresh barrier rather than stranding resume',async t=>{
  const {rt,c,ep,root,options}=setup(t);
  rt.pause();const oldStop=rt.snapshot().custody.stopId;
  rt.interrupt();const reopened=new CustodiedJobRuntime(root,body,options);
  reopened.connect(c.admission);
  assert.equal(reopened.status().status,'paused');assert.notEqual(reopened.snapshot().custody.stopId,oldStop);
  assert.throws(()=>reopened.resume(c.admission),/stop must be confirmed/);
  await reopened.drain(a=>ep.apply(a));reopened.resume(c.admission);
  await settle(reopened,c,ep);assert.equal(reopened.status().status,'done');
  assert.equal(ep.sent.some(a=>a.correlation_id===oldStop),false);
});

for(const kind of ['build','haul','mine','move-block','collect','come'])test(`${kind}: cancelled goal stays fenced but a distinct new intent can start after confirmed stop`,async t=>{
  const {rt,c,ep,root,options}=setup(t,kind);
  rt.cancel();assert.throws(()=>rt.accept({body,...c.context}),/suspended/);
  await rt.drain(a=>ep.apply(a));
  rt.interrupt();const reopened=new CustodiedJobRuntime(root,body,options);reopened.connect(c.admission);
  await reopened.drain(a=>ep.apply(a));
  assert.equal(reopened.status().status,'cancelled');
  reopened.accept({body,...c.context});reopened.accept({body,...c.event});
  assert.equal(reopened.status().status,'cancelled','consumed job ID cannot revive the cancelled goal');
  reopened.accept({body,...c.context});
  reopened.accept({body,...c.event,payload:{...c.event.payload,id:`new-${kind}`}});
  assert.equal(reopened.status().goal.id,`new-${kind}`);
  await settle(reopened,c,ep);assert.equal(reopened.status().status,'done');
});

test('completed job stays done across reconnect and a distinct fresh instruction can start',async t=>{
  const {rt,c,ep,root,options}=setup(t,'come');await settle(rt,c,ep);
  const goal=rt.status().goal;rt.interrupt();
  const reopened=new CustodiedJobRuntime(root,body,options);reopened.connect(c.admission);
  await reopened.drain(a=>ep.apply(a));reopened.observe(ep.state());
  assert.equal(reopened.status().status,'done');assert.deepEqual(reopened.status().goal,goal);
  reopened.accept({body,...c.context});reopened.accept({body,...c.event,payload:{...c.event.payload,id:'new-come'}});
  await settle(reopened,c,ep);assert.equal(reopened.status().status,'done');assert.equal(reopened.status().goal.id,'new-come');
});

test('blocked material wait cannot be released by a tick without explicit observed resume',async t=>{
  const {rt,c,ep}=setup(t,'build');ep.world.source={};await settle(rt,c,ep);
  assert.equal(rt.status().status,'blocked');const before=rt.snapshot();
  ep.world.source={'minecraft:dirt':20};
  assert.throws(()=>rt.accept({kind:'job.tick',body,payload:{}}),/explicit resume/);
  rt.observe(ep.state());await rt.drain(a=>ep.apply(a));assert.deepEqual(rt.snapshot(),before);
  rt.resume(c.admission);await settle(rt,c,ep);assert.equal(rt.status().status,'done');
});

test('completed legacy observed checkpoint upgrades without losing terminal public disposition',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-custody-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const options={authorize:()=>true},c=configuration('come'),ep=endpoint('come'),legacy=new ObservedJobRuntime(root,body,options);
  legacy.connect(c.admission);legacy.accept({body,...c.context});legacy.accept({body,...c.event});
  for(let n=0;n<5 && legacy.snapshot().core.job.status!=='done';n++) {
    legacy.observe(ep.state());await legacy.drain(a=>ep.apply(a));
  }
  assert.equal(legacy.snapshot().core.job.status,'done');
  const next=new CustodiedJobRuntime(root,body,options);assert.equal(next.status().status,'done');
  next.connect(c.admission);await next.drain(a=>ep.apply(a));next.observe(ep.state());assert.equal(next.status().status,'done');
});

for(const kind of ['build','haul','mine','move-block','collect','come'])test(`${kind}: owner interruption retains a resumable goal`,async t=>{
  const {rt,c,ep}=setup(t,kind),goal=rt.status().goal,epoch=rt.status().epoch;
  rt.observe({...ep.state(),owner:{...ep.state().owner,online:false}});
  await rt.drain(a=>ep.apply(a));
  assert.equal(rt.status().status,'interrupted');assert.ok(rt.status().epoch>epoch);
  assert.deepEqual(rt.status().goal,goal);
  rt.observe(ep.state());await rt.drain(a=>ep.apply(a));
  assert.equal(rt.status().status,'interrupted','owner return alone does not resume work');
  rt.resume(c.admission);await settle(rt,c,ep);
  assert.equal(rt.status().status,'done');assert.deepEqual(rt.status().goal,goal);
});

for(const from of ['build','haul','come'])for(const to of ['build','haul','come']) {
  if(from===to)continue;
  test(`confirmed cancel releases ${from} for fresh ${to} without reviving the old goal`,async t=>{
    const {rt,ep}=setup(t,from),next=configuration(to),nextEp=endpoint(to);
    const old=rt.status().goal;
    rt.cancel();await rt.drain(a=>ep.apply(a));
    rt.accept({body,...next.context});rt.accept({body,...next.event});
    assert.equal(rt.status().goal.id,next.event.payload.id);
    assert.ok(rt.snapshot().core.seenJobs.includes(old.id));
    await settle(rt,next,nextEp);assert.equal(rt.status().status,'done');
  });
}
