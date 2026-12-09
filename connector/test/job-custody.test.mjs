import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {Connector} from '../index.mjs';
import {JobCustody} from '../reference/job-custody.mjs';
import {endpoint as wireEndpoint,until,bodyId} from './endpoint.mjs';
import {configuration,endpoint,body} from '../../minds/test-support/recovery-endpoint.js';
function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'connector-custody-'));

  const c=configuration('move-block'),ep=endpoint('move-block'),connector=new EventEmitter();
  connector.routes=new Map([[body,{server:'fixture',generation:1}]]);
  let reads=0;
  connector.act=async(op,id,args)=>{reads++;return {source:'adapter',result:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}};};
  const options={connector,root,body,context:()=>({owner:'p_owner',admission:c.admission}),authorize:()=>true,deliver:a=>ep.apply(a),
    readStock:()=>{reads++;return {available:true,inventory:ep.world.held?[structuredClone(ep.world.held)]:[]};}};
  const host=new JobCustody(options);t.after(()=>{host.close();fs.rmSync(root,{recursive:true,force:true});});host.connect();
  return {root,host,connector,c,ep,options,reads:()=>reads};
}
test('owner pause/cancel fence an unresolved grounded model reply, even before any job exists',async t=>{
  for(const control of ['pause','cancel']) {
    const {host,c,ep}=setup(t);let reply;
    const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
    host[control]('p_owner');await host.drain();const before=host.snapshot();
    reply(c.event.payload);assert.deepEqual(await pending,{disposition:'superseded'});
    assert.deepEqual(host.snapshot(),before);assert.equal(ep.mutations.length,0);
  }
});
test('status and stock queries neither admit nor mutate active/paused goal, ledger, epoch, or outbox',async t=>{
  const {host,c,reads}=setup(t);host.admit('p_owner',c.context,c.event.payload);
  for(const control of [null,'pause']) {
    if(control) {host.pause('p_owner');await host.drain();}
    const before=host.snapshot();host.status('p_owner');await host.stock('p_owner');
    assert.deepEqual(host.snapshot(),before);
  }
  assert.equal(reads(),2);assert.throws(()=>host.status('p_stranger'),/owner/);
  await assert.rejects(host.stock('p_stranger'),/owner/);
});
test('owner loss fences pending grounding and requires explicit observed resume',async t=>{
  const {host,c,connector,ep}=setup(t);host.admit('p_owner',c.context,c.event.payload);
  const goal=host.status('p_owner').goal;let reply;
  const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
  const observe=data=>connector.emit('notification',{message:{method:'mc.state',params:{body,data}}});
  observe({...ep.state(),owner:{...ep.state().owner,online:false}});await host.drain();
  assert.equal(host.status('p_owner').status,'interrupted');assert.deepEqual(host.status('p_owner').goal,goal);
  const before=host.snapshot();reply({...c.event.payload,id:'late-after-owner-loss'});
  assert.deepEqual(await pending,{disposition:'superseded'});assert.deepEqual(host.snapshot(),before);
  observe(ep.state());await host.drain();assert.equal(ep.mutations.length,0);
  host.resume('p_owner');await host.drain();observe(ep.state());await host.drain();
  assert.equal(host.status('p_owner').status,'done');assert.equal(ep.mutations.length,2);
});
test('route loss is interrupted, a new generation requires fresh state, old model replies never enqueue',async t=>{
  const {host,c,connector,ep}=setup(t);host.admit('p_owner',c.context,c.event.payload);
  let reply;const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
  connector.routes.delete(body);connector.emit('status',{server:'fixture',state:'backoff'});
  assert.equal(host.snapshot().custody.status,'interrupted');
  connector.routes.set(body,{server:'fixture',generation:2});
  // Paper can publish its initial state before the supervisor binds this host.
  connector.emit('notification',{message:{method:'mc.state',params:{body,data:ep.state()}}});host.connect();
  const count=ep.sent.length;await host.drain();assert.deepEqual(ep.sent.slice(count).map(a=>a.kind),['mc.stop']);
  reply({...c.event.payload,id:'late-job'});assert.deepEqual(await pending,{disposition:'superseded'});
  connector.emit('notification',{message:{method:'mc.state',params:{body,data:ep.state()}}});
  await host.drain();assert.equal(host.snapshot().custody.status,'done');
  assert.equal(ep.mutations.filter(a=>a.kind==='mc.dig').length,1);
});
test('cancelled job remains cancelled after reconnect and cannot emit a hidden recovery mutation',async t=>{
  const {host,c,connector,ep}=setup(t);host.admit('p_owner',c.context,c.event.payload);
  host.cancel('p_owner');await host.drain();
  connector.routes.delete(body);connector.emit('status',{});
  connector.routes.set(body,{server:'fixture',generation:2});host.connect();
  connector.emit('notification',{message:{method:'mc.state',params:{body,data:ep.state()}}});
  await host.drain();assert.equal(host.status('p_owner').status,'cancelled');assert.equal(ep.mutations.length,0);
});
test('Connector final admission blocks superseded sends after a reentrant logger',async t=>{
  const ep=await wireEndpoint(t);let current=true;
  const c=new Connector({servers:[ep.config],log:e=>{if(e.direction==='to_adapter'&&e.message.method==='mc.stop')current=false;}});
  t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  const r=await c.act('mc.stop',bodyId(1),{},{admit:()=>current});
  assert.equal(r.result.code,'authority_revoked');assert.equal(ep.applications.length,0);
});
test('Connector sends an out-of-band stop despite a full ordinary pending slot',async t=>{
  const ep=await wireEndpoint(t,{hold:true}),c=new Connector({servers:[ep.config],maxPending:1});
  t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  c.routes.get(bodyId(1)).capabilities.ops.push('mc.query');
  const task=c.act('mc.query',bodyId(1),{what:'inventory'});await until(()=>ep.applications.length===1);
  const stop=c.act('mc.stop',bodyId(1),{},{safetyStop:true});await until(()=>ep.applications.length===2);
  assert.equal((await c.act('mc.stop',bodyId(1),{},{safetyStop:true})).result.code,'paced','reserved slot is bounded');
  ep.respond(ep.latest,ep.applications[1]);assert.equal((await stop).source,'adapter');
  c.stop();assert.equal((await task).source,'local');
});
for(const limit of ['actions_per_s_body','actions_per_s_connection','protocol'])test(`refused safety stop retires physical route under ${limit}`,async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'rate-custody-'));
  const ep=await wireEndpoint(t,{limits:limit==='protocol'?{}:{[limit]:1}}),connector=new Connector({servers:[ep.config],maxPending:1});
  t.after(()=>connector.stop());connector.start();await until(()=>connector.routes.size===1);
  const id=bodyId(1),config=configuration('come');
  connector.routes.get(id).capabilities.ops.push('mc.goto');
  // The adapter's strict rolling-second admission: freeze its clock within the
  // first second so the immediate reserved stop must be refused. Refusal itself
  // does NOT stop the long-running task; only transport close does (Paper's
  // HelperBodies.closed cancels all runners bound to that session).
  let active=false,closed=false,admitted=0;
  ep.latest.on('close',()=>{active=false;closed=true;});
  ep.respond=(ws,m)=>{
    if(admitted++===0){assert.equal(m.method,'mc.goto');active=true;return;}
    ws.send(JSON.stringify(limit==='protocol'
      ? {jsonrpc:'2.0',id:m.id,error:{code:-32603,message:'internal error'}}
      : {jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'rate_limited',note:'',evidence:{retry_after_ms:1000}}}));
  };
  const host=new JobCustody({connector,root,body:id,context:()=>({owner:'p_owner',admission:config.admission}),authorize:()=>true});
  t.after(()=>{host.close();fs.rmSync(root,{recursive:true,force:true});});
  host.connect();host.admit('p_owner',config.context,config.event.payload);
  const goal=host.status('p_owner').goal;
  connector.emit('notification',{message:{method:'mc.state',params:{body:id,data:endpoint('come').state()}}});
  const draining=host.drain();const rejected=assert.rejects(draining,/route interrupted/);
  await until(()=>active);host.pause('p_owner');await rejected;
  await until(()=>closed);
  assert.equal(active,false);assert.equal(connector.routes.has(id),false);
  assert.equal(host.snapshot().custody.status,'paused');assert.deepEqual(host.snapshot().core.job.params,goal.params);
  assert.deepEqual(ep.applications.map(m=>m.method),['mc.goto','mc.stop']);
  assert.equal(host.snapshot().outbox.length,0,'uncertain stop is not replayed');
  await assert.rejects(host.drain(),/fresh route/);
});
test('stock reads an observed projection without causing adapter result-plus-state notifications',async t=>{
  const ep=await wireEndpoint(t),c=new Connector({servers:[ep.config]});
  let states=0;c.on('notification',({message})=>{if(message.method==='mc.state')states++;});
  ep.respond=(ws,m)=>{
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'queried',note:'',evidence:{what:'inventory',inventory:[]}}}));
    ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{seq:++ws.seq,at:Date.now(),body:bodyId(1),
      data:{pos:{x:0,y:79,z:0},task:null,hp:20,inventory:[],owner:{online:true,away_work:'off'},near:[],scan:[],entities:[]}}}));
  };
  t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  c.routes.get(bodyId(1)).capabilities.ops.push('mc.query');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wire-custody-'));
  // A host may acquire its read projection before admitting any job. During a
  // job, stock only reads that projection: no query or accompanying mc.state.
  const observed=(await c.act('mc.query',bodyId(1),{what:'inventory'})).result;
  await until(()=>states===1);
  const config=configuration('come'),host=new JobCustody({connector:c,root,body:bodyId(1),context:()=>({owner:'p_owner',admission:config.admission}),authorize:()=>true,
    readStock:()=>({available:true,observedAt:100,result:observed})});
  t.after(()=>{host.close();fs.rmSync(root,{recursive:true,force:true});});host.connect();const before=host.snapshot();
  host.admit('p_owner',config.context,config.event.payload);
  const active=host.snapshot();
  assert.equal((await host.stock('p_owner')).result.evidence.what,'inventory');
  assert.deepEqual(host.snapshot(),active);
  assert.equal(before.core.job,null);assert.equal(ep.applications.length,1);assert.equal(ep.applications[0].method,'mc.query');
  assert.equal(states,1,'stock cannot cause a query-associated state to release come');
});

