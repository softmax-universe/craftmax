import test from 'node:test';
import assert from 'node:assert/strict';
import {once,EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WebSocketServer} from 'ws';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import {Connector} from '../index.mjs';
import {Aide2Bridge,registration} from '../aide2.mjs';
import {BUILD_OPS} from '../../driver/src/creative-build-job.mjs';
import {CreativeBuilds} from '../creative-build.mjs';
import {preflightBuild,billOfMaterials} from '../../minds/core/build-plan.js';
import {snapshotsFor} from '../../minds/test-support/build-plan.js';
import {BuildObservations} from '../creative-build-context.mjs';
import {buildRequest} from '../../driver/src/creative-build-job.mjs';
import {createArtifact,validateArtifact} from '../../minds/design/index.js';
import {localBuildApproval} from '../../examples/aide-command-deck/build-approval.mjs';
import {watchdogJobRetirement} from '../../examples/aide-command-deck/watchdog-control.mjs';
import {world,placements,source,body,contextFor} from '../../driver/test-support/creative-build-fixture.mjs';
import {endpoint,until} from './endpoint.mjs';
async function setup(t,{approve,buildConsentGuide,nativeApproval=false,maxRequests=1024,connectionRate=1000,creative=false,fabric=false,dataClass='adult'}={}) {
  const e=await endpoint(t,{limits:{actions_per_s_body:1000,actions_per_s_connection:connectionRate}}),w=world(),worlds=new Map([[body,w]]);
  const announced=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
  e.announce=(ws,b)=>{const m=structuredClone(announced);m.params.body=b;m.params.seq=++ws.seq;m.params.data.capabilities.ops=[...BUILD_OPS];
    if(creative){m.params.data.capabilities.creative=true;m.params.data.owner.stop_epoch='epoch-one';}
    m.params.data.owner.data_class=dataClass;
    if(fabric)delete m.params.data.owner.stop_epoch;
    ws.send(JSON.stringify(m));
    if(fabric) {
      const state=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.owner-flight.json',import.meta.url))).message;
      Object.assign(state.params,{body:b,seq:++ws.seq});state.params.data.pos=m.params.data.pos;
      state.params.data.owner.player=m.params.data.owner.player;
      state.params.data.owner.presence_epoch='presence-one';
      Object.assign(state.params.data.owner.snapshot,{presence_epoch:'presence-one',stop_epoch:'epoch-one'});
      ws.send(JSON.stringify(state));
    }
  };
  e.respond=async(ws,m)=>{
    let r;
    if(creative&&m.method==='mc.place') {
      const p=m.params.args;w.cells.set(`${p.x},${p.y},${p.z}`,p.block);
      r={result:{status:'done',code:'placed',note:'',evidence:{changed:[{pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}],held:null}}};
    } else r=await worlds.get(m.params.body).deliver({kind:m.method,body:m.params.body,payload:m.params.args});
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r.result}));};
  const root=mkdtempSync(join(tmpdir(),'creative-build-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',reply_chars:{minor:512,adult:512},owner_online:true,reply_allowed:true}})}});
  const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
  const relay={hello:null,n:0,answers:new Map(),ended:[]};
  wss.on('connection',ws=>{relay.ws=ws;ws.once('message',()=>{ws.send(JSON.stringify({binding:{version:'2',max_message_bytes:1048576}}));ws.on('message',data=>{
    const m=JSON.parse(data);
    if(m.method==='hello'){relay.hello=m.params;ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'build'}}}));}
    else if(m.method==='controller.job.ended'){relay.ended.push(m.params);ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{thread:'build',message_id:m.params.job_id}}));}
    else if(!m.method)relay.answers.set(m.id,m);
  });});});
  relay.request=async(method,params,id=randomUUID())=>{relay.answers.delete(id);relay.ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));await until(()=>relay.answers.has(id));return relay.answers.get(id);};
  let consumed=false;
  const buildApproval=approve??(({request})=>{
    if(consumed||request.approval!=='owner-approved'||request.digest!==w.request.digest)return null;
    consumed=true;return {context:contextFor(placements),valid:()=>true};
  });
  const b=new Aide2Bridge({connector:c,platformURL:`http://127.0.0.1:${wss.address().port}`,workspaceId:'build',token:'fixture',chatOwner:'p_19c2b04d',...(nativeApproval?{}:{buildApproval}),buildConsentGuide,maxRequests});
  t.after(async()=>{b.stop();for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));});b.start();
  await until(()=>b.ready&&relay.hello?.actuators.some(a=>a.name==='mc_build'));
  const start=(extra={},id)=>relay.request('act',{actuator:'mc_build',args:{body,source,placements,approval:'owner-approved',...extra}},id);
  const status=id=>relay.request('pull',{sensor:'mc_build_status',args:{body,job_id:id}});
  return {c,e,w,worlds,b,relay,start,status};
}
test('4096-cell CB-1 artifact crosses the actual AIDE socket within bounded ingress',async t=>{
  const artifact=createArtifact(Array.from({length:4096},(_,i)=>({x:i%64,y:0,z:Math.floor(i/64),block:'minecraft:stone',part:'body'})));
  const design={revision:artifact.revision,origin:{x:0,y:78,z:0},cells:artifact.cells};
  let seen;
  const {relay}=await setup(t,{approve:({request})=>{seen=request;return null;}});
  const args={body,source,design,approval:'owner-approved'};
  assert.ok(Buffer.byteLength(JSON.stringify(args))>65_536);
  const out=await relay.request('act',{actuator:'mc_build',args});
  assert.equal(out.error.data.code,'approval_required');
  assert.equal(seen.placements.length,4096,'admitted to exact artifact validation, not disconnected');
});
test('confirmed Stop retires a held child lane before successor dispatch',async t=>{
  const {start,b,e,relay}=await setup(t,{approve:()=>({context:contextFor(placements),valid:()=>true})});
  const respond=e.respond;let release,held=false;
  e.respond=async(ws,m)=>{
    if(m.method==='mc.query'&&!held){held=true;await new Promise(r=>release=r);}
    return respond(ws,m);
  };
  const old=(await start()).result.result;await until(()=>release);
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.result.code,'stopped');
  const successor=(await start()).result.result;
  assert.notEqual(successor.job_id,old.job_id);
  await until(()=>e.applications.some(a=>a.method==='mc.place'));
  assert.equal(b.builds.status({body,job_id:old.job_id}).done,false);
  release();
});
test('model Stop rejects trusted epochs in flat and nested shapes, including saturated ingress',async t=>{
  const {relay,e,b}=await setup(t,{maxRequests:1});
  // Saturation must not let a scoped model Stop use the emergency reserve.
  b.answered.set('saturated',{result:{}});
  for(const args of [{body,owner_stop_epoch:'stale'},{body,args:{owner_stop_epoch:'stale'}}]) {
    const out=await relay.request('act',{actuator:'mc_stop',args});
    assert.ok(out.error,JSON.stringify(out));
    assert.equal(b.emergency.size,0);
  }
  assert.equal(e.applications.length,0);
  b.answered.clear();
  for(const args of [{body,owner_stop_epoch:'stale'},{body,args:{owner_stop_epoch:'stale'}}]) {
    assert.equal((await relay.request('act',{actuator:'mc_stop',args})).error.data.code,'invalid');
    b.answered.clear();
  }
  assert.equal(e.applications.length,0);
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body}});
  assert.equal(stopped.result.result.result.code,'stopped');
  assert.deepEqual(e.applications.at(-1).params.args,{});
});
test('job-specific activity excludes a stale build after route replacement',async t=>{
  const {start,b,c}=await setup(t,{creative:true,nativeApproval:true});
  const first=(await start({source:undefined,approval:undefined})).result.result;
  assert.equal(b.builds.active(body,first.job_id),true);
  assert.equal(b.builds.active(body,'other'),false);
  b.builds.gone(body);
  const next=(await start({source:undefined,approval:undefined})).result.result;
  assert.ok(next.job_id);
  assert.equal(b.builds.active(body),true);
  assert.equal(b.builds.active(body,first.job_id),false);
  assert.equal(b.builds.active(body,next.job_id),true);
});

