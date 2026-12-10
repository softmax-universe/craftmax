import test from 'node:test';
import assert from 'node:assert/strict';
import {world,source} from '../test-support/creative-build-fixture.mjs';
import {buildRequest} from '../src/creative-build-job.mjs';
import {createArtifact} from '../../minds/design/index.js';

test('CB-1 digest is verified before projecting cells and binds semantic edits',()=>{
  const artifact=createArtifact([{x:0,y:0,z:0,block:'minecraft:stone',part:'leg'}]);
  const design={revision:artifact.revision,cells:artifact.cells,origin:{x:0,y:78,z:0}};
  const args={source,design,approval:'a'};
  const request=buildRequest(args);assert.equal(request.revision,artifact.revision);
  assert.deepEqual(request.placements,[{x:0,y:78,z:0,block:'minecraft:stone'}]);
  for(const change of [{part:'torso'},{block:'minecraft:oak_planks'},{x:1}])
    assert.throws(()=>buildRequest({...args,design:{...design,cells:[{...artifact.cells[0],...change}]}}),/invalid/);
  const moved=buildRequest({...args,design:{...design,origin:{x:1,y:78,z:0}}});
  assert.notEqual(moved.digest,request.digest);
});
const until=async f=>{for(let i=0;i<1000&&!f();i++)await new Promise(r=>setTimeout(r,2));assert.ok(f());};

test('thrown child delivery reserves scoped Stop and never replays motion',async()=>{
  const w=world(),scopes=[];
  const j=w.job({deliver:async(a,admit,safety,internal)=>{
    const r=await w.deliver(a,admit);
    if(a.kind==='mc.goto')throw Error('transport failed after dispatch');
    if(a.kind==='mc.stop')scopes.push(internal);
    return r;
  }});
  const out=await j.run();
  assert.equal(out.status,'uncertain');assert.equal(out.done,false);
  assert.equal(out.stop_unconfirmed,false);assert.equal(j.active,false);
  assert.deepEqual(w.calls.map(a=>a.kind),['mc.query','mc.goto','mc.stop']);
  assert.deepEqual(scopes,[true]);
});

test('thrown child plus unconfirmed Stop retains custody until explicit Stop',async()=>{
  const w=world();let refuse=true;
  const j=w.job({deliver:async(a,admit)=>{
    if(a.kind==='mc.stop'&&refuse)return {source:'local'};
    const r=await w.deliver(a,admit);
    if(a.kind==='mc.goto')throw Error('lost');
    return r;
  }});
  const out=await j.run();assert.equal(out.stop_unconfirmed,true);assert.equal(j.active,true);
  refuse=false;await j.stop();assert.equal(j.active,false);
});

test('late rejected child cannot resurrect cancelled custody or Stop successor work',async()=>{
  const w=world();let reject;
  const j=w.job({deliver:async(a,admit)=>{
    const r=await w.deliver(a,admit);
    if(a.kind==='mc.goto')return new Promise((_,no)=>{reject=no;});
    return r;
  }});
  const running=j.run();await until(()=>reject);await j.stop();
  assert.equal(j.active,false);reject(Error('old transport closed'));
  const out=await running;assert.equal(out.status,'cancelled');assert.equal(out.stop_unconfirmed,false);
  assert.equal(j.active,false);assert.equal(w.calls.filter(a=>a.kind==='mc.stop').length,1);
});

test('unload refusal retains job-level receipt even when every cell is verified',async()=>{
  const w=world();let stores=0;
  const j=w.job({deliver:async(a,admit)=>{
    if(a.kind==='mc.store') {stores++;return {source:'adapter',id:'unload-full',result:{status:'rejected',code:'container_full',note:'',evidence:{}}};}
    const r=await w.deliver(a,admit);
    if(a.kind==='mc.take')for(const p of w.request.placements)w.cells.set(`${p.x},${p.y},${p.z}`,p.block);
    return r;
  }});
  const out=await j.run();assert.equal(out.done,false);assert.equal(out.status,'needs-help');
  assert.equal(out.skipped,24);assert.equal(out.pending,0);assert.equal(out.refused,0);
  assert.equal(stores,1);assert.deepEqual(out.held,{item:'minecraft:oak_planks',count:12});
  assert.equal(out.failure.receipt.id,'unload-full');assert.equal(out.failure.receipt.op,'mc.store');
  assert.equal(out.failure.receipt.code,'container_full');
  assert.equal(out.cells.every(c=>c.outcome==='observed-already-correct'),true);
});
