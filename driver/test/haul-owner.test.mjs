import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ownerChest } from '../conformance/haul-owner-fixture.mjs';

const p={x:-6,y:78,z:0};
class Vec {constructor(x,y,z){Object.assign(this,{x,y,z});}}
function fixture(run) {
  const bot=new EventEmitter();let opened=0,closed=0;
  bot.entity={position:new Vec(-6,78,-2)}; // Already satisfies the old X predicate.
  bot.blockAt=()=>({name:'chest'});
  bot.openContainer=async()=>{opened++;return {containerItems:()=>[{slot:0,name:'dirt',count:3}],close:async()=>{closed++;}};};
  return {o:{bot},r:{run:()=>run(bot)},counts:()=>({opened,closed})};
}
const expected=[{slot:0,item:'minecraft:dirt',count:3}];
test('haul owner inspection waits for a fresh teleport ACK at unchanged coordinates',async()=>{
  let ack;const f=fixture(async bot=>{ack=()=>bot.emit('forcedMove');});
  // RCON completes before the separate game connection receives the teleport.
  // Old code therefore opens immediately because the previous position matches.
  const pending=ownerChest(f,p,expected);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.counts(),{opened:0,closed:0});
  ack();await pending;
  assert.deepEqual(f.counts(),{opened:1,closed:1});
  assert.equal(f.o.bot.listenerCount('forcedMove'),0);
});
test('haul owner inspection fails closed on a missing fresh teleport ACK',async()=>{
  const f=fixture(async()=>{});
  await assert.rejects(ownerChest(f,p,expected,20),{name:'AbortError'});
  assert.deepEqual(f.counts(),{opened:0,closed:0});
  assert.equal(f.o.bot.listenerCount('forcedMove'),0);
});
test('haul owner inspection cleans listener on RCON failure',async()=>{
  const f=fixture(async()=>{throw new Error('RCON failed');});
  await assert.rejects(ownerChest(f,p,expected),/RCON failed/);
  assert.equal(f.o.bot.listenerCount('forcedMove'),0);
  assert.deepEqual(f.counts(),{opened:0,closed:0});
});
test('haul owner inspection propagates an evidence-read failure and closes the window',async()=>{
  const f=fixture(async bot=>{bot.emit('forcedMove');});
  const win={containerItems:()=>{throw new Error('invalid owner evidence');},close:async()=>{f.didClose=true;}};
  f.o.bot.openContainer=async()=>win;
  await assert.rejects(ownerChest(f,p,expected),/invalid owner evidence/);
  assert.equal(f.didClose,true);
});