test('local consent omission cannot bypass the configured denying owner port',async t=>{
  let approvals=0;
  const {start,e}=await setup(t,{creative:true,buildConsentGuide:'standing consent',approve:()=>{approvals++;return null;}});
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'approval_required');
  assert.equal((await start({source:undefined,approval:'local-auto'})).error.data.code,'approval_required');
  assert.equal(approvals,1);assert.equal(e.applications.length,0);
});
test('local consent marker retains the pinned-owner authorized positive path',async t=>{
  let approve;
  const {start,b,c,e}=await setup(t,{creative:true,buildConsentGuide:'standing consent',approve:a=>approve(a)});
  const owner='p_owner1',route=c.routes.get(body);
  const host={ready:true,epoch:1,bodies:new Map([[body,{owner:{player:owner,data_class:'adult'},capabilities:{moves:'fly',inventory_stacks:1}}]]),
    states:new Map([[body,{data:{pos:{x:0,y:78,z:0},owner:{player:owner,online:true,stop_epoch:'one',presence_epoch:'present'}}}]])};
  approve=localBuildApproval({env:{CRAFTMAX_AUTO_APPROVE_BUILD:'1'},body,owner,connector:c,getBridge:()=>host});
  assert.equal((await start({source:undefined,approval:'fabricated'})).error.data.code,'approval_required');
  assert.equal(e.applications.length,0);
  const response=await start({source:undefined,approval:'local-auto'});
  assert.ok(response.result,JSON.stringify(response));const job=response.result.result;
  await until(()=>!b.builds.active(body));
  assert.equal(b.builds.status({body,job_id:job.job_id}).done,true);
  assert.equal(c.routes.get(body),route);
  assert.equal(e.applications.filter(a=>a.method==='mc.place').length,24);
  assert.equal(e.applications.some(a=>['mc.preview','mc.take','mc.store'].includes(a.method)),false);
});
test('adult creative sandbox builds directly without approval, preview or chest actions',async t=>{
  let approvals=0;
  const {start,status,e,w,b}=await setup(t,{creative:true,approve:()=>{approvals++;throw Error('must not consume approval');}});
  const started=await start({source:undefined,approval:undefined});
  assert.ok(started.result,JSON.stringify(started));const job=started.result.result;
  await until(()=>w.cells.size===24).catch(()=>assert.fail(JSON.stringify({job:b.builds.status({body,job_id:job.job_id}),calls:e.applications.map(a=>[a.method,a.params.args])})));let out;
  for(let n=0;n<100;n++){out=(await status(job.job_id)).result.value;if(out.done)break;await new Promise(r=>setTimeout(r,5));}
  assert.equal(out.done,true);assert.equal(out.placed,24);assert.equal(approvals,0);
  assert.ok(out.cells.every(c=>e.applications.some(a=>a.id===c.receipt.id&&a.method==='mc.place')));
  assert.ok(!e.applications.some(a=>['mc.preview','mc.view_container','mc.take','mc.store'].includes(a.method)));
});
test('Fabric snapshot-only state admits mc_build without preview or approval',async t=>{
  const {start,status,b}=await setup(t,{creative:true,fabric:true,nativeApproval:true});
  const started=await start({source:undefined,approval:undefined});
  assert.ok(started.result,JSON.stringify(started));
  const job=started.result.result;
  await until(()=>!b.builds.active(body));
  assert.equal((await status(job.job_id)).result.value.done,true);
});
for(const mode of ['snapshot','top-level'])test(`Fabric ${mode} owner epochs admit leases and fence rotation/missing/offline ABA`,()=>{
  const connector=new EventEmitter(),route={server:'fabric',capabilities:{creative:true,moves:'fly',inventory_stacks:1}};
  connector.routes=new Map([[body,route]]);
  const observations=new BuildObservations(connector);
  const owner={player:'p_owner1',online:true,presence_epoch:'presence-one'};
  const emit=(method,data)=>connector.emit('notification',{server:'fabric',message:{method,params:{body,data}}});
  const state=(epoch,extra={})=>emit('mc.state',{pos:{x:0,y:64,z:0},owner:{...owner,
    ...(mode==='top-level'?{stop_epoch:epoch}:{snapshot:{stop_epoch:epoch,presence_epoch:'presence-one'}}),...extra}});
  emit('body.appeared',{pos:{x:0,y:64,z:0},capabilities:route.capabilities,owner:{...owner,data_class:'adult'}});
  assert.throws(()=>observations.lease(body,route,{placements}),{code:'context_required'});
  state('epoch-one');
  assert.equal(observations.direct(body,route),true);
  const lease=observations.lease(body,route,{placements});assert.equal(lease.valid(),true);
  state('epoch-one');assert.equal(lease.valid(),true,'same epoch preserves custody');
  state('epoch-two');assert.equal(lease.valid(),false);assert.equal(lease.canStop(),false);
  const rotated=observations.lease(body,route,{placements});assert.equal(rotated.valid(),true);
  state(undefined);assert.equal(rotated.valid(),false);
  assert.throws(()=>observations.lease(body,route,{placements}),{code:'context_required'});
  state('epoch-two');assert.equal(rotated.valid(),false,'missing epoch revokes through ABA');
  const fresh=observations.lease(body,route,{placements});
  emit('mc.state',{pos:{x:0,y:64,z:0},owner:{...owner}});
  assert.equal(fresh.valid(),false,'a previous snapshot cannot supply the current epoch');
  assert.throws(()=>observations.lease(body,route,{placements}),{code:'context_required'});
  state('epoch-two');assert.equal(fresh.valid(),false,'omitted snapshot revokes through ABA');
  const online=observations.lease(body,route,{placements});
  state('epoch-two',{online:false});assert.equal(online.valid(),false);
  assert.throws(()=>observations.lease(body,route,{placements}),{code:'context_required'});
  state('epoch-two');assert.equal(online.valid(),false,'offline/return revokes through ABA');
  state('epoch-two',{stop_epoch:'top-level-wins',snapshot:{stop_epoch:'ignored'}});
  const preferred=observations.lease(body,route,{placements});
  state('epoch-two',{stop_epoch:'top-level-wins',snapshot:{stop_epoch:'changed-ignored'}});
  assert.equal(preferred.valid(),true,'top-level epoch takes precedence');
  observations.close();
});
test('default host advertises direct creative builds without mc.preview capability',async t=>{
  const {start,status,b}=await setup(t,{creative:true,nativeApproval:true});
  const job=(await start({source:undefined,approval:undefined})).result.result;
  await until(()=>!b.builds.active(body));
  assert.equal((await status(job.job_id)).result.value.done,true);
});
test('explicit creative preview approval is consumed and cannot be fabricated',async t=>{
  let approvals=0;
  const {start,e}=await setup(t,{creative:true,approve:()=>{approvals++;return null;}});
  assert.equal((await start({source:undefined,approval:'fabricated'})).error.data.code,'approval_required');
  assert.equal(approvals,1);assert.equal(e.applications.length,0);
});
test('confirmed idle Stop clears explicit preview before a new direct creative build',async t=>{
  const {b,relay,start}=await setup(t,{creative:true});
  b.builds.previewRequested(body);
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.result.code,'stopped');
  assert.ok((await start({source:undefined,approval:undefined})).result);
});
test('delayed explicit Stop receipt cannot clear a successor preview',async t=>{
  const {b,c,start}=await setup(t,{creative:true,approve:()=>null});
  const original=c.act.bind(c);let release;
  c.act=(op,...args)=>op==='mc.stop'?new Promise(resolve=>{release=resolve;}):original(op,...args);
  b.builds.previewRequested(body);
  const stopped=b.builds.stop(body);
  b.builds.previewRequested(body);
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  release({source:'adapter',result:{status:'done',code:'stopped'}});
  await stopped;
  assert.equal(b.builds.previewActive(body),true);
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
});
test('native owner Stop clears idle preview only after its matching state epoch',async t=>{
  const {b,c,start}=await setup(t,{creative:true});
  b.builds.previewRequested(body);
  b.builds.observeStop('body.stopped',{body,data:{reason:'owner_stop',stop_epoch:'epoch-two'}});
  assert.equal(b.builds.previewActive(body),true,'pre-cancellation notification is not confirmation');
  b.builds.observeStop('mc.state',{body,data:{owner:{stop_epoch:'epoch-one'}}});
  assert.equal(b.builds.previewActive(body),true,'stale state cannot clear the fence');
  b.builds.observeStop('mc.state',{body,data:{owner:{stop_epoch:'epoch-two'}}});
  assert.equal(b.builds.previewActive(body),false);
  assert.ok((await start({source:undefined,approval:undefined})).result);
});
test('native owner Stop confirmation cannot clear a successor preview',async t=>{
  const {b}=await setup(t,{creative:true});
  b.builds.previewRequested(body);
  b.builds.observeStop('body.stopped',{body,data:{reason:'owner_stop',stop_epoch:'epoch-two'}});
  b.builds.previewRequested(body);
  b.builds.observeStop('mc.state',{body,data:{owner:{stop_epoch:'epoch-two'}}});
  assert.equal(b.builds.previewActive(body),true);
});
test('refused preview rolls back only its own fence, uncertainty keeps it',async t=>{
  const {b,start}=await setup(t,{creative:true});
  const first=b.builds.previewRequested(body);
  const second=b.builds.previewRequested(body);
  b.builds.previewResult(body,second,{source:'adapter',result:{status:'rejected'}});
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  b.builds.previewResult(body,first,{source:'protocol'});
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  b.builds.previewResult(body,first,{source:'adapter',result:{status:'rejected'}});
  assert.ok((await start({source:undefined,approval:undefined})).result);
});
test('minor creative helper still needs real approval and cannot use direct omission',async t=>{
  let approvals=0;
  const {start,e}=await setup(t,{creative:true,dataClass:'minor',approve:()=>{approvals++;return null;}});
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  assert.equal((await start({source:undefined})).error.data.code,'approval_required');
  assert.equal(approvals,1);assert.equal(e.applications.length,0);
});
test('direct creative build retains native not_in_claim refusal, never treats it as completion',async t=>{
  const {start,e,b}=await setup(t,{creative:true,approve:()=>{throw Error('approval bypass expected');}});
  const respond=e.respond;
  e.respond=(ws,m)=>m.method==='mc.place'
    ?ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'not_in_claim',note:'outside live claim',evidence:{}}}))
    :respond(ws,m);
  const job=(await start({source:undefined,approval:undefined})).result.result;
  await until(()=>!b.builds.active(body));
  const out=b.builds.status({body,job_id:job.job_id});
  assert.equal(out.done,false);assert.equal(out.placed,0);assert.equal(out.refused,1);
  assert.equal(out.cells.find(c=>c.outcome==='failed').receipt.code,'not_in_claim');
  assert.equal(e.applications.filter(a=>a.method==='mc.place').length,1);
});
test('catalog requires complete per-body capability set + trusted approval port; schemas self-contained',()=>{
  const connector={routes:new Map([[body,{capabilities:{ops:[...BUILD_OPS]}}]])};
  assert.equal(registration(connector).actuators.some(a=>a.name==='mc_build'),false);
  const catalog=registration(connector,undefined,{builds:true}),tool=catalog.actuators.find(a=>a.name==='mc_build');
  assert.ok(tool);assert.match(tool.description,/Local typed build/);assert.ok(catalog.sensors.find(s=>s.name==='mc_build_status'));
  const valid=new Ajv({strict:false}).compile(tool.args);
  assert.equal(valid({body,source,placements,approval:'a'}),true);assert.equal(valid({body,source,placements}),true); // Profile-dependent approval is enforced at dispatch.
  assert.equal(valid({body,source,placements,design:{},approval:'a'}),false);
  connector.routes.get(body).capabilities.ops.pop();assert.equal(registration(connector,undefined,{builds:true}).actuators.some(a=>a.name==='mc_build'),false);
});

