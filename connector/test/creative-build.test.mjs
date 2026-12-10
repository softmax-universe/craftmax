import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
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
import {buildRequest} from '../../driver/src/creative-build-job.mjs';
import {createArtifact,validateArtifact} from '../../minds/design/index.js';
import {world,placements,source,body,contextFor} from '../../driver/test-support/creative-build-fixture.mjs';
import {endpoint,until} from './endpoint.mjs';
async function setup(t,{approve, maxRequests=1024,connectionRate=1000}={}) {
  const e=await endpoint(t,{limits:{actions_per_s_body:1000,actions_per_s_connection:connectionRate}}),w=world(),worlds=new Map([[body,w]]);
  const announced=JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message;
  e.announce=(ws,b)=>{const m=structuredClone(announced);m.params.body=b;m.params.seq=++ws.seq;m.params.data.capabilities.ops=[...BUILD_OPS];ws.send(JSON.stringify(m));};
  e.respond=async(ws,m)=>{const r=await worlds.get(m.params.body).deliver({kind:m.method,body:m.params.body,payload:m.params.args});ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r.result}));};
  const root=mkdtempSync(join(tmpdir(),'creative-build-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root,context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',reply_chars:{minor:512,adult:512},owner_online:true,reply_allowed:true}})}});
  const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
  const relay={hello:null,n:0,answers:new Map()};
  wss.on('connection',ws=>{relay.ws=ws;ws.once('message',()=>{ws.send(JSON.stringify({binding:{version:'2',max_message_bytes:1048576}}));ws.on('message',data=>{
    const m=JSON.parse(data);
    if(m.method==='hello'){relay.hello=m.params;ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'build'}}}));}
    else if(!m.method)relay.answers.set(m.id,m);
  });});});
  relay.request=async(method,params,id=randomUUID())=>{relay.answers.delete(id);relay.ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));await until(()=>relay.answers.has(id));return relay.answers.get(id);};
  let consumed=false;
  const buildApproval=approve??(({request})=>{
    if(consumed||request.approval!=='owner-approved'||request.digest!==w.request.digest)return null;
    consumed=true;return {context:contextFor(placements),valid:()=>true};
  });
  const b=new Aide2Bridge({connector:c,platformURL:`http://127.0.0.1:${wss.address().port}`,workspaceId:'build',token:'fixture',buildApproval,maxRequests});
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
test('catalog requires complete per-body capability set + trusted approval port; schemas self-contained',()=>{
  const connector={routes:new Map([[body,{capabilities:{ops:[...BUILD_OPS]}}]])};
  assert.equal(registration(connector).actuators.some(a=>a.name==='mc_build'),false);
  const catalog=registration(connector,undefined,{builds:true}),tool=catalog.actuators.find(a=>a.name==='mc_build');
  assert.ok(tool);assert.match(tool.description,/Local typed build/);assert.ok(catalog.sensors.find(s=>s.name==='mc_build_status'));
  const valid=new Ajv({strict:false}).compile(tool.args);
  assert.equal(valid({body,source,placements,approval:'a'}),true);assert.equal(valid({body,source,placements}),false);
  assert.equal(valid({body,source,placements,design:{},approval:'a'}),false);
  connector.routes.get(body).capabilities.ops.pop();assert.equal(registration(connector,undefined,{builds:true}).actuators.some(a=>a.name==='mc_build'),false);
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
