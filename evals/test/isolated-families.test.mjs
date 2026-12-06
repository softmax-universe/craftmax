import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { SavedHost } from '../jobs/small-saved-paper.mjs';
import { plot, relocate, contains } from '../jobs/plots.mjs';
import { validateCorpus } from '../jobs/score.mjs';
import { openFamilyPaper } from '../jobs/family-paper.mjs';
import { openIsolatedPaper } from '../jobs/isolated-paper.mjs';

test('full family entrypoint is exactly the single isolated connector host',()=>{
 assert.equal(openFamilyPaper,openIsolatedPaper);
});
test('all 29 authored tasks relocate reversibly without changing scores or foreign markers',async()=>{
 const tasks=(await Promise.all(['tasks','mine-tasks','build-tasks','small-saved-tasks','fault-tasks'].map(async name=>JSON.parse(await readFile(new URL(`../jobs/${name}.json`,import.meta.url))).tasks))).flat();
 validateCorpus({version:1,tasks});assert.equal(tasks.length,29);assert.equal(new Set(tasks.map(t=>t.id)).size,29);
 for(let slot=0;slot<4;slot++)for(const task of tasks){
  const p=plot(slot),before=structuredClone(task),moved=relocate(task,p);
  assert.deepEqual(relocate(moved,p,-1),task);assert.deepEqual(task,before);
  assert.deepEqual(moved.budget,task.budget);
  for(const b of moved.world.blocks??[])assert.equal(contains(p.claim,b),b.x!==p.x+8);
 }
});
test('actual follow executor checks only leased plot and all three positions',async()=>{
 const commands=[],position={x:192,y:79,z:0},events=[];
 const h=Object.create(SavedHost.prototype);
 const f={p:plot(1),body:'h_slot',e:{uuid:'entity-slot'},o:{bot:{entity:{position}},entityByUuid:()=>({position}),blockAt:(x,y,z)=>{assert.deepEqual([x,y,z],[192,77,0]);return 'stone';}},r:{async run(cmd){commands.push(cmd);if(cmd.startsWith('data get entity'))return '[192.0d, 79.0d, 0.0d]';assert.equal(cmd,'execute if block 192 77 0 minecraft:stone');return 'Test passed';}},c:{violations:[],async act(){return {result:{status:'done',code:'deadline_reached',evidence:{pos:position}}};}}};
 Object.assign(h,{f,task:{world:{fault:'none'},budget:{actions:10,wallMs:10000}},started:performance.now(),attempts:[],results:[],states:[{pos:position,owner:{online:true,pos:position}}],followSamples:[],event(e){events.push(e);}});
 await h.execute({kind:'mc.follow',body:f.body,payload:{},correlation_id:'follow'});
 assert.equal(h.followSamples.length,1);assert.equal(events.length,1);
 assert.ok(!commands.some(cmd=>cmd.includes('block 0 77 0')));
 f.o.entityByUuid=()=>({position:{x:192,y:79,z:3}});
 // Fail immediately at owner distance rather than a polling timeout.
 f.o.bot.entity.position={x:400,y:79,z:0};
 await assert.rejects(h.execute({kind:'mc.follow',body:f.body,payload:{}}),/position disagreement/);
});

test('actual small saved executor kills only the slot name and requires real rejected receipt',async()=>{
 for(const [fault,kind] of [['kill-before-dig','mc.dig'],['kill-before-follow','mc.follow']]){
  const commands=[],events=[];
  const h=Object.create(SavedHost.prototype);
  Object.assign(h,{task:{world:{fault},budget:{actions:10,wallMs:10000}},started:performance.now(),attempts:[],results:[],memory:{available:false},check(){},event(e){events.push(e);},f:{body:'slot-body',helperName:'JobPip3',r:{async run(cmd){commands.push(cmd);return 'killed JobPip3';}},c:{async act(op,body){assert.equal(op,kind);assert.equal(body,'slot-body');return {result:{status:'rejected',code:'killed'}};}}}});
  await h.execute({kind,body:'slot-body',payload:{},correlation_id:'receipt'});
  assert.deepEqual(commands,['helper kill JobPip3']);assert.equal(events[0].payload.code,'killed');
  h.f.c.act=async()=>({result:{status:'done',code:'broken'}});
  await assert.rejects(h.execute({kind,body:'slot-body',payload:{}}));
 }
});
