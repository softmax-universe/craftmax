import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

test('native zero-velocity cleanup needs fresh physics before grounded readmission',()=>{
  const registry=require('prismarine-registry')('1.21.8'),{Vec3}=require('vec3');
  const Block=require('prismarine-block')(registry),{PlayerState}=require('prismarine-physics');
  const bot=new EventEmitter();bot._client=new EventEmitter();bot._client.write=()=>{};
  Object.assign(bot,{registry,version:'1.21.8',supportFeature:n=>registry.supportFeature(n),inventory:{slots:Array(46).fill(null)},health:20,game:{gameMode:'survival'},
    entity:{id:1,position:new Vec3(.5,77,.5),velocity:new Vec3(0,0,0),onGround:true,yaw:0,pitch:0,effects:{},attributes:{}},
    blockAt:p=>{const b=Block.fromStateId(p.y<77?registry.blocksByName.stone.defaultState:registry.blocksByName.air.defaultState,0);b.position=p.floored();return b;}});
  require('mineflayer/lib/plugins/physics.js')(bot,{});
  const step=()=>bot.physics.simulatePlayer(new PlayerState(bot,bot.controlState),{getBlock:p=>bot.blockAt(p)}).apply(bot);
  // Exactly the post-cleanup state: no manufactured grounding or pose update.
  step();
  assert.equal(bot.entity.onGround,false);
  assert.deepEqual(bot.entity.position,new Vec3(.5,77,.5));
  assert(bot.entity.velocity.y<0);
  step();
  assert.equal(bot.entity.onGround,true);
  assert.deepEqual(bot.entity.position,new Vec3(.5,77,.5));
  step();assert.equal(bot.entity.onGround,true);
});
