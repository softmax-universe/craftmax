import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {harness,response as uiResponse,wait} from './ui-harness.mjs';

const block='minecraft:stone';

function start(store,body,message_id,x) {
  const action={id:body+x,body,message_id,op:'mc.place',args:{x,y:64,z:0,block}};
  store.emit('action.start',action);
  return action;
}

function finish(store,{id,body,op,args:{x,y,z}}) {
  store.emit('action.result',{id,body,op,receipt:{id:'wire-'+id,source:'adapter',
    result:{status:'done',code:'placed',note:'',evidence:{held:null,changed:[{pos:{x,y,z},from:'minecraft:air',to:block}]}}}});
}

async function serve(t,store) {
  let handler;
  const server=createServer((req,res)=>handler(req,res));
  await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{origin});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  return async (path,{raw=false,signal}={})=>{
    const response=await fetch(origin+path,{signal});
    assert.equal(response.status,200);
    return raw ? response : response.json();
  };
}

for (const nextGroup of ['sculpture',undefined]) test('sequential direct builds reset membership and cells at the HTTP response boundary: ' + (nextGroup ?? 'untagged'),async t=>{
  const store=new Sidecar(), get=await serve(t,store);
  store.emit('state.update',{status:{body:'pip'},bodies:['pip','dot'].map(body=>({body,owner:{player:'David'}}))});
  finish(store,start(store,'pip','house',0));
  finish(store,start(store,'dot','house',3));
  const late=start(store,'dot','house',4);
  let plan=await get('/api/build-plan');
  assert.equal(plan.build_group,'house');
  assert.equal(plan.done,1);
  assert.deepEqual(plan.collaborators.map(p=>p.body),['dot']);
  assert.deepEqual(plan.collaborators[0].voxels.map(({x,state})=>[x,state]),[[3,'confirmed'],[4,'inflight']]);

  const next=start(store,'dot',nextGroup,99);
  let overview=await get('/api/overview');
  assert.deepEqual(overview.build_plan.collaborators,[]);
  assert.equal(overview.build_plan.voxels[0].receipt.id,'wire-pip0');
  store.emit('state.update',{status:{body:'dot'}});
  plan=await get('/api/build-plan');
  assert.equal(plan.build_group,nextGroup ?? null);
  assert.deepEqual(plan.voxels.map(({x,state})=>[x,state]),[[99,'inflight']]);
  const delta=store.view.recent_events.findLast(e=>e.type==='voxel.delta').data;
  assert.equal(delta.reset,true);
  assert.deepEqual(delta.upserts.map(cell=>cell.x),[99]);

  finish(store,late);
  finish(store,next);
  overview=await get('/api/overview');
  assert.equal(overview.build_plan.job_status,'done');
  assert.deepEqual(overview.build_plan.voxels.map(({x,receipt})=>[x,receipt.id]),[[99,'wire-dot99']]);
});

test('HTTP build projections omit same-turn collaborators scoped to another or unknown owner',async t=>{
  const store=new Sidecar(), get=await serve(t,store);
  store.emit('state.update',{status:{body:'pip'},bodies:[
    {body:'pip',owner:{player:'David'}},{body:'dot',owner:{player:'David'}},
    {body:'foreign',owner:{player:'June'}},{body:'unknown'},
  ]});
  for(const [x,body] of ['pip','dot','foreign','unknown'].entries())finish(store,start(store,body,'same-id',x));
  const plan=await get('/api/build-plan');
  const overview=await get('/api/overview');
  for(const projection of [plan,overview.build_plan]) {
    assert.equal(projection.build_group,'same-id');
    assert.deepEqual(projection.collaborators.map(({body,owner,done})=>({body,owner,done})),[{body:'dot',owner:'David',done:1}]);
  }
});

test('a large co-build reconnect fits the SSE write limit and keeps full HTTP geometry',async t=>{
  const store=new Sidecar(), get=await serve(t,store);
  store.emit('state.update',{status:{body:'pip'},bodies:['pip','dot'].map(body=>({body,owner:{player:'David'}}))});
  for(const [i,body] of ['pip','dot'].entries()) for(let z=0;z<40;z++) {
    const x=i*96, y=64;
    const action={id:body+z,body,message_id:'house',op:'mc.fill_area',args:{x,y,z,x2:x+95,y2:y,z2:z,block}};
    const changed=Array.from({length:96},(_,n)=>({pos:{x:x+n,y,z},from:'minecraft:air',to:block}));
    store.emit('action.start',action);
    store.emit('action.result',{...action,receipt:{id:'wire-'+action.id,source:'adapter',
      result:{status:'done',code:'area_filled',note:'',evidence:{changed,completed:changed.length,skipped:[]}}}});
  }
  const plan=await get('/api/build-plan');
  assert.deepEqual([plan,...plan.collaborators].map(p=>[p.body,p.voxels.length,p.done]),[['pip',3840,3840],['dot',3840,3840]]);
  const controller=new AbortController();
  t.after(()=>controller.abort());
  const response=await get('/api/stream',{raw:true,signal:controller.signal});
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let frame='';
  while(!frame.includes('\n\n')) {
    const chunk=await reader.read();
    assert.equal(chunk.done,false);
    frame+=decoder.decode(chunk.value,{stream:true});
  }
  controller.abort();
  assert.ok(Buffer.byteLength(frame)<1048576);
  const snap=JSON.parse(frame.split('data: ')[1]);
  assert.equal(snap.status.body,'pip');
  const h=harness({boot:null,fetcher:request=>request.path==='/api/build-plan' ? uiResponse(plan) : undefined});
  h.event('snapshot',snap);
  await wait();
  await h.$('build-toggle').fire('click');
  assert.match(h.$('material-list').textContent,/7680 placed/);
});

test('replaying a retired direct start cannot replace the selected newer build',async t=>{
  const store=new Sidecar(), get=await serve(t,store);
  store.emit('state.update',{status:{body:'pip'},bodies:[{body:'pip',owner:{player:'David'}}]});
  const retired=start(store,'pip','house',0);
  finish(store,retired);
  start(store,'pip','sculpture',99);
  const before=await get('/api/build-plan');
  store.emit('action.start',retired);
  assert.deepEqual(await get('/api/build-plan'),before);
});
