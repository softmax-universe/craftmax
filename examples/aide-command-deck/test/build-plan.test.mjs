import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createBuildPlanTracker} from '../build-plan.mjs';
import {planOptional} from '../../../driver/src/optional-acts.mjs';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';

const body='h_pip',owner='p_owner',block='minecraft:stone',p={x:0,y:64,z:0};
const at=x=>({...p,x});
const box={...p,x2:1,y2:64,z2:0,block};
const codes={'mc.fill_area':'area_filled','mc.blueprint':'blueprint_built','mc.clear_area':'area_cleared','mc.place':'placed','mc.dig':'broken'};
const changed=(pos=p,to=block,from='minecraft:air')=>({pos,from,to});
const start=(t,op,args,id='a',extra={})=>t.consume('action.start',{body,owner,id,op,args,...extra});
const receipt=(op,evidence,status='done',code=codes[op])=>({result:{value:{id:'wire',source:'adapter',result:{status,code,note:'',evidence:{...(['mc.place','mc.dig'].includes(op)?{held:null}:{}),...evidence}}}}});
const result=(t,op,args,evidence,status='done',id='a',extra={})=>t.consume('action.result',{body,owner,id,op,args,receipt:receipt(op,evidence,status,status==='rejected'?'out_of_reach':status==='done'?codes[op]:status==='cancelled'?'stopped':status==='timed_out'?'deadline':'interrupted'),...extra});
const snap=t=>t.snapshot(body);
const part=(id,min=p,max=at(1))=>({id,name:id,block,min:{...min},max:{...max}});
let pollSequence=0;
function job(t,cells,extra={},op='mc_build_status') {
  const id=`poll-${++pollSequence}`;
  start(t,op,{},id);
  return t.consume('action.result',{body,owner,id,op,receipt:{value:{source:'controller',job_id:'j',total:cells.length,cells,...extra}}});
}
const cellReceipt=(op='mc.place',status='done')=>({id:'native-1',op,status,code:op==='mc.place'?'placed':'queried'});

test('fill_area cumulative spatial projection separates inflight, confirmed and refused',()=>{
  const t=createBuildPlanTracker();
  start(t,'mc.fill_area',box);
  assert.deepEqual(snap(t).counts,{planned:0,inflight:2,confirmed:0,refused:0});
  result(t,'mc.fill_area',box,{changed:[changed()],completed:1,skipped:[{pos:at(1),code:'occupied'}]});
  assert.deepEqual(snap(t).counts,{planned:0,inflight:0,confirmed:1,refused:1});
  assert.equal(snap(t).voxels[1].reason,'occupied');
  assert.equal(snap(t).voxels[0].receipt.source,'adapter');
  start(t,'mc.place',{...at(2),block},'next');
  result(t,'mc.place',{...at(2),block},{changed:[changed(at(2))]},'done','next');
  assert.equal(snap(t).done,2);assert.equal(snap(t).total,3);
  const palette=JSON.parse(readFileSync(new URL('../../../minds/core/build-palette.json',import.meta.url),'utf8'));
  assert.deepEqual(snap(t).materials,[{block,rgb:palette.blocks[block],placed:2,total:3,observed:0}]);
});

test('blueprint and clear_area use canonical hollow, normalized and floor-fenced geometry',()=>{
  for(const [op,args] of [
    ['mc.blueprint',{...p,shape:'hut',size:{x:3,y:3,z:3},block}],
    ['mc.fill_area',{...p,x2:2,y2:66,z2:2,hollow:true,block}],
    ['mc.clear_area',{...p,x:1,x2:0,y:66,y2:63,z2:0,floor_y:64}],
  ]) {
    const t=createBuildPlanTracker(),cells=planOptional(op,args);start(t,op,args);
    assert.deepEqual(snap(t).voxels.map(({x,y,z})=>({x,y,z})),cells);
    const clearing=op==='mc.clear_area';
    result(t,op,args,{changed:[changed(cells[0],clearing?'minecraft:air':block,clearing?block:'minecraft:air')],completed:1,skipped:[]},'cancelled');
    assert.equal(snap(t).done,1);assert.equal(snap(t).counts.planned,cells.length-1);
    assert.equal(snap(t).voxels[0].block,clearing?'minecraft:air':block);
    assert.equal(snap(t).counts.inflight,0);
  }
});