test('dry composite uses only supplied snapshots: zero mc.* including missing/stale survey/stock and no approval consumption',async t=>{
 let approvals=0;
 const {start,e}=await setup(t,{approve:()=>{approvals++;throw Error('dry must never approve');}});
 const cells=placements,s=snapshotsFor(cells);
 for(const snapshots of [s,{}, {...s,survey:{...s.survey,fresh:false}}, {...s,stock:{...s.stock,fresh:false}}, {...s,stock:undefined}]) {
  const response=await start({dry:true,snapshots,approval:undefined});
  assert.ok(response.result,JSON.stringify(response));const out=response.result.result;
  assert.equal(out.source,'planner');assert.equal(out.dry,true);assert.equal(out.executionAuthority,false);assert.equal(out.reachability,'unavailable');
  assert.deepEqual(out.bill,billOfMaterials(cells,snapshots.survey,snapshots.stock));
  if(!snapshots.survey?.fresh||!snapshots.stock?.fresh)assert.equal(out.status,'draft');
 }
 assert.equal(approvals,0);assert.deepEqual(e.applications,[]);
});
test('source-less creative dry planning stays snapshot-only; survival still requires source',async()=>{
 const connector={routes:new Map([[body,{capabilities:{ops:[...BUILD_OPS],creative:true}}]]),act:()=>{throw Error('dry emitted an action');}};
 const builds=new CreativeBuilds(connector,()=>{throw Error('dry consumed approval');});
 const out=await builds.start({body,placements,dry:true});
 assert.equal(out.binding.source,null);assert.equal(out.status,'draft');
 assert.equal(out.executionAuthority,false);assert.equal(out.bill.stockKnown,false);
 connector.routes.get(body).capabilities.creative=false;
 await assert.rejects(builds.start({body,placements,dry:true}),{code:'invalid'});
 builds.close();
});
test('trusted complete unsupported preflight refuses connector admission with zero adapter actions',async t=>{
 const floating=placements.map(p=>({...p,y:p.y+20}));
 const {start,e}=await setup(t,{approve:({request})=>{
  const current=snapshotsFor(request.placements,{revision:request.digest,origin:request.designOrigin}),report=preflightBuild({source:request.source,placements:request.placements},current);
  return {context:contextFor(floating),preflight:{report,current},valid:()=>true};
 }});
 const response=await start({placements:floating});assert.equal(response.error.data.code,'unsupported_design');assert.deepEqual(e.applications,[]);
});
test('trusted preflight binds raw design origin/revision, not only normalized placement digest',async t=>{
 const design={revision:'design-1',origin:{x:0,y:0,z:0},cells:placements};
 const {start,e}=await setup(t,{approve:({request})=>{
  const current=snapshotsFor(request.placements,{revision:'other-revision',origin:request.designOrigin});
  return {context:contextFor(placements),preflight:{report:preflightBuild({source,placements},current),current},valid:()=>true};
 }});
 const response=await start({placements:undefined,design});assert.equal(response.error.data.code,'preflight_mismatch');assert.deepEqual(e.applications,[]);
 const request=buildRequest({source,design,approval:'a'});assert.deepEqual(request.designOrigin,design.origin);
});

