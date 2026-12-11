import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {walkWaypoints} from './walk-waypoints.mjs';
class Vec{constructor(x,y,z){Object.assign(this,{x,y,z});}}
test('physics ticks turn before slow observation resumes; cleanup removes steering',()=>{
 const bot=new EventEmitter(),looks=[],controls=[];
 bot.entity={position:new Vec(0,78,0),height:1.8};
 bot.lookAt=(v,force)=>{assert.equal(force,true);looks.push(v);return Promise.resolve();};
 bot.setControlState=(...x)=>controls.push(x);bot.clearControlStates=()=>controls.push(['clear']);
 const stop=walkWaypoints(bot,[{x:5,z:0},{x:5,z:5},{x:-5,z:5}]);
 assert.equal(looks.at(-1).z,0);
 // No RCON sample between these two native ticks.
 bot.entity.position=new Vec(4.8,78,0);bot.emit('physicsTick');
 assert.equal(looks.at(-1).z,5);
 bot.entity.position=new Vec(5,78,4.8);bot.emit('physicsTick');
 assert.equal(looks.at(-1).x,-5);
 stop();assert.equal(bot.listenerCount('physicsTick'),0);const count=looks.length;bot.emit('physicsTick');assert.equal(looks.length,count);
 assert.deepEqual(controls,[['forward',true],['clear']]);
});
