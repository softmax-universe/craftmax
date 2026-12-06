import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { loadWorlds, worldIds, generate, compare, referenceFile, voxelWorld, stateId, validateWorld, planner, digest } from '../bench/reference.mjs';
import { Vec3 } from 'vec3';
const worlds=loadWorlds();
for(const world of worlds) test(`T-PATH-reference: ${world.id} regenerates exactly and edge-replays at ratio one`,()=>{
  const actual=generate(world),saved=JSON.parse(readFileSync(referenceFile(world),'utf8'));
  assert.deepEqual(actual,saved);
  assert.equal(compare(world,saved).costRatio,1);
  assert.ok(actual.cost>0);assert.ok(actual.path.length>0);
});
test('all ten required scenarios are saved, including edits and two distinct body limitations',()=>{
  assert.deepEqual(worlds.map(w=>w.id),worldIds);
  assert.equal(generate(worlds.find(w=>w.id==='wall')).needsDigging,true);
  assert.equal(generate(worlds.find(w=>w.id==='bridge-gap')).needsPlacing,true);
  assert.deepEqual(worlds.filter(w=>!w.golem.expectedReach).map(w=>w.id),['ladder','wall']);
});
test('comparison independently costs paths; never trusts submitted cost or edits',()=>{
  const w=worlds.find(w=>w.id==='flat'),r=generate(w);
  assert.equal(compare(w,{...r,cost:-100,path:r.path.map(n=>({...n,cost:-100,toBreak:[],toPlace:[]}))}).costRatio,1);
  const detour=[{x:-5,y:78,z:0},{x:-4,y:78,z:0},...r.path];
  assert.ok(compare(w,{world:w.id,start:w.start,path:detour}).costRatio>1);
  assert.throws(()=>compare(w,{...r,path:[]}),/goal/);
  assert.throws(()=>compare(w,{...r,path:[{x:4,y:78,z:0}]}),/illegal transition/);
  assert.throws(()=>compare(w,{...r,start:[0,0,0]}),/exact start/);
  assert.throws(()=>compare(w,{...r,path:[{x:NaN,y:78,z:0}]}),/invalid coordinate/);
});
test('claim edge prevents forbidden detours even with legal final goal',()=>{
  const w=worlds.find(w=>w.id==='claim-edge');
  const path=[5,6,7,8,7].map(x=>({x,y:78,z:0}));
  assert.throws(()=>compare(w,{world:w.id,start:w.start,path}),/illegal transition/);
});
test('saved volume is finite, uses exact state properties and defaults, never unknown-air outside',()=>{
  const w=worlds.find(w=>w.id==='door'),block=voxelWorld(w);
  assert.equal(block(new Vec3(99,78,0)).name,'bedrock');
  assert.equal(block(new Vec3(0,78,0)).name,'air');
  assert.deepEqual(block(new Vec3(0,78,-1)).getProperties(),{facing:'east',half:'lower',hinge:'left',open:true,powered:false});
  assert.throws(()=>stateId('oak_door[nonsense=true]'),/unknown block property/);
  assert.throws(()=>stateId('air;op Owner'),/unknown block/);
  assert.throws(()=>validateWorld({...w,start:[999,78,0]}),/bounds/);
  assert.throws(()=>validateWorld({...w,fills:[{from:[0,0,0],to:[999,999,999],block:'air'}]}),/outside/);
});
test('cost policy is explicit: no parkour/entity detection/towering; edit stock is bounded',()=>{
  for(const w of worlds) {
    const {movements:m}=planner(w);
    assert.equal(m.canDig,w.policy.dig);assert.equal(m.allowParkour,false);
    assert.equal(m.allowEntityDetection,false);assert.equal(m.allow1by1towers,false);
    assert.equal(m.countScaffoldingItems(),w.policy.scaffolding);
  }
});
test('committed actual Paper evidence covers exactly the current ten worlds, with eight real arrivals',()=>{
  const r=JSON.parse(readFileSync(new URL('../../docs/evidence/path-reference-worlds/golem.json',import.meta.url),'utf8'));
  assert.equal(r.worlds,10);assert.equal(r.rows.length,10);
  assert.deepEqual(r.rows.map(n=>n.world),worldIds);
  assert.equal(r.reached,r.rows.filter(n=>n.reached).length);assert.ok(r.reached>=8);
  assert.deepEqual(r.misses,r.rows.filter(n=>!n.reached).map(n=>n.world));
  for(const [i,w] of worlds.entries()) {
    const row=r.rows[i];assert.equal(row.worldSha256,digest(w));
    assert.equal(row.reached,w.golem.expectedReach);
    assert.equal(row.result.status,row.reached?'done':'timed_out');
    assert.ok(Math.hypot(...['x','y','z'].map(k=>row.serverPosition[k]-row.ownerPosition[k]))<.15);
    if(row.reached) {
      assert.equal(row.result.code,'arrived');
      assert.ok(Math.hypot(...['x','y','z'].map((k,j)=>row.serverPosition[k]-w.goal[j]))<=1.05);
      assert.deepEqual(row.result.evidence.pos,Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(row.serverPosition[k])])));
    }
  }
  assert.equal(r.rows.find(n=>n.world==='claim-edge').claimProbe.code,'not_in_claim');
  const bridge=r.rows.find(n=>n.world==='bridge-gap');
  assert.equal(bridge.prelude.length,4);assert.ok(bridge.prelude.every(n=>n.status==='done'));
});
test('check command verifies checked-in files without server, rewriting, or network',()=>{
  const run=spawnSync(process.execPath,['driver/bench/paths.mjs','--check'],{cwd:new URL('../../',import.meta.url),encoding:'utf8',timeout:30000});
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/PASS 10\/10 reference paths/);
});
