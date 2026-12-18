// Real creative Fabric water regression; RCON only sets up and verifies the scene.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, until} from '../conformance/fixture.mjs';

test('creative basin fill works around an owner and normalizes flowing water', async t => {
  const f=await fixture(t);
  assert.equal(f.data.capabilities.creative,true,'requires creative-sandbox Fabric');
  await f.r.run('fill 2 78 -2 6 78 2 stone_bricks');
  await f.r.run('fill 2 79 -2 6 79 2 stone_bricks');
  await f.r.run('fill 3 79 -1 5 79 1 air');
  await f.r.run('setblock 4 79 0 stone_bricks');
  // A stable, face-connected flowing strip. Pausing native ticks during this
  // direct action would hide the interaction we are testing, so leave them on.
  await f.r.run('setblock 3 79 -1 water[level=0]');
  await f.r.run('tp Owner 3.5 79 -0.5');
  await f.r.run(`tp ${f.e.uuid} 4.5 81.5 0.5`);
  const response=await f.c.act('mc.fill_area',f.body,{
    x:3,y:79,z:-1,x2:5,y2:79,z2:1,block:'minecraft:water'
  },{deadline_s:30});
  assert.equal(response.result.status,'done',JSON.stringify(response.result));
  assert.equal(response.result.code,'area_filled');
  for(let x=3;x<=5;x++) for(let z=-1;z<=1;z++) {
    const block=x===4 && z===0?'stone_bricks':'water[level=0]';
    assert.match(await f.r.run(`execute if block ${x} 79 ${z} minecraft:${block}`),/Test passed/);
  }
  await until(()=>f.o.blockAt(3,79,-1)==='water');
  assert.deepEqual(f.c.violations,[]);
});