test('equivalent reordered snapshot design keys admit exact approved geometry',async t=>{
 const {start,status,w}=await setup(t,{approve:({request})=>{
  const current=snapshotsFor(request.placements,{revision:request.digest,origin:request.designOrigin});
  const {x,y,z}=current.design.origin;
  current.design={origin:{z,y,x},revision:current.design.revision};
  return {context:contextFor(placements),preflight:{report:preflightBuild({source,placements},current),current},valid:()=>true};
 }});
 const response=await start();assert.ok(response.result,JSON.stringify(response));
 const id=response.result.result.job_id;await until(()=>w.cells.size===24);
 await until(()=>!w.held);assert.equal((await status(id)).result.value.placed,24);
});
test('real AIDE WebSocket starts typed job, polls exact receipt-linked cells, and deduplicates request IDs',async t=>{
  const {start,status,w,e,relay}=await setup(t),id='same-request';
  const first=await start({},id);const r=first.result.result;assert.equal(r.source,'controller');assert.equal(r.done,false);
  assert.deepEqual(await start({approval:'bad'},id),first);
  await until(()=>w.cells.size===24);let out;
  for(let n=0;n<100;n++){out=(await status(r.job_id)).result.value;if(out.done)break;await new Promise(r=>setTimeout(r,5));}
  assert.equal(out.done,true);assert.equal(out.placed,24);assert.equal(out.skipped,0);
  assert.ok(out.cells.every(c=>e.applications.some(a=>a.id===c.receipt.id&&a.method==='mc.place')));
  assert.equal(e.applications.filter(a=>a.method==='mc.place').length,24);
  assert.equal((await start()).error.data.code,'approval_required');
  const wrong=await relay.request('pull',{sensor:'mc_build_status',args:{body:'h_00000002',job_id:r.job_id}});assert.equal(wrong.error.data.code,'not_found');
});
test('CB-1 validated artifact keeps exact revision through AIDE and ordinary receipt-linked acts',async t=>{
  const artifact=validateArtifact(createArtifact(placements.map(p=>({...p,y:0,part:p.block==='minecraft:stone'?'rim':'body'}))));
  const design={revision:artifact.revision,origin:{x:0,y:78,z:0},cells:artifact.cells};
  const approved=buildRequest({source,design,approval:'owner-approved'});
  let consumed=false;
  const {status,w,e,relay}=await setup(t,{approve:({request})=>{
    if(consumed||request.digest!==approved.digest)return null;
    consumed=true;return {context:contextFor(request.placements),valid:()=>true};
  }});
  const envelope={body,source,design,approval:'owner-approved'};
  const tool=relay.hello.actuators.find(a=>a.name==='mc_build');
  assert.equal(new Ajv({strict:false}).compile(tool.args)(envelope),true);
  const first=await relay.request('act',{actuator:'mc_build',args:envelope});
  const r=first.result.result;assert.equal(r.done,false);assert.equal(r.revision,artifact.revision);
  let out;
  for(let n=0;n<300;n++){out=(await status(r.job_id)).result.value;if(out.done)break;await new Promise(r=>setTimeout(r,5));}
  assert.equal(out.done,true);assert.equal(out.digest,approved.digest);assert.equal(out.revision,artifact.revision);
  assert.equal(out.placed,artifact.cells.length);assert.equal(w.held,null);
  assert.ok(out.cells.every(c=>e.applications.some(a=>a.id===c.receipt.id&&a.method==='mc.place')));
  assert.equal(e.applications.some(a=>a.method==='mc.build'),false);
  assert.equal((await relay.request('act',{actuator:'mc_build',args:envelope})).error.data.code,'approval_required');
});
test('cleanup rejection reserves execution slot until native emergency Stop',async t=>{
  const {start,b,relay}=await setup(t,{approve:()=>({context:contextFor(placements),valid:()=>true,release:async()=>{throw Error('uncertain cleanup');}})});
  const r=(await start()).result.result;
  await until(()=>b.builds.status({body,job_id:r.job_id}).status==='cleanup_failed');
  assert.equal(b.builds.active(body),true);assert.equal((await start()).error.data.code,'busy');
  const stop=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stop.result.result.result.code,'stopped');assert.equal(b.builds.active(body),false);
});
test('throwing approval refresh dispatches scoped Stop through real connector',async t=>{
  const lease='12345678-1234-1234-1234-123456789012';
  const {start,b,e}=await setup(t,{approve:()=>({context:contextFor(placements),valid:()=>true,previewLease:lease,refresh:async()=>{throw Error('refresh transport failed');}})});
  const r=(await start()).result.result;
  await until(()=>!b.builds.active(body));
  const out=b.builds.status({body,job_id:r.job_id});assert.equal(out.status,'uncertain');assert.equal(out.done,false);
  assert.deepEqual(e.applications.map(a=>a.method),['mc.stop']);assert.equal(e.applications[0].params.preview_lease,lease);
});
for (const expected of ['done','failed','cancelled','stopped']) {
  test(`build ${expected} waits for physical settlement and cleanup, then emits once`, async t => {
    const cleanup=Promise.withResolvers(), barrier=Promise.withResolvers();
    let cleanupStarted=0, heldStop=false;
    const {start,w,e,relay,b}=await setup(t,{approve:()=>({
      context:contextFor(placements),valid:()=>true,refresh:()=>expected!=='failed',
      release:()=>{cleanupStarted++;return cleanup.promise;}
    })});
    t.after(()=>{cleanup.resolve();barrier.resolve();});
    const respond=e.respond;
    e.respond=async(ws,m)=>{
      if(m.method==='mc.stop'){heldStop=true;await barrier.promise;}
      if(expected==='stopped'&&m.method==='mc.query')return; // Hold the child past owner Stop.
      return respond(ws,m);
    };
    if(expected==='cancelled')w.stock['minecraft:oak_planks']=0;
    const job=(await start()).result.result;
    const stop=()=>relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
    let stopping;
    if(expected==='cancelled') {
      await until(()=>b.builds.status({body,job_id:job.job_id}).status==='waiting-material');
      stopping=stop();
    }
    if(expected==='cancelled'||expected==='failed') {
      await until(()=>heldStop);
      assert.equal(relay.ended.length,0);
      barrier.resolve();
      if(stopping)assert.equal((await stopping).result.result.result.code,'stopped');
    }
    if(expected==='stopped') {
      await until(()=>e.applications.some(m=>m.method==='mc.query'));
      const send=message=>{
        Object.assign(message.params,{body,seq:++e.latest.seq,at:Date.now()});
        e.latest.send(JSON.stringify(message));
      };
      send({jsonrpc:'2.0',method:'body.stopped',params:{data:{reason:'owner_stop',stop_epoch:'owner-stop'}}});
      await until(()=>b.builds.status({body,job_id:job.job_id}).status==='owner_stopped');
      assert.equal(cleanupStarted,0);
      assert.equal(relay.ended.length,0);
      const message=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.json',import.meta.url))).message;
      message.params.data.owner.stop_epoch='owner-stop';
      send(message);
    }
    await until(()=>cleanupStarted===1);
    assert.equal(relay.ended.length,0,'cleanup is still pending');
    cleanup.resolve();
    await until(()=>relay.ended.length===1);
    assert.deepEqual(relay.ended[0],{job_id:job.job_id,kind:'build',status:expected,
      code:({failed:'uncertain',stopped:'owner_stopped'})[expected]??expected});
    barrier.resolve();
    await stop();
    assert.equal(cleanupStarted,1);
    assert.equal(relay.ended.length,1);
  });
}