test('structured parts are ghost cells, detached and atomic, with explicit structure reset',()=>{
  const t=createBuildPlanTracker({owner}),parts=[part('floor')];
  const delta=t.setParts({body,owner},parts);parts[0].min.x=99;
  assert.equal(delta.reset,true);assert.equal(snap(t).voxels[0].x,0);
  assert.equal(snap(t).parts[0].id,'floor');assert.equal(snap(t).counts.planned,2);
  start(t,'mc.place',{...p,block});result(t,'mc.place',{...p,block},{changed:[changed()]});
  assert.equal(snap(t).voxels[0].part,'floor');assert.equal(snap(t).done,1);
  const before=snap(t);
  for(const parts of [[part('a'),part('b')],[part('a'),part('a',at(4),at(5))],[part('x',at(3),at(2))],[part('huge',p,{...p,x:1000000})]]) {
    assert.throws(()=>t.setParts(body,parts));assert.deepEqual(snap(t),before);
  }
  t.setParts(body,[part('new',at(5),at(5))]);assert.equal(snap(t).done,0);assert.equal(snap(t).total,1);
  const copy=snap(t);copy.voxels[0].block='secret';copy.parts.length=0;assert.equal(snap(t).parts.length,1);
});

test('mc_build and paginated mc_build_status trust receipt-backed cells, never summary counters',()=>{
  const t=createBuildPlanTracker();
  const cells=[{...p,block,outcome:'pending',receipt:null},{...at(1),block,outcome:'placed',receipt:cellReceipt()}];
  job(t,cells,{total:4,placed:4000,skipped:999,next_cursor:2},'mc_build');
  assert.equal(snap(t).done,1);assert.equal(snap(t).reported_total,4);assert.equal(snap(t).total,2);
  assert.equal(snap(t).next_cursor,2);
  job(t,[{...at(2),block,outcome:'observed-already-correct',receipt:cellReceipt('mc.query')},{...at(3),block,outcome:'failed',receipt:{...cellReceipt('mc.place','rejected'),reason:'not_in_claim'}}],{total:4});
  assert.equal(snap(t).done,2);assert.equal(snap(t).total,4);assert.equal(snap(t).counts.refused,1);
  assert.equal(snap(t).voxels.find(c=>c.x===3).reason,'not_in_claim');
  assert.deepEqual(snap(t).materials.map(({placed,observed,total})=>({placed,observed,total})),[{placed:1,observed:1,total:4}]);
  job(t,[{...at(1),block,outcome:'pending',receipt:null}],{total:4});assert.equal(snap(t).done,2);
  job(t,[{...at(9),block,outcome:'placed',receipt:null},{...at(10),block,outcome:'placed',receipt:cellReceipt('mc.goto')}],{total:6});
  assert.equal(snap(t).done,2);
});

test('new controller jobs reset old cells and retired-job polls cannot resurrect a structure',()=>{
  const t=createBuildPlanTracker();job(t,[{...p,block,outcome:'placed',receipt:cellReceipt()}]);
  const d=job(t,[{...at(9),block,outcome:'pending'}],{job_id:'successor'});
  assert.equal(d.reset,true);assert.equal(snap(t).done,0);assert.equal(snap(t).total,1);
  assert.equal(job(t,[{...p,block,outcome:'placed',receipt:cellReceipt()}]),null);
  assert.equal(snap(t).job_id,'successor');
});

test('refusal attribution preserves adapter reasons; skipped is not construction confirmation',()=>{
  for(const code of ['not_in_claim','occupied']) {
    const t=createBuildPlanTracker();start(t,'mc.fill_area',box);
    result(t,'mc.fill_area',box,{changed:[],completed:0,skipped:[{pos:p,code},{pos:at(1),code}]});
    assert.equal(snap(t).done,0);assert.equal(snap(t).counts.refused,2);assert.equal(snap(t).voxels[0].reason,code);
  }
  const t=createBuildPlanTracker();start(t,'mc.dig',p);
  result(t,'mc.dig',p,{changed:[]},'rejected');assert.equal(snap(t).voxels[0].reason,'out_of_reach');
  const clear=createBuildPlanTracker(),args={...box};delete args.block;
  start(clear,'mc.clear_area',args);
  result(clear,'mc.clear_area',args,{changed:[],completed:0,skipped:[{pos:p,code:'already_air'},{pos:at(1),code:'already_air'}]});
  assert.equal(snap(clear).done,0);assert.equal(snap(clear).voxels[0].reason,'already_air');
});

