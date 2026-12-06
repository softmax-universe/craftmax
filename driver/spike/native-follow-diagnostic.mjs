// Repeated real follow observations, NOT a six-suite acceptance substitute.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,serverPos,sleep,distance} from '../conformance/fixture.mjs';
for(let attempt=0;attempt<8;attempt++) test(`native follow three-view diagnostic ${attempt+1}`,async t=>{
 const f=await fixture(t),player=f.data.owner.player;
 assert.equal((await f.c.act('mc.goto',f.body,{player})).result.code,'arrived');
 const start=Date.now(),pending=f.c.act('mc.follow',f.body,{player,dist:3,seconds:4},{deadline_s:6});
 // Observe any pending failure even when the strict sample assertion rejects.
 pending.catch(()=>{});
 f.o.bot.setControlState('forward',true);
 try {
  for(let i=0;i<6;i++) {
   await sleep(200);
   const server=await serverPos(f),owner=f.o.bot.entity.position.clone(),seen=f.o.entityByUuid(f.e.uuid).position.clone();
   console.log('FOLLOW_SAMPLE '+JSON.stringify({attempt:attempt+1,i,elapsed:Date.now()-start,server,owner,seen,actor:f.actor.bot.entity.position,actorOwner:f.actor.bot.players[player]?.entity?.position,serverDistance:distance(server,owner),seenDistance:distance(seen,owner)}));
   assert.ok(distance(server,owner)<=3.6,'strict RCON moving-owner bound');
   assert.ok(distance(seen,owner)<=3.6,'strict owner-observed moving-owner bound');
  }
 } finally { f.o.bot.setControlState('forward',false); }
 const r=await pending;assert.equal(r.result.status,'done');assert.equal(r.result.code,'deadline_reached');
});