test('terminal build reports cleanup failure, never successful completion',async t=>{
  const cleanup=Promise.withResolvers();
  const {start,b,relay}=await setup(t,{approve:()=>({context:contextFor(placements),valid:()=>true,release:()=>cleanup.promise})});
  const job=(await start()).result.result;
  await until(()=>b.builds.status({body,job_id:job.job_id}).status==='settling');
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.result.code,'stopped');
  assert.equal(relay.ended.length,0);
  cleanup.reject(Error('cleanup refused'));
  await until(()=>relay.ended.length===1);
  assert.deepEqual(relay.ended[0],{job_id:job.job_id,kind:'build',status:'failed',code:'cleanup_failed'});
});

test('model cannot cancel or consume even when native preview is advertised',async t=>{
  const {c,e,relay}=await setup(t);c.routes.get(body).capabilities.ops.push('mc.preview');
  for(const args of [{op:'cancel'},{op:'consume',approval:'owner-token',digest:'a'.repeat(64)},{op:'check',lease:'12345678-1234-1234-1234-123456789012',digest:'a'.repeat(64)}]) {
    const out=await relay.request('act',{actuator:'mc_preview',args:{body,args}});
    assert.ok(out.error);
  }
  assert.equal(e.applications.length,0);
});
test('bad/missing approval and invalid geometry have zero effects',async t=>{
  const {start,e}=await setup(t,{approve:()=>null});
  assert.equal((await start()).error.data.code,'approval_required');assert.equal(e.applications.length,0);
  assert.equal((await start({placements:[placements[0],placements[0]]})).error.data.code,'invalid');assert.equal(e.applications.length,0);
});
test('active/material-wait jobs exclude unrelated acts; Stop survives saturated replay storage',async t=>{
  const {start,status,w,relay,b,e}=await setup(t,{maxRequests:3});w.stock['minecraft:oak_planks']=0;
  const r=(await start()).result.result;await until(()=>b.builds.status({body,job_id:r.job_id}).status==='waiting-material');
  const busy=await relay.request('act',{actuator:'mc_goto',args:{body,x:0,y:79,z:0}});assert.equal(busy.error.data.code,'busy');
  await status(r.job_id);assert.equal(b.answered.size,3);
  assert.equal((await start()).error.data.code,'busy');
  const stopId='emergency';const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}},stopId);
  assert.equal(stopped.result.result.result.code,'stopped');assert.equal(b.answered.size,3);
  const count=e.applications.length;assert.deepEqual(await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}},stopId),stopped);
  await new Promise(r=>setTimeout(r,30));assert.equal(e.applications.length,count);
  assert.equal(b.builds.status({body,job_id:r.job_id}).done,false);assert.equal(b.builds.status({body,job_id:r.job_id}).status,'cancelled');
});
test('malformed emergency Stop cannot consume a valid body Stop reserve',async t=>{
  const {start,w,relay,b,e}=await setup(t,{maxRequests:1});w.stock['minecraft:oak_planks']=0;
  const r=(await start()).result.result;await until(()=>b.builds.status({body,job_id:r.job_id}).status==='waiting-material');
  for(const args of [null,{body,args:{unexpected:true}},{body:'h_99999999',args:{}}]) {
    assert.ok((await relay.request('act',{actuator:'mc_stop',args})).error);
    assert.equal(b.emergency.size,0);
  }
  const reply=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(reply.result.result.result.code,'stopped');
  assert.equal(e.applications.filter(a=>a.method==='mc.stop').length,1);
});
test('saturated request storage preserves independent immutable Stop IDs for two active bodies',async t=>{
  const {start,w,worlds,relay,b,e,c}=await setup(t,{maxRequests:2,connectionRate:50,approve:()=>({context:contextFor(placements),valid:()=>true})});
  w.stock['minecraft:oak_planks']=0;const other='h_00000002';
  const secondWorld=world();secondWorld.stock['minecraft:oak_planks']=0;worlds.set(other,secondWorld);
  e.announce(e.latest,other);await until(()=>c.routes.has(other)&&b.ready);
  const [firstReply,secondReply]=await Promise.all([start(),start({body:other})]);
  const a=firstReply.result.result,second=secondReply.result.result;
  await until(()=>[a,second].every((job,i)=>b.builds.status({body:i?other:body,job_id:job.job_id}).status==='waiting-material'));
  for(const [i,target] of [body,other].entries()) {
    const params={actuator:'mc_stop',args:{body:target,args:{}}},id=`stop-${i}`;
    const reply=await relay.request('act',params,id);assert.equal(reply.result.result.result.code,'stopped');
    assert.ok(e.applications.some(a=>a.id===reply.result.result.id&&a.method==='mc.stop'&&a.params.body===target));
    assert.deepEqual(await relay.request('act',{...params,args:null},id),reply);
  }

  assert.equal(b.emergency.size,2);assert.equal(b.answered.size,2);
  assert.equal(b.builds.active(body),false);assert.equal(b.builds.active(other),false);
});
test('saturated Stop preserves failed reply IDs but permits bounded fresh recovery attempts',async t=>{
  const {start,w,relay,b,c,e}=await setup(t,{maxRequests:1});w.stock['minecraft:oak_planks']=0;
  const job=(await start()).result.result;await until(()=>b.builds.status({body,job_id:job.job_id}).status==='waiting-material');
  const real=c.act.bind(c);let failures=1;
  c.act=(op,...rest)=>op==='mc.stop'&&failures-->0?Promise.resolve({source:'local',result:{status:'rejected',code:'paced'}}):real(op,...rest);
  const params={actuator:'mc_stop',args:{body,args:{}}};
  const failed=await relay.request('act',params,'failed-stop');assert.equal(failed.result.result.source,'local');
  assert.equal(b.builds.active(body),true);assert.equal(b.builds.status({body,job_id:job.job_id}).stop_unconfirmed,true);
  const recovered=await relay.request('act',params,'fresh-stop');assert.equal(recovered.result.result.result.code,'stopped');
  assert.equal(b.builds.active(body),false);
  const count=e.applications.length;assert.deepEqual(await relay.request('act',params,'failed-stop'),failed);
  assert.deepEqual(await relay.request('act',params,'fresh-stop'),recovered);assert.equal(e.applications.length,count);
});
test('internal material barrier carries exact preview lease while explicit Stop never does',async t=>{
  const lease='12345678-1234-1234-1234-123456789012';
  const {start,w,b,e,relay}=await setup(t,{approve:()=>({previewLease:lease,context:contextFor(placements),valid:()=>true})});
  const deliver=w.deliver;let refused=false;
  w.deliver=async(a,...rest)=>{
    if(a.kind==='mc.take'&&!refused){refused=true;w.stock['minecraft:oak_planks']=0;w.stock['minecraft:stone']=0;
      return {source:'adapter',id:'empty',result:{status:'rejected',code:'no_item',note:'',evidence:{}}};}
    return deliver(a,...rest);
  };
  const r=(await start()).result.result;
  await until(()=>b.builds.status({body,job_id:r.job_id}).status==='waiting-material');
  const internal=e.applications.filter(a=>a.method==='mc.stop');assert.equal(internal.length,1);assert.equal(internal[0].params.preview_lease,lease);
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});assert.equal(stopped.result.result.result.code,'stopped');
  const explicit=e.applications.filter(a=>a.method==='mc.stop').at(-1);assert.equal(explicit.params.preview_lease,undefined);
});
test('epoch-scoped automatic barrier leaves real connector bare Stop reserve available',async t=>{
 const epoch='12345678-1234-1234-1234-123456789012';let refresh=true;
 const {start,e,relay,c}=await setup(t,{approve:()=>({stopArgs:{owner_stop_epoch:epoch},context:contextFor(placements),valid:()=>true,refresh:async()=>{const was=refresh;refresh=false;return was;}})});
 const respond=e.respond;let release;const received=[];
 e.respond=async(ws,m)=>{
  received.push(m);
  if(m.method==='mc.stop'&&m.params.args.owner_stop_epoch){await new Promise(r=>release=r);ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'',evidence:{}}}));return;}
  return respond(ws,m);
 };
 await start();await until(()=>release);
 const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
 assert.equal(stopped.result.result.result.code,'stopped');
 const stops=received.filter(m=>m.method==='mc.stop');assert.equal(stops.length,2);
 assert.equal(stops[0].params.args.owner_stop_epoch,epoch);assert.deepEqual(stops[1].params.args,{});
 const extra=await c.act('mc.stop',body,{owner_stop_epoch:epoch},{safetyStop:true});assert.equal(extra.result.code,'paced');
 const route=c.routes.get(body);release();await until(()=>c.servers.get(route.server).pending.size===0);
 assert.equal(c.routes.get(body),route,'revoked old epoch scope must not disconnect successor route');
});