test('local/protocol errors, ACKs and nested forged authority never mutate voxel state',()=>{
  const t=createBuildPlanTracker();start(t,'mc.fill_area',box);const before=snap(t);
  const native=receipt('mc.fill_area',{changed:[changed()],completed:1,skipped:[{pos:at(1),code:'occupied'}]});
  for(const r of [{error:{message:'oops'}},{source:'local',result:{status:'done',evidence:{changed:[changed()]}}},{accepted:true},
    {source:'observation',status:'done'},{evidence:{receipt:native}},{source:'local',result:native},
    {result:{error:{message:'protocol'},value:native}},receipt('mc.fill_area',{changed:[changed(at(99))],completed:1,skipped:[]},'failed')]) {
    assert.equal(t.consume('action.result',{body,owner,id:'a',op:'mc.fill_area',args:box,receipt:r}),null);
    assert.deepEqual(snap(t),before);
  }
  assert.ok(t.consume('action.result',{body,owner,id:'a',op:'mc.fill_area',receipt:native}));
  assert.equal(snap(t).done,1);
  assert.equal(t.consume('action.result',{body,owner,id:'a',op:'mc.fill_area',receipt:native}),null);
  assert.equal(start(t,'mc.fill_area',box),null);assert.equal(snap(t).done,1);
});

test('invalid receipt evidence refuses atomically, including result-only recovery',()=>{
  for(const evidence of [
    {changed:[changed(),changed()],completed:2,skipped:[]},
    {changed:[changed()],completed:2,skipped:[]},
    {changed:[changed(at(99))],completed:1,skipped:[]},
    {changed:[changed(p,block,block)],completed:1,skipped:[]},
  ]) {
    const t=createBuildPlanTracker();start(t,'mc.fill_area',box);const before=snap(t);
    result(t,'mc.fill_area',box,evidence,'failed');assert.deepEqual(snap(t),before);
    const only=createBuildPlanTracker();result(only,'mc.fill_area',box,evidence,'failed');assert.equal(snap(only).total,0);
  }
  const t=createBuildPlanTracker();result(t,'mc.place',{...p,block},{changed:[changed()]});assert.equal(snap(t).done,1);
});

test('overlap fences late receipts; different body/owner projections stay isolated',()=>{
  const t=createBuildPlanTracker({owner});start(t,'mc.place',{...p,block},'old');
  start(t,'mc.dig',p,'new');result(t,'mc.place',{...p,block},{changed:[changed()]},'done','old');
  assert.equal(snap(t).done,0);assert.equal(snap(t).voxels[0].action_id,'new');
  result(t,'mc.dig',p,{changed:[changed(p,'minecraft:air',block)]},'done','new');assert.equal(snap(t).done,1);
  const before=snap(t);assert.equal(start(t,'mc.place',{...p,block},'bad',{owner:'p_foreign'}),null);assert.deepEqual(snap(t),before);
  start(t,'mc.place',{...p,block},'sibling',{body:'h_dot'});assert.equal(t.snapshot('h_dot').done,0);assert.deepEqual(snap(t),before);
  assert.equal(t.snapshot({body,owner:'p_foreign'}),null);assert.equal(t.snapshot('unknown'),null);
});

test('result-only recovery cannot overwrite coordinates owned by settled direct actions',()=>{
  for(const status of ['done','rejected']) {
    const t=createBuildPlanTracker();start(t,'mc.dig',p,'newer-dig');
    result(t,'mc.dig',p,{changed:status==='done'?[changed(p,'minecraft:air',block)]:[]},status,'newer-dig');
    const before=snap(t);
    assert.equal(result(t,'mc.place',{...p,block},{changed:[changed()]},'done','older-place'),null);
    assert.deepEqual(snap(t),before);
    // Unknown history remains usable for untouched coordinates, not owned ones.
    result(t,'mc.fill_area',box,{changed:[changed(),changed(at(1))],completed:2,skipped:[]},'done','older-fill');
    assert.deepEqual(snap(t).voxels[0],before.voxels[0]);
    assert.equal(snap(t).voxels[1].state,'confirmed');
  }
});

