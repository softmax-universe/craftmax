import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {spatialTarget} from '../spatial-target.mjs';

const body='h_a', epoch='stop-1';
const bbox={min:{x:1,y:64,z:2},max:{x:3,y:65,z:2}};
const draft=(extra={})=>({id:'pv1',digest:'d'.repeat(64),revision:'r1',state:'draft',count:2,
  bbox,owner_stop_epoch:epoch,expires_at:Date.now()+3_000,...extra});
const tuple={decision:'clear',body,preview_id:'pv1',digest:'d'.repeat(64),owner_stop_epoch:epoch};
const receipt=(evidence={})=>({id:'w',source:'adapter',result:{status:'done',code:'previewed',note:'',evidence}});
function state(s, stop=epoch, claim) {
  s.emit('state.update',{status:{body},state:{body,data:{claim,owner:{player:'p_o',online:true,stop_epoch:stop}}}});
}
function show(s,p=draft()) {
  s.emit('trace.action',{phase:'result',id:'w',body,op:'mc.preview',args:{op:'status'},receipt:receipt({preview:p})});
}

test('preview uses Paper expiry and full bounds rather than the current page or observation time',()=>{
  const s=new Sidecar(), frames=[];
  s.clients.add({writableLength:0,write:frame=>{frames.push(frame);return true;},once(){},end(){}});
  state(s);
  const p=draft({cells:[{x:1,y:64,z:2,block:'minecraft:stone'}]});
  show(s,p);
  assert.deepEqual(s.snapshot().build_plan.spatial.preview,{body,preview_id:p.id,digest:p.digest,
    state:p.state,revision:p.revision,expires_at:p.expires_at,bbox,owner_stop_epoch:epoch,count:2});
  assert.ok(frames.some(frame=>frame.includes('event: spatial.update') && frame.includes('pv1')));
});

test('Flightdeck has no approve path and only the exact live draft dispatches Clear',async()=>{
  const s=new Sidecar(), sent=[];
  const run=async r=>{sent.push(r);};
  state(s);
  show(s);
  for(const patch of [{digest:'0'.repeat(64)},{preview_id:'pv0'},{owner_stop_epoch:'stop-0'},
    {owner_stop_epoch:undefined},{body:'h_b'},{decision:'nope'}])
    await assert.rejects(s.decidePreview({...tuple,...patch},run));
  await assert.rejects(s.decidePreview({...tuple,decision:'approve'},run),/Invalid preview decision/);
  for(const patch of [{state:'confirmed'},{state:'leased'},{expires_at:Date.now()-1},
    {owner_stop_epoch:undefined,expires_at:undefined}]) {
    show(s,draft(patch));
    await assert.rejects(s.decidePreview(tuple,run),/Stale/);
  }
  state(s,'stop-2');
  assert.equal(s.spatialFor(body).preview.owner_stop_epoch,null,'legacy custody stays unknown');
  show(s);
  await assert.rejects(s.decidePreview(tuple,run),/Stale/);
  state(s);
  show(s);
  assert.equal((await s.decidePreview(tuple,run)).accepted,true);
  assert.deepEqual(sent,[tuple]);
  assert.equal(s.spatialFor(body).preview,null);
});

test('late Clear receipt preserves a successor and a Stop epoch change retires the ghost',async()=>{
  const s=new Sidecar();
  state(s);
  show(s);
  const dispatch=Promise.withResolvers();
  const clear=s.decidePreview(tuple,()=>dispatch.promise);
  show(s,draft({id:'pv2'}));
  s.emit('trace.action',{phase:'result',id:'c',body,op:'mc.preview',args:{op:'cancel',...tuple},receipt:receipt({preview:{state:'cancelled'}})});
  dispatch.resolve();
  await clear;
  assert.equal(s.spatialFor(body).preview.preview_id,'pv2');
  state(s,'stop-2');
  assert.equal(s.spatialFor(body).preview,null);
});

test('floor datum uses the active clear box and retires only on its matching settlement',()=>{
  const s=new Sidecar();
  state(s,epoch,bbox);
  const args={x:3,y:65,z:2,x2:1,y2:64,z2:2,floor_y:63};
  const action={id:'clear',body,op:'mc.clear_area',args};
  s.emit('trace.action',{phase:'dispatch-attempt',...action});
  assert.deepEqual(s.spatialFor(body),{preview:null,claim:bbox,floor_y:63,floor_bounds:bbox});
  state(s,epoch,null);
  assert.equal(s.spatialFor(body).claim,null);
  s.emit('trace.action',{phase:'result',...action,id:'previous',source:'local'});
  assert.equal(s.spatialFor(body).floor_y,63);
  s.emit('trace.action',{phase:'result',...action,source:'local',status:'rejected'});
  assert.deepEqual(s.spatialFor(body),{preview:null,claim:null,floor_y:null,floor_bounds:null});
});

test('refusal targeting keeps exact connected cells, including unlabelled refusals',()=>{
  const refused=(x,z,part)=>({x,y:64,z,part,state:'refused',code:'out_of_reach'});
  const plan={parts:[{id:'a',name:'Roof'},{id:'b',name:'Roof'}],
    voxels:[refused(0,0,'a'),refused(1,0,'b'),refused(1,1,'a'),refused(4,0,'a'),refused(0,1)]};
  assert.deepEqual(spatialTarget(plan,{seed:'0,64,0'}).cells,['0,64,0','1,64,0','1,64,1']);
  assert.deepEqual(spatialTarget(plan,{seed:'0,64,1'}).cells,['0,64,1']);
});
