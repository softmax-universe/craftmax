import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {localBuildApproval,localBuildConsentGuide} from '../build-approval.mjs';
import {CreativeBuilds} from '../../../connector/creative-build.mjs';
import {BUILD_OPS,buildRequest,CreativeBuildJob} from '../../../driver/src/creative-build-job.mjs';
import {world} from '../../../driver/test-support/creative-build-fixture.mjs';
import {registration} from '../../../connector/capability-catalog.mjs';
import {deckControls} from '../controls.mjs';

function fixture(env={CRAFTMAX_AUTO_APPROVE_BUILD:'1'}) {
  const body='h_12345678',owner='p_12345678',route={server:'paper',capabilities:{ops:BUILD_OPS}};
  const connector=Object.assign(new EventEmitter(),{routes:new Map([[body,route]])});
  const metadata={owner:{player:owner,data_class:'adult'},capabilities:{moves:'fly',inventory_stacks:1}};
  const bridge={ready:true,epoch:1,bodies:new Map([[body,metadata]]),states:new Map([[body,{data:{pos:{x:0.5,y:64,z:0},owner:{player:owner,online:true,stop_epoch:'epoch-1',presence_epoch:'presence-1'}}}]])};
  const request=buildRequest({approval:'local-auto',source:{x:0,y:64,z:2},placements:[{x:2,y:64,z:0,block:'minecraft:stone'}]});
  const approve=localBuildApproval({env,body,owner,connector,getBridge:()=>bridge});
  return {body,owner,route,connector,metadata,bridge,request,approve,start:()=>approve({body,request,route})};
}

test('standing consent is exact opt-in; default schema and guide stay strict',()=>{
  for(const value of [undefined,'0','true','yes',1])assert.equal(fixture({CRAFTMAX_AUTO_APPROVE_BUILD:value}).approve,undefined);
  const f=fixture(),strict=registration(f.connector,undefined,{builds:true});
  assert.match(strict.guide,/For survival or public-minor, obtain trusted exact owner approval first/);
  assert.doesNotMatch(strict.guide,/approval:"local-auto"/);
  const local=registration(f.connector,undefined,{builds:true,buildConsentGuide:localBuildConsentGuide});
  const actuator=local.actuators.find(a=>a.name==='mc_build');
  assert.match(local.guide,/approval:"local-auto"/);
  assert.match(actuator.args.properties.approval.description,/local policy marker/);
  assert.deepEqual(actuator.args.allOf.at(-1),{
    if:{properties:{dry:{const:true}},required:['dry']},then:{},else:{required:['approval']},
  }); // Only snapshot-only dry planning may omit the standing-consent marker.
  assert.match(strict.actuators.find(a=>a.name==='mc_build').description,/Survival and public-minor profiles still require exact owner approval/);
});