test('4096-cell cap bounds structured plans, accumulated actions and metadata scopes',()=>{
  const t=createBuildPlanTracker();t.setParts(body,[part('full',p,{...p,x:4095})]);
  assert.equal(snap(t).total,4096);start(t,'mc.place',{...at(4096),block},'overflow');
  assert.equal(snap(t).total,4096);assert.equal(snap(t).truncated,true);
  const before=snap(t);assert.throws(()=>t.setParts(body,[part('too-many',p,{...p,x:4096})]));assert.deepEqual(snap(t),before);
  job(t,[],{total:4097});assert.deepEqual(snap(t),before);
  for(let i=0;i<40;i++)start(t,'mc.place',{...p,block},`s${i}`,{body:`h_${i}`});
  assert.equal(t.snapshot('h_31'),null);
  const capped=createBuildPlanTracker();
  for(let x=0;x<4128;x+=96) {
    const args={...p,x,x2:x+95,y2:p.y,z2:0,block};start(capped,'mc.fill_area',args,`box${x}`);
  }
  assert.equal(snap(capped).total,4096);assert.equal(snap(capped).truncated,true);
});

test('delta is incremental, replay-idempotent, detached and reconstructs the snapshot',()=>{
  const t=createBuildPlanTracker(),replica=new Map();let revision=0;
  const apply=d=>{
    assert.ok(d);assert.equal(d.base_revision,revision);revision=d.revision;
    if(d.reset)replica.clear();for(const c of d.upserts)replica.set(`${c.x},${c.y},${c.z}`,c);
    assert.deepEqual([...replica.values()],snap(t).voxels);
    assert.equal(d.done,snap(t).done);
  };
  apply(t.setParts(body,[part('floor')]));
  apply(start(t,'mc.place',{...p,block}));
  apply(result(t,'mc.place',{...p,block},{changed:[changed()]}));
  const d=t.delta;d.upserts[0].block='tampered';assert.equal(t.delta.upserts[0].block,block);
  assert.equal(result(t,'mc.place',{...p,block},{changed:[changed()]}),null);assert.equal(t.delta,null);
  apply(t.setParts(body,[]));assert.equal(replica.size,0);
});

test('structure boundaries fence delayed results and reset truncation metadata',()=>{
  for(const boundary of ['parts','job']) {
    const t=createBuildPlanTracker();job(t,[]);
    start(t,'mc.place',{...p,block},'old');
    if(boundary==='parts')t.setParts(body,[{...part('new',p,p),block:'minecraft:oak_planks'}]);
    else job(t,[{...p,block:'minecraft:oak_planks',outcome:'pending'}],{job_id:'new'});
    const before=snap(t);
    assert.equal(result(t,'mc.place',{...p,block},{changed:[changed()]},'done','old'),null);
    assert.deepEqual(snap(t),before);
  }
  const t=createBuildPlanTracker();job(t,[]);
  t.setParts(body,[part('full',p,{...p,x:4095})]);job(t,[],{job_id:'second'});
  start(t,'mc.place',{...at(4096),block});assert.equal(snap(t).truncated,true);
  job(t,[{...p,block,outcome:'pending'}],{job_id:'third'});
  assert.equal(snap(t).truncated,false);assert.equal(snap(t).total,1);
});

test('historical controller confirmations cannot erase later direct attempts or receipts',()=>{
  const t=createBuildPlanTracker(),historical={...p,block,outcome:'placed',receipt:cellReceipt()};
  job(t,[historical]);start(t,'mc.dig',p,'dig');
  job(t,[historical]);assert.equal(snap(t).voxels[0].state,'inflight');
  result(t,'mc.dig',p,{changed:[changed(p,'minecraft:air',block)]},'done','dig');
  const before=snap(t);assert.equal(job(t,[historical]),null);assert.deepEqual(snap(t),before);
  assert.equal(snap(t).voxels[0].block,'minecraft:air');
});

