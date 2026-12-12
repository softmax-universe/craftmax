import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';

const body='h_a', epoch='stop-1';
const preview=(state='draft',extra={})=>({id:'pv1',digest:'d'.repeat(64),revision:1,state,count:2,...extra});
const result=(p)=>({result:{id:'w',source:'adapter',result:{status:'done',code:'previewed',note:'',evidence:{preview:p}}}});
function deck({stop=epoch}={}) {
  const s=new Sidecar();
  s.emit('state.update',{status:{body},state:{body,data:{owner:{player:'p_o',online:true,stop_epoch:stop}}}});
  return s;
}
function show(s,p=preview(),args={op:'show',placements:[{x:1,y:64,z:2,block:'minecraft:stone'},{x:3,y:65,z:2,block:'minecraft:stone'}]}) {
  s.emit('action.start',{id:'a1',body,op:'mc.preview',args});
  s.emit('action.result',{id:'a1',body,op:'mc.preview',args,receipt:result(p)});
}

test('active mc.preview lease projects (body,preview_id,digest,bbox,expires_at,stop_epoch) to /api/build-plan and SSE',()=>{
  const s=deck();const seen=[];
  s.clients.add({writableLength:0,write:frame=>{seen.push(frame);return true;},once(){},end(){}});
  show(s);
  const p=s.buildSnapshot(body).spatial.preview;
  assert.equal(p.body,body);assert.equal(p.preview_id,'pv1');assert.equal(p.digest,'d'.repeat(64));
  assert.equal(p.owner_stop_epoch,epoch);assert.equal(p.state,'draft');
  assert.deepEqual(p.bbox,{min:{x:1,y:64,z:2},max:{x:3,y:65,z:2}});
  assert.ok(p.expires_at>Date.now());
  assert.ok(seen.some(f=>f.includes('event: spatial.update') && f.includes('pv1')));
  assert.equal(s.snapshot().build_plan.spatial.preview.preview_id,'pv1');
});

test('approve/clear bind to the exact tuple and reject stale digest, revised preview and rotated stop_epoch before dispatch',async()=>{
  const s=deck(), sent=[];const run=async r=>{sent.push(r);return {};};
  show(s);const cur=s.buildSnapshot(body).spatial.preview;
  const ok={decision:'approve',body,preview_id:'pv1',digest:cur.digest,owner_stop_epoch:epoch};
  for(const bad of [{digest:'0'.repeat(64)},{preview_id:'pv0'},{owner_stop_epoch:'stop-0'},{owner_stop_epoch:undefined},{body:'h_b'},{decision:'nope'}])
    await assert.rejects(s.decidePreview({...ok,...bad},run));
  assert.equal(sent.length,0);
  assert.equal((await s.decidePreview(ok,run)).accepted,true);
  assert.equal(sent.length,1);
  // A revised preview (new id + digest) revokes the earlier displayed tuple.
  show(s,preview('draft',{id:'pv2',digest:'e'.repeat(64)}));
  await assert.rejects(s.decidePreview(ok,run),/Stale/);
  assert.equal(sent.length,1);
});

test('stop_epoch rotation and mc.stop drop the ghost and fail stale clicks closed',async()=>{
  const s=deck();show(s);
  const tuple={decision:'clear',body,preview_id:'pv1',digest:'d'.repeat(64),owner_stop_epoch:epoch};
  s.emit('state.update',{state:{body,data:{owner:{player:'p_o',online:true,stop_epoch:'stop-2'}}}});
  assert.equal(s.buildSnapshot(body).spatial.preview,null);
  await assert.rejects(s.decidePreview(tuple,async()=>({})),/Stale/);
  show(s,preview('draft'));
  s.emit('action.result',{id:'s',body,op:'mc.stop',args:{},receipt:{result:{source:'adapter',result:{status:'done',code:'stopped',evidence:{}}}}});
  assert.equal(s.buildSnapshot(body).spatial.preview,null);
});

test('expired previews cannot be approved, and clear drops the projection once dispatched',async()=>{
  const s=deck();show(s);
  const t={decision:'clear',body,preview_id:'pv1',digest:'d'.repeat(64),owner_stop_epoch:epoch};
  const realNow=Date.now;
  try {
    Date.now=()=>realNow()+130_000;
    await assert.rejects(s.decidePreview(t,async()=>({})),/Stale/);
  } finally {Date.now=realNow;}
  assert.equal(s.buildSnapshot(body).spatial.preview,null);
  show(s);
  await s.decidePreview(t,async()=>({}));
  assert.equal(s.buildSnapshot(body).spatial.preview,null);
});

test('only a draft can be approved; confirmed/leased ghosts can still be cleared',async()=>{
  const s=deck();show(s,preview('confirmed'));
  const t={body,preview_id:'pv1',digest:'d'.repeat(64),owner_stop_epoch:epoch};
  await assert.rejects(s.decidePreview({...t,decision:'approve'},async()=>({})),/draft/);
  assert.equal((await s.decidePreview({...t,decision:'clear'},async()=>({}))).accepted,true);
});

test('claim and floor_y project from observed claim telemetry and mc.clear_area, and stay null when absent',()=>{
  const s=deck();
  assert.deepEqual(s.buildSnapshot(body).spatial,{preview:null,claim:null,floor_y:null});
  s.emit('state.update',{state:{body,data:{claim:{min:{x:0,y:60,z:0},max:{x:9,y:90,z:9}},owner:{online:true,stop_epoch:epoch}}}});
  s.emit('action.start',{id:'c',body,op:'mc.clear_area',args:{min:{x:0,y:60,z:0},max:{x:2,y:64,z:2},floor_y:60}});
  const sp=s.buildSnapshot(body).spatial;
  assert.deepEqual(sp.claim,{min:{x:0,y:60,z:0},max:{x:9,y:90,z:9}});
  assert.equal(sp.floor_y,60);
  s.emit('state.update',{state:{body,data:{claim:{min:{x:5,y:0,z:0},max:{x:1,y:0,z:0}},owner:{online:true,stop_epoch:epoch}}}});
  assert.deepEqual(s.buildSnapshot(body).spatial.claim,sp.claim,'inverted claim is ignored');
});