test('real connector reserves bare emergency Stop even while automatic scoped receipt is held',async t=>{
 const lease='12345678-1234-1234-1234-123456789012';let refresh=true;
 const {start,b,e,relay,c}=await setup(t,{approve:()=>({previewLease:lease,context:contextFor(placements),valid:()=>true,refresh:async()=>{const was=refresh;refresh=false;return was;}})});
 const respond=e.respond;let release,releaseBare;const received=[];
 e.respond=async(ws,m)=>{
  received.push(m);
  if(m.method==='mc.stop') {
   if(m.params.preview_lease){await new Promise(r=>release=r);}
   else {await new Promise(r=>releaseBare=r);}
  }
  return respond(ws,m);
 };
 const job=(await start()).result.result;await until(()=>release);
 const stopping=relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
 await until(()=>releaseBare);
 const stops=received.filter(m=>m.method==='mc.stop');assert.equal(stops.length,2);
 assert.equal(stops[0].params.preview_lease,lease);assert.equal(stops[1].params.preview_lease,undefined);
 const duplicate=await c.act('mc.stop',body,{}, {safetyStop:true});assert.equal(duplicate.source,'local');assert.equal(duplicate.result.code,'paced');
 const extraScope=await c.act('mc.stop',body,{}, {safetyStop:true,previewLease:lease});assert.equal(extraScope.result.code,'paced');
 assert.equal(received.filter(m=>m.method==='mc.stop').length,2,'reserve is bounded, not unlimited bypass');
 releaseBare();assert.equal((await stopping).result.result.result.code,'stopped');
 assert.equal(b.builds.active(body),false);assert.equal(b.builds.status({body,job_id:job.job_id}).done,false);
 release();
});