test('stock cannot satisfy reconnect reconciliation, and absent readers fail without dispatch',async t=>{
  const {host,c,connector,options}=setup(t);host.admit('p_owner',c.context,c.event.payload);
  connector.routes.delete(body);connector.emit('status',{});
  connector.routes.set(body,{server:'fixture',generation:2});host.connect();
  const before=host.snapshot();await host.stock('p_owner');assert.deepEqual(host.snapshot(),before);
  const other=new JobCustody({...options,root:path.join(options.root,'no-reader'),readStock:undefined});
  other.connect();const empty=other.snapshot();
  await assert.rejects(other.stock('p_owner'),/observation unavailable/);assert.deepEqual(other.snapshot(),empty);other.close();
});
test('default delivery respects real pacing and reentrant pause/cancel fences wire mutations',async t=>{
  for(const control of [null,'pause','cancel']) {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'reentrant-custody-'));
    const wire=await wireEndpoint(t),connector=new Connector({servers:[wire.config],textSafety:{root:path.join(root,'text'),
      context:()=>({owner:'p_owner',available:true,policy:{data_class:'minor',reply_chars:{minor:120,adult:300},owner_online:true,reply_allowed:true}})}});
    t.after(()=>connector.stop());connector.start();await until(()=>connector.routes.size===1);
    const id=bodyId(1),config=configuration('move-block'),world=endpoint('move-block');
    connector.routes.get(id).capabilities.ops.push('mc.query','mc.dig','mc.place','mc.goto');
    wire.respond=(ws,m)=>{
      const result=world.apply({kind:m.method,body,correlation_id:m.id,payload:m.params.args}).payload;
      result.note='';
      if(m.method==='mc.stop')result.evidence={cancelled:null};
      if(m.method==='mc.reply')result.evidence={shown:m.params.args.text,moderation:'passed'};
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
    };
    let host,digChecks=0;
    host=new JobCustody({connector,root,body:id,context:()=>({owner:'p_owner',admission:config.admission}),
      authorize:a=>{
        // First call is the runtime's pre-delivery guard; second is the SDK's
        // final send admission. Supersede only at the latter boundary.
        if(a.kind==='mc.dig' && ++digChecks===2 && control)host[control]('p_owner');
        return true;
      }});
    t.after(()=>{host.close();fs.rmSync(root,{recursive:true,force:true});});
    host.connect();host.admit('p_owner',config.context,config.event.payload);await host.drain();
    assert.equal(digChecks,2);
    assert.equal(host.status('p_owner').status,control===null?'done':control==='pause'?'paused':'cancelled');
    assert.equal(wire.applications.filter(m=>m.method==='mc.dig').length,control===null?1:0);
    assert.equal(world.mutations.length,control===null?2:0);
    if(control)assert.ok(wire.applications.some(m=>m.method==='mc.stop'));
  }
});

