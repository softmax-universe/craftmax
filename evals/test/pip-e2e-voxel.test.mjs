import test from 'node:test';
import assert from 'node:assert/strict';
import { awaitWriterIdle, verifyVoxelDiff, verifyVoxelSnapshot } from '../pip-e2e/live.mjs';
import { readFileSync } from 'node:fs';
import { fixture, until } from '../../driver/conformance/fixture.mjs';
import { Connector } from '../../connector/index.mjs';

test('owned Paper writer closure and block-state negative controls (not AIDE acceptance)',
 {skip:process.env.PIP_E2E_PAPER!=='1',timeout:60000},async t=>{
 const f=await fixture(t);
 f.c.close();await f.c.whenClosed();
 const c=new Connector({servers:[{id:'pip-proof',url:`ws://127.0.0.1:${process.env.ADAPTER_PORT}`,
  token:readFileSync(process.env.ADAPTER_TOKEN_FILE,'utf8').trim()}]});
 t.after(()=>c.stop());c.start();await until(()=>c.routes.has(f.body));
 const active=c.act('mc.follow',f.body,{player:f.data.owner.player,dist:3,seconds:60},{deadline_s:60});
 await until(async()=> /tasks=1\b/.test(await f.r.run('helper status')));
 c.stop();await awaitWriterIdle(f.r);
 assert.match(await f.r.run('helper status'),/connected=false helpers=1 tasks=0\b/);
 assert.equal((await active).result.code,'disconnected');
 await f.r.run('setblock 1 78 1 minecraft:oak_door[facing=north,half=lower,open=false]');
 await f.r.run('setblock 2 78 1 minecraft:oak_stairs[facing=east,half=bottom,shape=inner_left,waterlogged=false]');
 const diff=[{x:1,y:78,z:1,after:'minecraft:oak_door',afterProperties:{facing:'north',half:'lower',open:false}},
  {x:2,y:78,z:1,after:'minecraft:oak_stairs',afterProperties:{facing:'east',half:'bottom',shape:'inner_left',waterlogged:false}}];
 assert.equal(await verifyVoxelDiff(f.r,diff),2);
 const stale={bounds:{min:{x:1,y:78,z:1},max:{x:1,y:78,z:1}},
  blocks:[{x:1,y:78,z:1,block:'minecraft:air',properties:{}}]};
 // The client says unchanged air, so its diff is empty. The real server has a door.
 await assert.rejects(verifyVoxelSnapshot(f.r,stale),/voxel mismatch/);
 for(const [index,key,value] of [[0,'open',true],[0,'facing','west'],[1,'shape','outer_right']]){
  const bad=structuredClone(diff[index]);bad.afterProperties[key]=value;
  await assert.rejects(verifyVoxelDiff(f.r,[bad]),/voxel mismatch/);
 }
});

test('writer barrier observes adapter closure AND idle, not elapsed delay',async()=>{
 const statuses=['helper: connected=true helpers=1 tasks=0 tickets=0',
  'helper: connected=false helpers=1 tasks=1 tickets=0',
  'helper: connected=false helpers=1 tasks=0 tickets=0'];
 let calls=0;
 await awaitWriterIdle({run:async command=>{assert.equal(command,'helper status');return statuses[calls++];}});
 assert.equal(calls,3);
});
for(const status of ['helper: connected=true helpers=1 tasks=0 tickets=0',
 'helper: connected=false helpers=1 tasks=1 tickets=0','Unknown command'])test(`writer barrier refuses ${status}`,async()=>{
 await assert.rejects(awaitWriterIdle({run:async()=>status},0),{code:'TIMEOUT'});
});
const cell=properties=>({x:1,y:78,z:-2,after:'minecraft:oak_door',afterProperties:properties});
test('authoritative full-volume check rejects an omitted change even with empty client diff',async()=>{
 const snapshot={bounds:{min:{x:0,y:77,z:0},max:{x:1,y:77,z:0}},blocks:[
  {x:0,y:77,z:0,block:'minecraft:stone',properties:{}},{x:1,y:77,z:0,block:'minecraft:stone',properties:{}}]};
 const commands=[];
 await assert.rejects(verifyVoxelSnapshot({run:async command=>{commands.push(command);return command.includes(' 1 77 0 ')?'Test failed':'Test passed';}},snapshot),/voxel mismatch/);
 assert.equal(commands.length,2);
 let calls=0;const missing=structuredClone(snapshot);missing.blocks.pop();
 await assert.rejects(verifyVoxelSnapshot({run:async()=>{calls++;}},missing),/Incomplete/);assert.equal(calls,0);
});
test('RCON verifies complete final door and stair properties, including property-only changes',async()=>{
 const commands=[];
 const diff=[cell({facing:'north',open:false,half:'lower'}),
  {...cell({shape:'inner_left',half:'bottom',facing:'east',waterlogged:false}),after:'minecraft:oak_stairs'}];
 assert.equal(await verifyVoxelDiff({run:async c=>{commands.push(c);return 'Test passed';}},diff),2);
 assert.deepEqual(commands,[
  'execute if block 1 78 -2 minecraft:oak_door[facing=north,half=lower,open=false]',
  'execute if block 1 78 -2 minecraft:oak_stairs[facing=east,half=bottom,shape=inner_left,waterlogged=false]']);
});
for(const properties of [{open:true},{facing:'west'},{shape:'outer_right'}])test(`RCON state mismatch fails ${JSON.stringify(properties)}`,async()=>{
 await assert.rejects(verifyVoxelDiff({run:async()=> 'Test failed'},[cell(properties)]),/voxel mismatch/);
});
test('RCON rejects invalid predicates before issuing any commands',async()=>{
 for(const bad of [cell(undefined),cell([]),cell({open:'false] run stop'}),cell({'open]':'false'}),
  {...cell({}),x:1.5},{...cell({}),after:'minecraft:air run stop'}]){
  let calls=0;
  await assert.rejects(verifyVoxelDiff({run:async()=>{calls++;}},[cell({}),bad]),/voxel|property/);
  assert.equal(calls,0);
 }
});