test('settling cleanup never swallows or delays the native explicit Stop receipt',async t=>{
  let finish;const cleanup=new Promise(r=>finish=r);
  const {start,b,e,relay}=await setup(t,{approve:()=>({context:contextFor(placements),valid:()=>true,release:()=>cleanup})});
  const job=(await start()).result.result;
  await until(()=>b.builds.status({body,job_id:job.job_id}).status==='settling');
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.result.code,'stopped');
  assert.ok(e.applications.some(a=>a.method==='mc.stop'));
  assert.equal(b.builds.active(body),false);finish();
});
test('replacement retires refused scoped Stop custody but retains history and current-route emergency Stop',async t=>{
  let approvals=0;
  const lease='12345678-1234-1234-1234-123456789012';
  const {start,status,w,b,e,c,relay}=await setup(t,{approve:()=>{
    const first=++approvals===1;
    return {previewLease:first?lease:'22345678-1234-1234-1234-123456789012',context:contextFor(placements),valid:()=>true,refresh:async()=>!first};
  }});
  const respond=e.respond;
  e.respond=async(ws,m)=>{
    if(m.method==='mc.stop'&&m.params.preview_lease===lease) {
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'retired lease',evidence:{}}}));return;
    }
    return respond(ws,m);
  };
  const old=(await start()).result.result;
  await until(()=>b.builds.status({body,job_id:old.job_id}).stop_unconfirmed&&e.applications.some(a=>a.method==='mc.stop'));
  assert.equal(b.builds.active(body),true,'unconfirmed Stop still fences its original live route');
  const previous=c.routes.get(body);
  e.announce(e.latest,body);
  await until(()=>c.routes.has(body)&&c.routes.get(body)!==previous);
  assert.equal(b.builds.active(body),false,'retired route cannot reserve the replacement body');
  const retained=(await status(old.job_id)).result.value;
  assert.equal(retained.done,false);assert.equal(retained.stop_unconfirmed,true,'history never fabricates a confirmed Stop');
  const before=e.applications.filter(a=>a.method==='mc.stop').length;
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.source,'adapter');assert.equal(stopped.result.result.result.code,'stopped');
  assert.equal(e.applications.filter(a=>a.method==='mc.stop').length,before+1);
  assert.equal(e.applications.at(-1).params.preview_lease,undefined);
  assert.equal(b.builds.status({body,job_id:old.job_id}).stop_unconfirmed,true);
  w.stock['minecraft:oak_planks']=0;
  const successor=(await start()).result.result;assert.notEqual(successor.job_id,old.job_id);
  await until(()=>b.builds.status({body,job_id:successor.job_id}).status==='waiting-material');
  assert.equal(b.builds.active(body),true);
});
test('current-route non-authority scoped Stop refusal still retires the transport',async t=>{
  const {e,c}=await setup(t);
  e.respond=async(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'busy',note:'current lease refusal',evidence:{}}}));
  const out=await c.act('mc.stop',body,{}, {safetyStop:true,previewLease:'12345678-1234-1234-1234-123456789012'});
  assert.equal(out.source,'adapter');assert.equal(out.result.code,'busy');
  assert.equal(c.routes.has(body),false,'non-authority refusal is not proof of native quiescence');
});
test('bare emergency Stop authority refusal still retires the transport',async t=>{
  const {e,c}=await setup(t);
  e.respond=async(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'bare refusal',evidence:{}}}));
  const out=await c.act('mc.stop',body,{}, {safetyStop:true});
  assert.equal(out.source,'adapter');assert.equal(out.result.code,'authority_revoked');
  assert.equal(c.routes.has(body),false,'bare Stop retains transport safety fence');
});
test('revoked automatic Stop preserves successor preview custody on the unchanged route',async t=>{
  let release,scopedOutcome;
  const lease='12345678-1234-1234-1234-123456789012';
  const {start,b,e,c,relay}=await setup(t,{approve:()=>({previewLease:lease,context:contextFor(placements),valid:()=>true,refresh:async()=>false})});
  const act=c.act.bind(c),respond=e.respond;
  c.act=async(op,target,args,options)=>{
    const out=await act(op,target,args,options);
    if(op==='mc.stop'&&options?.previewLease===lease)scopedOutcome=out;
    return out;
  };
  e.respond=async(ws,m)=>{
    if(m.method==='mc.stop'&&m.params.preview_lease===lease){
      await new Promise(r=>release=r);
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'old preview custody replaced',evidence:{}}}));return;
    }
    return respond(ws,m);
  };
  const old=(await start()).result.result;await until(()=>release);
  const current=c.routes.get(body),socket=e.latest;
  // Native preview replacement does not emit body.appeared. The transport and
  // route stay identical while the old lease loses authority over the new ghost.
  release();await until(()=>scopedOutcome);
  assert.equal(scopedOutcome.source,'adapter');assert.equal(scopedOutcome.result.code,'authority_revoked');
  assert.equal(c.routes.get(body),current,'revoked lease has no authority to retire this route');
  assert.equal(e.latest,socket,'successor ghost survives without reconnect');
  assert.equal(b.builds.status({body,job_id:old.job_id}).stop_unconfirmed,true);
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.source,'adapter');assert.equal(stopped.result.result.result.code,'stopped');
});
test('late retired scoped Stop refusal cannot disconnect same-socket successor work',async t=>{
  let approvals=0,release,scopedOutcome;
  const lease='12345678-1234-1234-1234-123456789012';
  const {start,w,b,e,c,relay}=await setup(t,{approve:()=>{
    const first=++approvals===1;
    return {previewLease:first?lease:'22345678-1234-1234-1234-123456789012',context:contextFor(placements),valid:()=>true,refresh:async()=>!first};
  }});
  const act=c.act.bind(c),respond=e.respond;
  c.act=async(op,target,args,options)=>{
    const out=await act(op,target,args,options);
    if(op==='mc.stop'&&options?.previewLease===lease)scopedOutcome=out;
    return out;
  };
  e.respond=async(ws,m)=>{
    if(m.method==='mc.stop'&&m.params.preview_lease===lease) {
      await new Promise(r=>release=r);
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'old lease',evidence:{}}}));return;
    }
    return respond(ws,m);
  };
  const old=(await start()).result.result;await until(()=>release);
  const previous=c.routes.get(body),socket=e.latest;
  e.announce(socket,body);await until(()=>c.routes.has(body)&&c.routes.get(body)!==previous);
  const current=c.routes.get(body);w.stock['minecraft:oak_planks']=0;
  const successor=(await start()).result.result;assert.notEqual(successor.job_id,old.job_id);
  await until(()=>b.builds.status({body,job_id:successor.job_id}).status==='waiting-material');
  release();await until(()=>scopedOutcome);
  assert.equal(scopedOutcome.source,'adapter');assert.equal(scopedOutcome.result.code,'authority_revoked');
  assert.equal(c.routes.get(body),current,'old refusal cannot tear down the new route');
  assert.equal(e.latest,socket,'no reconnect manufactured successor safety');
  assert.equal(b.builds.active(body),true);
  assert.equal(b.builds.status({body,job_id:old.job_id}).stop_unconfirmed,true);
  const stopped=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(stopped.result.result.source,'adapter');assert.equal(stopped.result.result.result.code,'stopped');
  assert.equal(b.builds.active(body),false);
});
test('route replacement invalidates approval lease and no pending continuation crosses generations',async t=>{
  const {start,w,b,e,c}=await setup(t);w.stock['minecraft:oak_planks']=0;
  const r=(await start()).result.result;await until(()=>b.builds.status({body,job_id:r.job_id}).status==='waiting-material');
  e.announce(e.latest,body);await until(()=>b.builds.status({body,job_id:r.job_id}).status==='disconnected');
  const before=e.applications.length;w.stock['minecraft:oak_planks']=12;await new Promise(r=>setTimeout(r,1100));assert.equal(e.applications.length,before);assert.equal(c.routes.size,1);
});
test('native owner Stop fences late unscoped build cleanup at the real Connector wire boundary',async t=>{
  let approve,held,successor=false,barrier,queryReturned=false;
  const {start,b,e,c}=await setup(t,{approve:args=>approve(args)});
  const route=c.routes.get(body),owner='p_owner1';
  const metadata={owner:{player:owner,data_class:'adult'},capabilities:{moves:'fly',inventory_stacks:1}};
  const bridge={ready:true,epoch:1,bodies:new Map([[body,metadata]]),states:new Map([[body,{data:{pos:{x:0,y:78,z:0},owner:{player:owner,online:true,stop_epoch:'before',presence_epoch:'present'}}}]])};
  approve=localBuildApproval({env:{CRAFTMAX_AUTO_APPROVE_BUILD:'1'},body,owner,connector:c,getBridge:()=>bridge});
  const act=c.act.bind(c),respond=e.respond;
  c.act=async(op,target,args,options)=>{
    const out=await act(op,target,args,options);
    if(op==='mc.stop')barrier=out;
    if(op==='mc.query')queryReturned=true;
    return out;
  };
  e.respond=(ws,m)=>{
    if(m.method==='mc.query'){held=()=>respond(ws,m);return;}
    if(m.method==='mc.goto')successor=true;
    if(m.method==='mc.stop')successor=false;
    return respond(ws,m);
  };
  const old=(await start({approval:'local-auto'})).result.result;await until(()=>held);
  const notice=once(c,'notification');
  e.latest.send(JSON.stringify({jsonrpc:'2.0',method:'body.stopped',params:{body,seq:++e.latest.seq,at:Date.now(),data:{reason:'owner_stop',stop_epoch:randomUUID()}}}));
  assert.equal((await notice)[0].message.method,'body.stopped');
  const server=c.servers.get(route.server);
  await until(()=>c.options.now()>=Math.max(server.lastSend+server.connectionGap,server.bodyNext.get(body)??0));
  const moved=await c.act('mc.goto',body,{x:0,y:79,z:0});assert.equal(moved.source,'adapter',JSON.stringify(moved));assert.equal(successor,true);
  held();await until(()=>queryReturned);
  // Current main consumes native owner Stop without scheduling redundant
  // cleanup. Drain the late query continuation before checking no Stop escaped.
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(barrier,undefined);
  assert.equal(b.builds.status({body,job_id:old.job_id}).status,'owner_stopped');
  assert.equal(successor,true);assert.equal(c.routes.get(body),route);
  assert.equal(e.applications.filter(m=>m.method==='mc.stop').length,0);
  assert.equal(b.builds.status({body,job_id:old.job_id}).done,false);
  const stopped=await b.builds.stop(body);assert.equal(stopped.result.code,'stopped');assert.equal(successor,false);
  assert.equal(e.applications.filter(m=>m.method==='mc.stop').length,1);
});
test('creative direct build works with only its actual child operations',async t=>{
  const {start,b,c,e}=await setup(t,{creative:true,nativeApproval:true});
  c.routes.get(body).capabilities.ops=c.routes.get(body).capabilities.ops.filter(op=>!['mc.view_container','mc.take','mc.store'].includes(op));
  const response=await start({source:undefined,approval:undefined});
  assert.ok(response.result,JSON.stringify(response));const job=response.result.result;
  await until(()=>!b.builds.active(body));
  assert.equal(b.builds.status({body,job_id:job.job_id}).done,true);
  assert.equal(e.applications.some(a=>['mc.view_container','mc.take','mc.store'].includes(a.method)),false);
});
test('requested ghost preview cannot be bypassed by omitting approval',async t=>{
  let approvals=0;
  const {start,b,e}=await setup(t,{creative:true,approve:()=>{approvals++;return null;}});
  b.builds.previewRequested(body);
  assert.equal((await start({source:undefined,approval:undefined})).error.data.code,'invalid');
  assert.equal((await start({source:undefined,approval:'fabricated'})).error.data.code,'approval_required');
  assert.equal(approvals,1);assert.equal(e.applications.length,0);

});
test('standing consent permits approval-free snapshot dry run but not execution',async t=>{
 const {relay,e}=await setup(t,{buildConsentGuide:'Standing consent requires local-auto marker.'});
 const args={body,source,placements,dry:true};
 const c=new Ajv({strict:false}).compile(relay.hello.actuators.find(a=>a.name==='mc_build').args);
 assert.equal(c(args),true,JSON.stringify(c.errors));
 assert.equal(c({...args,dry:false}),false);
 const out=await relay.request('act',{actuator:'mc_build',args});
 assert.ok(out.result,JSON.stringify(out));assert.equal(e.applications.length,0);
 assert.equal((await relay.request('act',{actuator:'mc_build',args:{...args,dry:false}})).error.data.code,'approval_required');
 assert.equal(e.applications.length,0);
});