test('same-generation idle rebind fences a model completion from the previous binding',async t=>{
  const {host,c}=setup(t);let reply;
  const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
  host.connect();const before=host.snapshot();reply(c.event.payload);
  assert.deepEqual(await pending,{disposition:'superseded'});assert.deepEqual(host.snapshot(),before);
});

test('body removal is durably terminal even after local delivery already disconnected the runtime',async t=>{
  const {options,c,connector}=setup(t);let allowed=false;
  const host=new JobCustody({...options,root:path.join(options.root,'removed'),authorize:()=>allowed});
  t.after(()=>host.close());host.connect();host.admit('p_owner',c.context,c.event.payload);
  await assert.rejects(host.drain(),/authorization revoked/);
  connector.emit('notification',{message:{method:'body.gone',params:{body,data:{reason:'removed'}}}});
  assert.equal(host.snapshot().recoveryTerminal,true);
  connector.emit('notification',{message:{method:'body.appeared',params:{body,data:{}}}});
  allowed=true;assert.throws(()=>host.connect(),/terminal helper/);
});

test('replacement installed by stop receipt advances custody identity and fences earlier grounding',async t=>{
  const {options,connector}=setup(t),c=configuration('come'),world=endpoint('come');
  const host=new JobCustody({...options,root:path.join(options.root,'replace'),deliver:a=>world.apply(a)});
  host.connect();host.admit('p_owner',c.context,c.event.payload);
  let reply;const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
  const epoch=host.status('p_owner').epoch;
  host.admit('p_owner',c.context,{id:'replacement-wait',kind:'wait',params:{}});await host.drain();
  assert.equal(host.snapshot().core.job.id,'replacement-wait');
  assert.equal(host.snapshot().custody.jobId,'replacement-wait');assert.ok(host.status('p_owner').epoch>epoch);
  const before=host.snapshot();reply({...c.event.payload,id:'late-come'});
  assert.deepEqual(await pending,{disposition:'superseded'});assert.deepEqual(host.snapshot(),before);
  host.close();
});

