import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';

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
  return async path=>{
    const response=await fetch(origin+path);
    assert.equal(response.status,200);
    return response.json();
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
