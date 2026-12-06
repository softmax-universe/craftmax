import test from 'node:test';
import assert from 'node:assert/strict';
import {atSpawnPosition} from '../jobs/spawn-position.mjs';
for(const initial of [true,false]) {
  test(`spawn arrangement waits for XYZ and restores physics=${initial}`,async()=>{
    const target={x:2.5,y:80.1,z:.5};
    const bot={physicsEnabled:initial,entity:{position:{x:target.x,y:78,z:0}}};
    const r={async run(line){
      assert.equal(line,'tp Owner 2.5 80.1 0.5');assert.equal(bot.physicsEnabled,false);
      setTimeout(()=>{bot.entity.position={...target};},60);
    }};
    const result=await atSpawnPosition({o:{bot},r,ownerName:'Owner'},target,async()=>{
      assert.deepEqual(bot.entity.position,target);assert.equal(bot.physicsEnabled,false);
      await new Promise(resolve=>setTimeout(resolve,60));
      assert.equal(bot.physicsEnabled,false);return 'spawned';
    });
    assert.equal(result,'spawned');assert.equal(bot.physicsEnabled,initial);
  });
  for(const stage of ['teleport','spawn'])test(`spawn arrangement restores physics=${initial} after ${stage} failure`,async()=>{
    const target={x:0,y:80.1,z:0},bot={physicsEnabled:initial,entity:{position:target}};
    const r={async run(){if(stage==='teleport')throw Error('teleport failed');}};
    await assert.rejects(atSpawnPosition({o:{bot},r,ownerName:'Owner'},target,async()=>{throw Error('spawn failed');}),new RegExp(`${stage} failed`));
    assert.equal(bot.physicsEnabled,initial);
  });
}