for(const scope of ['epoch','preview','direct'])test(`watchdog retries the original build ${scope} Stop and leaves the successor alone`,async t=>{
  const scopeId='12345678-1234-1234-1234-123456789012';
  const lease=scope==='preview'?{previewLease:scopeId}:{stopArgs:{owner_stop_epoch:scopeId}};
  const {start,b,e,relay}=await setup(t,{creative:scope==='direct',
    approve:()=>({...lease,context:contextFor(placements),valid:()=>true})});
  const respond=e.respond;let stopCount=0;
  const queries=[];
  e.respond=async(ws,m)=>{
    if(m.method==='mc.query')await new Promise(resolve=>queries.push(resolve));
    if(m.method==='mc.stop'&&++stopCount===1){
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'',evidence:{}}}));
      return;
    }
    return respond(ws,m);
  };
  t.after(()=>queries.forEach(resolve=>resolve()));
  const admit=async()=>scope==='direct'
    ?(await relay.request('act',{actuator:'mc_build',args:{body,placements}})).result.result
    :(await start()).result.result;
  const job=await admit();await until(()=>queries.length===1);
  const retire=watchdogJobRetirement(b,body), jobs=[{controller:'builds',id:job.job_id}];
  await assert.rejects(retire(jobs),/not acknowledged/);
  assert.equal(b.builds.status({body,job_id:job.job_id}).stop_unconfirmed,true);
  await retire(jobs);
  const successor=await admit();await until(()=>queries.length===2);
  await retire(jobs);
  assert.equal(b.builds.active(body,successor.job_id),true);
  const stops=()=>e.applications.filter(m=>m.method==='mc.stop').map(m=>m.params);
  assert.equal(stops().length,2);
  for(const params of stops()){
    assert.deepEqual(params.args,scope==='preview'?{}:{owner_stop_epoch:scope==='direct'?'epoch-one':scopeId});
    assert.equal(params.preview_lease,scope==='preview'?scopeId:undefined);
  }
  const emergency=await relay.request('act',{actuator:'mc_stop',args:{body,args:{}}});
  assert.equal(emergency.result.result.result.code,'stopped');
  assert.deepEqual(stops().at(-1).args,{});
  assert.equal(stops().at(-1).preview_lease,undefined);
});

test('a delayed watchdog Stop keeps the old build epoch after native owner Stop and successor admission',async t=>{
  const oldEpoch=randomUUID(),nextEpoch=randomUUID();
  let currentEpoch=oldEpoch;
  const {start,b,c,e}=await setup(t,{approve:()=>({
    stopArgs:{owner_stop_epoch:currentEpoch},context:contextFor(placements),valid:()=>true,
  })});
  const respond=e.respond;
  const queries=[];let deliverStop,successorStopped=false;
  e.respond=async(ws,m)=>{
    if(m.method==='mc.query')await new Promise(resolve=>queries.push(resolve));
    if(m.method==='mc.stop'){
      await new Promise(resolve=>deliverStop=resolve);
      if(m.params.args.owner_stop_epoch!==undefined && m.params.args.owner_stop_epoch!==currentEpoch){
        ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'authority_revoked',note:'',evidence:{}}}));
        return;
      }
      successorStopped=true;
    }
    return respond(ws,m);
  };
  t.after(()=>{deliverStop?.();queries.forEach(resolve=>resolve());});
  const old=(await start()).result.result;
  await until(()=>queries.length===1);
  const retire=watchdogJobRetirement(b,body),jobs=[{controller:'builds',id:old.job_id}];
  const retirement=assert.rejects(retire(jobs),/not acknowledged/);
  await until(()=>deliverStop);
  currentEpoch=nextEpoch;
  b.builds.observeStop('body.stopped',{body,data:{reason:'owner_stop',stop_epoch:nextEpoch}});
  b.builds.observeStop('mc.state',{body,data:{owner:{stop_epoch:nextEpoch}}});
  const route=c.routes.get(body);
  const successor=(await start()).result.result;
  await until(()=>queries.length===2);
  deliverStop();
  await retirement;
  await retire(jobs);
  assert.equal(successorStopped,false);
  assert.equal(c.routes.get(body),route);
  assert.equal(b.builds.active(body,successor.job_id),true);
  assert.deepEqual(e.applications.filter(m=>m.method==='mc.stop').map(m=>m.params.args),[{owner_stop_epoch:oldEpoch}]);
});