test('local-auto cannot bypass a tracked preview or public-minor exact approval',async()=>{
  for(const dataClass of ['adult','minor',undefined])for(const preview of [false,true]) {
    const f=fixture();f.metadata.owner.data_class=dataClass;
    let calls=0;
    f.connector.act=async()=>{calls++;throw Error('must not dispatch');};
    const builds=new CreativeBuilds(f.connector,f.approve);
    try {
      if(preview)builds.previewRequested(f.body);
      if(preview||dataClass!=='adult') {
        await assert.rejects(builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'}),{code:'approval_required'});
        assert.equal(calls,0);assert.equal(builds.previewActive(f.body),preview);
        assert.equal(f.connector.listenerCount('notification'),1,'only observations listener remains');
      }
    } finally {builds.close();}
  }
  const f=fixture(),lease=f.start();assert.ok(lease);
  f.metadata.owner.data_class='minor';assert.equal(lease.valid(),false);
  f.metadata.owner.data_class='adult';assert.equal(lease.valid(),false);lease.release();
});

test('local consent rechecks preview custody across awaited approval admission',async()=>{
  const f=fixture();let builds;
  const approve=async input=>{const lease=f.approve(input);builds.previewRequested(f.body);return lease;};
  builds=new CreativeBuilds(f.connector,approve);
  try {
    await assert.rejects(builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'}),{code:'approval_required'});
    assert.equal(builds.previewActive(f.body),true);
  } finally {builds.close();}
});

test('lease pins owner/body/route/session/Stop epoch and never resurrects',()=>{
  for(const mutate of [
    f=>f.bridge.ready=false, f=>f.bridge.epoch++, f=>f.connector.routes.set(f.body,{...f.route}),
    f=>f.metadata.owner.player='p_other', f=>f.bridge.states.get(f.body).data.owner.online=false,
    f=>f.bridge.states.get(f.body).data.owner.player='p_other',
    f=>f.bridge.states.get(f.body).data.owner.stop_epoch='epoch-2',
    f=>f.bridge.states.get(f.body).data.owner.presence_epoch='presence-2',
    f=>f.bridge.bodies.set(f.body,{...f.metadata}),
  ]) {
    const f=fixture(),lease=f.start();assert.equal(lease.valid(),true);
    const saved=structuredClone(f.bridge.states.get(f.body));mutate(f);
    assert.equal(lease.valid(),false);f.bridge.ready=true;f.bridge.states.set(f.body,saved);
    assert.equal(lease.valid(),false);lease.release();assert.equal(f.connector.listenerCount('notification'),0);
  }
  const f=fixture();assert.equal(f.approve({body:'h_other',request:f.request,route:f.route}),null);
  f.request.approval='invented';assert.equal(f.start(),null);
});

test('presence epoch is required and coalesced online notifications permanently revoke consent',()=>{
  for(const presence of [undefined,'',1]) {
    const f=fixture();f.bridge.states.get(f.body).data.owner.presence_epoch=presence;
    assert.equal(f.start(),null);
  }
  const f=fixture(),lease=f.start(),data=structuredClone(f.bridge.states.get(f.body).data);
  data.owner.presence_epoch='presence-2';
  const notice=server=>f.connector.emit('notification',{server,message:{method:'mc.state',params:{body:f.body,data}}});
  notice('foreign');assert.equal(lease.valid(),true);
  // Notify before the bridge snapshot changes: stale online:true must not revive it.
  notice('paper');assert.equal(lease.valid(),false);
  assert.equal(f.bridge.states.get(f.body).data.owner.presence_epoch,'presence-1');
  assert.equal(lease.valid(),false);lease.release();
});

test('material-wait build cannot resume after coalesced owner quit/join and restock',{timeout:2500},async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),w=world(f.request.placements);
  w.stock['minecraft:stone']=0;
  f.connector.servers=new Map([['paper',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]);
  f.connector.options={now:()=>performance.now()};
  f.connector.act=(op,body,args,{admit})=>w.deliver({kind:op,body,payload:args},admit);
  const builds=new CreativeBuilds(f.connector,f.approve);
  try {
    const started=await builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'});
    const status=()=>builds.status({body:f.body,job_id:started.job_id});
    const until=async(predicate)=>{
      const deadline=performance.now()+2500;
      while(!predicate()&&performance.now()<deadline)await new Promise(r=>setImmediate(r));
      assert.ok(predicate(),JSON.stringify(status()));
    };
    await until(()=>status().status==='waiting-material');
    // Paper's presence limiter can coalesce quit+join into only online:true;
    // no body.stopped and no changed stop_epoch accompany this snapshot.
    const data=f.bridge.states.get(f.body).data;
    data.owner.presence_epoch='presence-2';
    f.connector.emit('notification',{server:'paper',message:{method:'mc.state',params:{body:f.body,data}}});
    w.stock['minecraft:stone']=1;
    t.mock.timers.tick(1001);
    await until(()=>status().status==='authority_revoked');
    const result=status();
    assert.equal(result.done,false);assert.equal(result.placed,0);
    assert.equal(w.cells.size,0);
    assert.ok(!w.calls.some(a=>['mc.take','mc.place'].includes(a.kind)));
  } finally {builds.close();}
  assert.equal(f.connector.listenerCount('notification'),0);
});

test('native owner Stop revokes synchronously before state refresh; foreign events do not',()=>{
  const f=fixture(),lease=f.start();
  const notice=(server,body,method)=>f.connector.emit('notification',{server,message:{method,params:{body,data:{}}}});
  notice('foreign',f.body,'body.stopped');notice('paper','h_other','body.stopped');assert.equal(lease.valid(),true);
  notice('paper',f.body,'body.stopped');assert.equal(lease.valid(),false);lease.release();
});

test('opt-in admits a real controller job without preview; disabled has no replacement port',async()=>{
  const f=fixture(),sent=[];
  f.connector.servers=new Map([['paper',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]);
  f.connector.options={now:()=>performance.now()};
  f.connector.act=async(op,body,args,{admit})=>{
    assert.equal(admit(),true);sent.push(op);
    return {source:'adapter',id:'receipt-1',result:{status:'failed',code:'not_in_claim',evidence:{}}};
  };
  const builds=new CreativeBuilds(f.connector,f.approve);
  const result=await builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'});
  assert.equal(typeof result.job_id,'string');
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(sent.includes('mc.query'));assert.ok(!sent.includes('mc.preview'));
  assert.equal(builds.status({body:f.body,job_id:result.job_id}).done,false);
  builds.close();assert.equal(f.connector.listenerCount('notification'),0);
});

test('walking local-auto lease completes a supported ground cell with the real controller',async()=>{
  // Offline protocol fixture only: native support/path/protection remain server checks.
  const f=fixture();
  f.metadata.capabilities={moves:'walk',inventory_stacks:9};
  f.bridge.states.get(f.body).data.pos={x:0,y:64,z:0};
  const placements=[{x:4,y:64,z:0,block:'minecraft:stone'}];
  const request=buildRequest({approval:'local-auto',source:{x:0,y:64,z:2},placements});
  const lease=f.approve({body:f.body,request,route:f.route});
  assert.ok(lease);
  try {
    const w=world(placements);
    const job=new CreativeBuildJob({body:f.body,request,context:lease.context,valid:lease.valid,deliver:w.deliver});
    const result=await job.run();
    assert.equal(result.done,true,JSON.stringify(result));
    assert.equal(result.status,'done');assert.equal(result.placed,1);
    assert.equal(result.refused,0);assert.equal(result.pending,0);
    assert.equal(result.cells[0].outcome,'placed');
    assert.equal(result.cells[0].receipt.op,'mc.place');
    assert.equal(w.cells.get('4,64,0'),'minecraft:stone');
    assert.ok(w.calls.some(a=>a.kind==='mc.take'),'survival source must supply the block');
    const goals=w.calls.filter(a=>a.kind==='mc.goto').map(a=>a.payload);
    assert.ok(goals.length>0,'walking build must navigate, not fail before approach');
    assert.ok(goals.every(p=>p.y===64),'walking approaches remain on the starting ground plane');
    assert.ok(goals.every(p=>!(p.x>3&&p.x<7&&p.z>-1&&p.z<3)),
      'approaches must stay outside the reserved wide-body column');
    assert.ok(!w.calls.some(a=>a.kind==='mc.preview'));
  } finally {lease.release();}
  assert.equal(f.connector.listenerCount('notification'),0);
});

test('creative source-free local build obtains a lease without weakening survival source validation',()=>{
  const f=fixture();f.route.capabilities.creative=true;
  f.request=buildRequest({approval:'local-auto',placements:f.request.placements},f.route.capabilities);
  const lease=f.approve({body:f.body,request:f.request,route:f.route});assert.ok(lease);assert.equal(lease.valid(),true);lease.release();
  assert.throws(()=>buildRequest({approval:'local-auto',placements:f.request.placements},{}),/invalid/);
});

test('held old query after native owner Stop cannot cancel successor work; explicit Stop still can',async()=>{
  const f=fixture(),sent=[];let releaseQuery,successor=false;
  f.connector.servers=new Map([['paper',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]);
  f.connector.options={now:()=>performance.now()};
  f.connector.act=async(op,body,args,{admit})=>{
    if(!admit())return {source:'local',result:{status:'rejected',code:'authority_revoked'}};
    sent.push(op);
    if(op==='mc.query')return new Promise(resolve=>{releaseQuery=()=>resolve({source:'adapter',id:'old-query',result:{status:'cancelled',code:'stopped',evidence:{}}});});
    if(op==='mc.stop'){successor=false;return {source:'adapter',id:'stop',result:{status:'done',code:'stopped',evidence:{cancelled:null}}};}
    throw Error(`unexpected ${op}`);
  };
  const builds=new CreativeBuilds(f.connector,f.approve);
  const old=await builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'});
  await new Promise(resolve=>setImmediate(resolve));assert.ok(releaseQuery);
  f.connector.emit('notification',{server:'paper',message:{method:'body.stopped',params:{body:f.body,data:{reason:'owner_stop',stop_epoch:'epoch-2'}}}});
  // Native owner Stop has finished; ordinary successor work now owns the same
  // body/route. The old query receipt is still held by the transport.
  successor=true;releaseQuery();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,['mc.query']);assert.equal(successor,true);
  const status=builds.status({body:f.body,job_id:old.job_id});
  assert.equal(status.status,'authority_revoked');assert.equal(status.done,false);
  assert.equal(status.placed,0);assert.equal(status.stop_unconfirmed,true);
  const stopped=await builds.stop(f.body);
  assert.equal(stopped.result.code,'stopped');assert.equal(successor,false);
  assert.deepEqual(sent,['mc.query','mc.stop']);
  builds.close();assert.equal(f.connector.listenerCount('notification'),0);
});

test('already-admitted automatic Stop carries native epoch scope across owner Stop and successor',async()=>{
  const f=fixture();let releaseQuery,releaseStop,successor=false;
  f.connector.servers=new Map([['paper',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]);
  f.connector.options={now:()=>performance.now()};
  f.connector.act=async(op,body,args,{admit})=>{
    assert.equal(admit(),true);
    if(op==='mc.query')return new Promise(resolve=>{releaseQuery=()=>resolve({source:'adapter',id:'old-query',result:{status:'failed',code:'not_in_claim',evidence:{}}});});
    assert.equal(op,'mc.stop');
    return new Promise(resolve=>{releaseStop=()=>{
      const stale=args.owner_stop_epoch!==f.bridge.states.get(body).data.owner.stop_epoch;
      if(!args.owner_stop_epoch||!stale)successor=false;
      resolve({source:'adapter',id:'old-stop',result:stale&&args.owner_stop_epoch?{status:'rejected',code:'authority_revoked'}:{status:'done',code:'stopped',evidence:{cancelled:null}}});
    };});
  };
  const builds=new CreativeBuilds(f.connector,f.approve);
  const old=await builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto'});
  await new Promise(resolve=>setImmediate(resolve));releaseQuery();
  await new Promise(resolve=>setImmediate(resolve));assert.ok(releaseStop,'old Stop is admitted before owner Stop');
  f.bridge.states.get(f.body).data.owner.stop_epoch='epoch-2';
  f.connector.emit('notification',{server:'paper',message:{method:'body.stopped',params:{body:f.body,data:{reason:'owner_stop',stop_epoch:'epoch-2'}}}});
  successor=true;releaseStop();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(successor,true,'native scope must reject the already-admitted old Stop');
  assert.equal(builds.status({body:f.body,job_id:old.job_id}).done,false);
  builds.close();
});

test('revoked presence still permits scoped cancellation, never more work',{timeout:2500},async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const deadline of [false,true]) {
    const f=fixture(),sent=[];let releaseQuery,seenQuery,seenStop;
    const queried=new Promise(r=>{seenQuery=r;}),stopped=new Promise(r=>{seenStop=r;});
    f.connector.servers=new Map([['paper',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]);
    f.connector.options={now:()=>performance.now()};
    f.connector.act=async(op,body,args,{admit})=>{
      if(!admit())return {source:'local',result:{status:'rejected',code:'authority_revoked'}};
      sent.push({op,args});
      if(op==='mc.query'){seenQuery();return new Promise(resolve=>{releaseQuery=()=>resolve({source:'adapter',id:'query',result:{status:'failed',code:'not_in_claim',evidence:{}}});});}
      assert.equal(op,'mc.stop');assert.deepEqual(args,{owner_stop_epoch:'epoch-1'});
      seenStop();return {source:'adapter',id:'stop',result:{status:'done',code:'stopped',evidence:{cancelled:null}}};
    };
    const builds=new CreativeBuilds(f.connector,f.approve);
    try {
      const old=await builds.start({body:f.body,source:f.request.source,placements:f.request.placements,approval:'local-auto',deadline_s:1});
      await queried;
      const data=f.bridge.states.get(f.body).data;
      data.owner.online=false;data.owner.presence_epoch='presence-2';
      f.connector.emit('notification',{server:'paper',message:{method:'mc.state',params:{body:f.body,data}}});
      if(!deadline)releaseQuery();else t.mock.timers.tick(1001);
      await stopped;
      releaseQuery();await new Promise(r=>setImmediate(r));
      assert.deepEqual(sent.map(a=>a.op),['mc.query','mc.stop']);
      const status=builds.status({body:f.body,job_id:old.job_id});
      assert.equal(status.done,false);assert.equal(status.placed,0);
      assert.notEqual(status.stop_unconfirmed,true);
    } finally {releaseQuery?.();builds.close();}
  }
});

test('cancellation pins original custody but survives presence revocation',()=>{
  const f=fixture(),lease=f.start();
  f.bridge.states.get(f.body).data.owner.online=false;
  f.bridge.states.get(f.body).data.owner.presence_epoch='presence-2';
  assert.equal(lease.valid(),false);assert.equal(lease.canStop(),true);
  f.bridge.states.get(f.body).data.owner.online=true;
  assert.equal(lease.valid(),false);assert.equal(lease.canStop(),true);
  lease.release();assert.equal(lease.canStop(),false);
  for(const mutate of [
    f=>f.bridge.ready=false,f=>f.bridge.epoch++,f=>f.connector.routes.set(f.body,{...f.route}),
    f=>f.bridge.bodies.set(f.body,{...f.metadata}),f=>f.metadata.owner.player='p_other',
    f=>f.bridge.states.get(f.body).data.owner.player='p_other',
    f=>f.bridge.states.get(f.body).data.owner.stop_epoch='epoch-2',
    f=>f.connector.emit('notification',{server:'paper',message:{method:'body.stopped',params:{body:f.body,data:{}}}}),
  ]) {
    const f=fixture(),lease=f.start();assert.equal(lease.canStop(),true);mutate(f);
    assert.equal(lease.canStop(),false);lease.release();
  }
});

test('Deck direct controls cannot interrupt build except via controller Stop',async()=>{
  const f=fixture();let stops=0;
  f.bridge.builds={active:()=>true,stop:async()=>{stops++;return {source:'adapter',result:{status:'done',code:'stopped'}};}};
  f.connector.act=()=>{throw Error('must use controller Stop');};
  const controls=deckControls({...f,sidecar:{emit(){},error(){}},relay:{}});
  for(const op of ['mc.follow','mc.goto','mc.query'])assert.throws(()=>controls.action(op,{}),/Build is active/);
  assert.equal(controls.action('mc.stop').accepted,true);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(stops,1);
});