test('native receipt identity is retained and operation mismatches are rejected',()=>{
  const t=createBuildPlanTracker();start(t,'mc.place',{...p,block});const before=snap(t);
  t.consume('action.result',{body,owner,id:'a',op:'mc.dig',receipt:receipt('mc.place',{changed:[changed()]})});
  assert.deepEqual(snap(t),before);
  result(t,'mc.place',{...p,block},{changed:[changed()]});
  assert.equal(snap(t).voxels[0].receipt.id,'wire');
  assert.equal(snap(t).voxels[0].receipt.action_id,'a');
});

test('native primitive refusals allow schema-valid empty evidence without claiming placement',()=>{
  for(const op of ['mc.place','mc.dig']) {
    const t=createBuildPlanTracker(),args=op==='mc.place'?{...p,block}:p;
    start(t,op,args);
    t.consume('action.result',{body,owner,id:'a',op,receipt:{source:'adapter',id:'native-refusal',result:{status:'rejected',code:'not_in_claim',note:'',evidence:{}}}});
    assert.equal(snap(t).counts.refused,1);assert.equal(snap(t).done,0);
    assert.equal(snap(t).voxels[0].reason,'not_in_claim');
  }
});

test('first controller job retires pre-job direct actions and emits a replica reset',()=>{
  const t=createBuildPlanTracker();start(t,'mc.place',{...p,block},'pre-job');
  const d=job(t,[{...p,block,outcome:'pending'}],{job_id:'first'});
  assert.equal(d.reset,true);assert.equal(snap(t).counts.inflight,0);
  assert.equal(snap(t).voxels[0].state,'planned');
  const before=snap(t);
  result(t,'mc.place',{...p,block},{changed:[changed()]},'done','pre-job');
  assert.deepEqual(snap(t),before);
});

test('paired controller replies issued before a structured reset cannot mutate its successor',()=>{
  for(const op of ['mc_build','mc_build_status']) {
    const t=createBuildPlanTracker();start(t,op,{},'old-request');
    t.setParts(body,[{...part('new',p,p),block:'minecraft:oak_planks'}]);
    const before=snap(t);
    t.consume('action.result',{body,owner,id:'old-request',op,receipt:{source:'controller',job_id:'old',total:1,cells:[{...p,block,outcome:'placed',receipt:cellReceipt()}]}});
    assert.deepEqual(snap(t),before);
  }
});

test('unknown controller replies fail closed after reset or request eviction',()=>{
  for(const boundary of ['parts','job','eviction']) {
    const t=createBuildPlanTracker(),op='mc_build_status';
    start(t,op,{},'old-request');
    if(boundary==='parts')t.setParts(body,[{...part('new',p,p),block:'minecraft:oak_planks'}]);
    if(boundary==='job')job(t,[{...p,block:'minecraft:oak_planks',outcome:'pending'}],{job_id:'new'});
    for(let i=0;i<512;i++)start(t,op,{},`new-${i}`);
    const before=snap(t);
    const data={body,owner,op,receipt:{source:'controller',job_id:'old',total:1,cells:[{...p,block,outcome:'placed',receipt:cellReceipt()}]}};
    for(const id of ['old-request','never-seen']) {
      assert.equal(t.consume('action.result',{...data,id}),null);
      assert.deepEqual(snap(t),before);
    }
    assert.ok(t.consume('action.result',{...data,id:'new-511'}));
    assert.equal(snap(t).done,1);
  }
  const initial=createBuildPlanTracker();
  assert.ok(initial.consume('action.result',{body,owner,id:'recovered',op:'mc_build_status',
    receipt:{source:'controller',job_id:'initial',total:1,cells:[{...p,block,outcome:'placed',receipt:cellReceipt()}]}}));
  assert.equal(snap(initial).done,1);
});

test('Host/Origin guards remain enforced at the existing sidecar mount boundary (FD-5 owns new route)',async t=>{
  const store=new Sidecar();let handler;
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{origin,html:'<script></script>'});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  for(const path of ['/api/overview','/api/stream']) {
    const status=await new Promise((resolve,reject)=>{
      const r=request(origin+path,{headers:{host:'attacker.invalid'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end();
    });assert.equal(status,400);
    assert.equal((await fetch(origin+path,{headers:{origin:'https://attacker.invalid'}})).status,400);
  }
  const response=await fetch(origin+'/api/overview',{headers:{origin}});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
});