test('owner lookup rebind after grounding cannot admit an old model result',async t=>{
  const {options,c}=setup(t);let host,armed=false,reply;
  host=new JobCustody({...options,root:path.join(options.root,'lookup'),context:()=>{
    if(armed){armed=false;host.connect();}
    return {owner:'p_owner',admission:c.admission};
  }});
  host.connect();
  const pending=host.admitGrounded('p_owner',()=>new Promise(r=>{reply=r;}),c.context);
  armed=true;reply(c.event.payload);assert.deepEqual(await pending,{disposition:'superseded'});
  assert.equal(host.status('p_owner').goal,null);
  host.close();
});

test('prepared final custody predicate runs after the injected pacing clock',async t=>{
  let current=true,armed=false;
  const wire=await wireEndpoint(t),c=new Connector({servers:[wire.config],now:()=>{
    if(armed)current=false;return performance.now();
  }});
  t.after(()=>c.stop());c.start();await until(()=>c.routes.size===1);
  const r=await c.act('mc.stop',bodyId(1),{},{admit:()=>{armed=true;return ()=>current;}});
  assert.equal(r.result.code,'host_action_superseded');assert.equal(wire.applications.length,0);
});

for(const disposition of ['blocked','done'])test(`${disposition} goal survives unavailable explanatory text without a fabricated receipt`,async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'silent-custody-'));
  const wire=await wireEndpoint(t),connector=new Connector({servers:[wire.config]});
  t.after(()=>connector.stop());connector.start();await until(()=>connector.routes.size===1);
  const id=bodyId(1),config=configuration('move-block'),world=endpoint('move-block');
  connector.routes.get(id).capabilities.ops.push('mc.query','mc.dig','mc.place','mc.goto');
  wire.respond=(ws,m)=>{
    const result=world.apply({kind:m.method,body,correlation_id:m.id,payload:m.params.args}).payload;
    result.note='';if(m.method==='mc.stop')result.evidence={cancelled:null};
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  };
  const host=new JobCustody({connector,root,body:id,
    context:()=>({owner:'p_owner',admission:config.admission}),authorize:()=>true});
  t.after(()=>{host.close();fs.rmSync(root,{recursive:true,force:true});});
  host.connect();host.admit('p_owner',config.context,config.event.payload);
  const goal=host.status('p_owner').goal;
  if(disposition==='blocked') {
    host.pause('p_owner');await host.drain();host.resume('p_owner');await host.drain();
    world.world.held={item:'minecraft:glass',count:1};
    connector.emit('notification',{message:{method:'mc.state',params:{body:id,data:world.state()}}});
  }
  await assert.rejects(host.drain(),/uncertain job delivery: text_suppressed/);
  const state=host.snapshot();
  assert.equal(state.custody.status,disposition);assert.deepEqual(host.status('p_owner').goal,goal);
  if(disposition==='blocked')assert.deepEqual(host.status('p_owner').reason,{code:'reconciliation_required'});
  assert.equal(wire.applications.some(m=>m.method==='mc.reply'),false);
  assert.equal(state.outbox.length,0,'uncertain text is retired, not acknowledged or replayed');
  assert.equal(world.mutations.length,disposition==='done'?2:0);
  await assert.rejects(host.drain(),/fresh authenticated route/);
});
