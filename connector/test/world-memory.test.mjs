import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WorldMemory,resolveLandmarks} from '../world-memory.mjs';
const stone='minecraft:stone',air='minecraft:air';
const cell=(x,y=65,z=6,block=stone)=>({x,y,z,block});
const memory=()=>new WorldMemory({world:'test',owner:'p_owner',now:()=>123});
const outcome=(op,args,changed,extra={})=>({id:'build',op,args,source:'adapter',result:{status:'done',evidence:{changed,skipped:[],completed:changed.length}},...extra});
const row=(p,from=air,to=stone)=>({pos:{x:p.x,y:p.y,z:p.z},from,to});
const args={x:0,y:65,z:6,x2:1,y2:65,z2:6,block:stone};
test('fill and blueprint register actual receipt cells and partial failures, not requested volume',()=>{
  for(const op of ['mc.fill_area','mc.blueprint']) {
    const m=memory(),a=op==='mc.blueprint'?{x:0,y:65,z:6,block:stone,size:{x:2,y:1,z:1},shape:'floor'}:args;
    const e=outcome(op,a,[row(cell(0))],{landmark:{name:'grey horse',kind:'statue'}});
    e.result.status='failed';assert.equal(m.observe(e),true);
    const [l]=m.recentBuilds;assert.equal(l.name,'grey horse');assert.equal(l.kind,'statue');assert.equal(l.complete,false);
    assert.deepEqual(l.bbox,{min:{x:0,y:65,z:6},max:{x:0,y:65,z:6}});assert.deepEqual(l.center,{x:.5,y:65.5,z:6.5});
    assert.deepEqual(l.materials,[stone]);assert.equal(l.built_at,123);
  }
});
test('local/unconfirmed, malformed, duplicate and out-of-region evidence never creates a build',()=>{
  const m=memory();
  for(const e of [outcome('mc.fill_area',args,[row(cell(0))],{source:'local'}),outcome('mc.fill_area',args,[row(cell(99))]),outcome('mc.fill_area',args,[row(cell(0)),row(cell(0))])])assert.equal(m.observe(e),false);
  assert.equal(m.recentBuilds.length,0);
});
test('clear shrinks bounds/materials then prunes empty builds; filters/floor and taught places survive',()=>{
  const m=memory();m.register({id:'horse',name:'grey horse',cells:[cell(0),cell(1)]});m.remember({name:'plaza',fact:'meet here',at:{x:0,y:65,z:6}});
  const clear={...args,floor_y:64,blocks:[stone]};delete clear.block;
  assert.equal(m.observe(outcome('mc.clear_area',clear,[row(cell(0),stone,air)])),true);
  assert.equal(m.recentBuilds[0].cells.length,1);assert.equal(m.recentBuilds[0].bbox.min.x,1);assert.equal(m.recentBuilds[0].complete,false);
  assert.equal(m.observe(outcome('mc.clear_area',{...clear,floor_y:65},[row(cell(1),stone,air)])),false);
  assert.equal(m.observe(outcome('mc.clear_area',{...clear,blocks:['minecraft:dirt']},[row(cell(1),stone,air)])),false);
  m.observe(outcome('mc.clear_area',clear,[row(cell(1),stone,air)]));assert.equal(m.recentBuilds.length,0);assert.equal(m.pinned.length,1);
});
test('bounded per-world persistence reopens facts/builds and rejects identity mismatch',t=>{
  const dir=mkdtempSync(join(tmpdir(),'world-memory-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'memory.json'),m=new WorldMemory({world:'test',owner:'p_owner',file});
  for(let i=0;i<12;i++)m.register({id:`b${i}`,name:`build ${i}`,cells:[cell(i)]});
  for(let i=0;i<35;i++)m.remember({name:`place ${i}`,fact:'owner taught'});
  const n=new WorldMemory({world:'test',owner:'p_owner',file});assert.equal(n.recentBuilds.length,10);assert.equal(n.pinned.length,32);assert.equal(n.recentBuilds[0].id,'b2');
  assert.throws(()=>new WorldMemory({world:'other',owner:'p_owner',file}),/identity mismatch/);
});
test('maximum-length taught names reopen without corrupting memory',t=>{
  const dir=mkdtempSync(join(tmpdir(),'world-memory-name-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'memory.json'),m=new WorldMemory({world:'test',owner:'p_owner',file});
  const name='a'.repeat(80);m.remember({name,fact:'owner taught',at:cell(0)});
  const n=new WorldMemory({world:'test',owner:'p_owner',file});
  assert.equal(n.pinned[0].name,name);assert.ok(n.pinned[0].id.length<=80);
});
test('interrupted area receipts retain committed build and demolition cells',()=>{
  for(const status of ['cancelled','timed_out'])for(const op of ['mc.fill_area','mc.blueprint']) {
    const m=memory(),a=op==='mc.blueprint'?{x:0,y:65,z:6,block:stone,size:{x:2,y:1,z:1},shape:'floor'}:args;
    const e=outcome(op,a,[row(cell(0))]);e.result.status=status;
    assert.equal(m.observe(e),true);assert.equal(m.recentBuilds[0].complete,false);
    const clear=outcome('mc.clear_area',args,[row(cell(0),stone,air)]);clear.result.status=status;
    assert.equal(m.observe(clear),true);assert.equal(m.recentBuilds.length,0);
  }
});
test('malformed persisted builds and taught places fail before state projection',t=>{
  const dir=mkdtempSync(join(tmpdir(),'world-memory-invalid-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'memory.json'),m=new WorldMemory({world:'test',owner:'p_owner',file});
  m.register({id:'build',name:'grey horse',cells:[cell(0)]});m.remember({name:'plaza',fact:'meet here',at:cell(0)});
  const saved=JSON.parse(readFileSync(file,'utf8'));
  for(const list of ['recentBuilds','pinned']) {
    const broken=structuredClone(saved);delete broken[list][0].center;writeFileSync(file,JSON.stringify(broken));
    assert.throws(()=>new WorldMemory({world:'test',owner:'p_owner',file}),/Invalid/);
  }
});
const snapshot={pos:{x:0,y:64,z:0},look:{x:0,y:0,z:1},looking_at:null};
test('near edge of a large build remains eligible and sparse gaps are only estimates',()=>{
  const m=memory();m.register({id:'wall',name:'long wall',cells:[cell(0),cell(70)]});
  let r=resolveLandmarks({...snapshot,looking_at:cell(0)},m.recentBuilds);
  assert.equal(r.selected,'wall');assert.equal(r.candidates[0].gaze,'native-target');
  m.register({id:'arch',name:'arch',cells:[cell(-2,65,5),cell(2,65,7)]});
  r=resolveLandmarks({...snapshot,looking_at:cell(0)},m.recentBuilds);
  assert.equal(r.selected,'wall');assert.equal(r.candidates.find(c=>c.id==='arch').gaze,'ray-estimate');
});
test('same-name clarification uses actual proximity, not gaze order, and handles ties',()=>{
  const m=memory();
  m.register({id:'a',name:'horse',cells:[cell(0,65,5)]});
  m.register({id:'b',name:'horse',cells:[cell(1,65,6),cell(3,65,1)]});
  const pose={...snapshot,pos:{x:.4,y:64,z:0},look:{x:.1,y:0,z:1}};
  let r=resolveLandmarks(pose,m.recentBuilds);
  assert.equal(r.candidates[0].id,'a');assert.match(r.question,/horse farther from you or the horse nearer to you/);
  const tied=memory();tied.register({id:'a',name:'horse',cells:[cell(-2)]});tied.register({id:'b',name:'horse',cells:[cell(1)]});
  r=resolveLandmarks({...snapshot,look:null},tied.recentBuilds);
  assert.equal(r.question,'Do you mean the horse on the west side or the horse on the east side?');
});
test('gaze intersection outranks nearer off-axis structure; native target outranks estimated ray',()=>{
  const m=memory();m.register({id:'near',name:'brown horse',cells:[cell(2,65,1)]});m.register({id:'gaze',name:'grey horse',cells:[cell(0)]});
  let r=resolveLandmarks(snapshot,m.recentBuilds);assert.equal(r.selected,'gaze');assert.equal(r.candidates[0].gaze,'ray-estimate');
  m.register({id:'native',name:'distant horse',cells:[cell(0,65,25)]});
  r=resolveLandmarks({...snapshot,looking_at:{x:0,y:65,z:25}},m.recentBuilds);assert.equal(r.selected,'native');assert.equal(r.candidates[0].gaze,'native-target');
});
test('close pair asks by visual names rather than mob identity or corner coordinates',()=>{
  const m=memory();m.register({id:'a',name:'grey horse',cells:[cell(0)]});m.register({id:'b',name:'brown horse',cells:[cell(0,65,7)]});
  const r=resolveLandmarks(snapshot,m.recentBuilds);assert.equal(r.selected,null);assert.equal(r.question,'Do you mean the grey horse or the brown horse?');
  assert.deepEqual(resolveLandmarks(null,m.recentBuilds),{candidates:[],selected:null,question:null});
  const board=m.blackboard(snapshot);assert.equal('cells' in board.recentBuilds[0],false);assert.equal(board.landmarks.question,r.question);
});
test('configured 2000-cell wire cap (112-cell blueprint + clear) is remembered and evicted',()=>{
  const m=memory(), changed=[], skipped=[];
  for(let dy=0;dy<4;dy++)for(let dx=0;dx<6;dx++)for(let dz=0;dz<6;dz++) {
    const pos={x:10+dx,y:64+dy,z:10+dz};
    if(dx===0||dx===5||dy===0||dy===3||dz===0||dz===5) changed.push({pos,from:air,to:stone});
    else skipped.push({pos,code:'already_air'});
  }
  assert.equal(changed.length,112);
  const bpArgs={x:10,y:64,z:10,block:stone,size:{x:6,y:4,z:6},shape:'hut'};
  assert.equal(m.observe({id:'hut1',op:'mc.blueprint',args:bpArgs,source:'adapter',landmark:{name:'Stone Watchhut',kind:'hut'},
    result:{status:'done',evidence:{changed,skipped:[],completed:changed.length}}}),true);
  assert.equal(m.recentBuilds.length,1);assert.equal(m.recentBuilds[0].cells.length,112);
  const clearArgs={x:10,y:64,z:10,x2:15,y2:67,z2:15,blocks:[stone]};
  const clearChanged=changed.map(r=>({pos:r.pos,from:stone,to:air}));
  assert.equal(m.observe({id:'clr1',op:'mc.clear_area',args:clearArgs,source:'adapter',
    result:{status:'done',evidence:{changed:clearChanged,skipped,completed:clearChanged.length}}}),true);
  assert.equal(m.recentBuilds.length,0);
  const over=Array.from({length:2001},(_,i)=>row(cell(i)));
  assert.equal(m.observe({id:'over',op:'mc.blueprint',args:{x:0,y:65,z:6,block:stone,size:{x:2001,y:1,z:1},shape:'floor'},
    source:'adapter',result:{status:'done',evidence:{changed:over,skipped:[],completed:over.length}}}),false);
});
