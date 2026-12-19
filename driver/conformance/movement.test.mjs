import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, agree, idleState, serverPos, sleep, distance, until } from './fixture.mjs';
import { arrivalTarget, bodyProfile } from './capabilities.mjs';

test('goto reaches its radius and state agrees with both independent world views',async t=>{
  const f=await fixture(t); const target=arrivalTarget(f.data,{x:15,y:78,z:0},82);
  const r=await f.c.act('mc.goto',f.body,{...target,r:2});
  assert.equal(r.result.status,'done'); assert.equal(r.result.code,'arrived');
  await agree(f,target,2.05);
  // Idle notifications queued before goto are valid historical observations, not
  // its terminal state. Wait for the exact receipt position without changing the
  // observation deadline or either independent world-view assertion.
  const state=(await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body &&
    m.params.data.task===null && distance(m.params.data.pos,r.result.evidence.pos)===0)).params.data;
  assert.deepEqual(state.pos,r.result.evidence.pos);
  await agree(f,state.pos);
});

test('implicit-owner goto and follow track only the moving owner for the requested duration',async t=>{
  const f=await fixture(t),player=f.data.owner.player;
  assert.equal((await f.c.act('mc.goto',f.body,{})).result.code,'arrived');
  assert.equal((await idleState(f)).owner.player,player);
  const start=Date.now(); const follow=f.c.act('mc.follow',f.body,{dist:3,seconds:4},{deadline_s:6});
  // Actual owner movement packets, not a wire-only fake position.
  f.o.bot.setControlState('forward',true);
  try {
    for(let i=0;i<6;i++) {
      await sleep(200);
      const server=await serverPos(f), owner=f.o.bot.entity.position;
      assert.ok(distance(server,owner)<=3.6,`RCON sees helper within follow distance of moving owner: helper=${JSON.stringify(server)} owner=${JSON.stringify(owner)} elapsed=${Date.now()-start}ms`);
      const seen=f.o.entityByUuid(f.e.uuid).position;
      assert.ok(distance(seen,owner)<=3.6,`owner sees helper keeping up: helper=${JSON.stringify(seen)} owner=${JSON.stringify(owner)} server=${JSON.stringify(server)} elapsed=${Date.now()-start}ms`);
    }
  } finally { f.o.bot.setControlState('forward',false); }
  const r=await follow;
  assert.equal(r.result.status,'done'); assert.equal(r.result.code,'deadline_reached');
  assert.ok(Date.now()-start>=3900 && Date.now()-start<5500);
  const owner=f.o.bot.entity.position;
  const pos=await agree(f,r.result.evidence.pos);
  assert.ok(distance(pos,owner)<=3.1,`not following owner: ${distance(pos,owner)}`);
  assert.ok(distance(owner,{x:0,y:78,z:0})>3,'owner really moved');
});

test('stop cancels the running task exactly once and both views see a stationary body',async t=>{
  const f=await fixture(t);
  const target=arrivalTarget(f.data,{x:22,y:78,z:22},100);
  const pending=f.c.act('mc.goto',f.body,target,{id:'moving'});
  await sleep(300);
  const stop=await f.c.act('mc.stop',f.body);
  assert.deepEqual(stop.result.evidence,{cancelled:'moving'});
  const cancelled=await pending; assert.equal(cancelled.result.status,'cancelled'); assert.equal(cancelled.result.code,'stopped');
  const at=await serverPos(f); await sleep(600); await agree(f,at,0.15);
  await assert.rejects(f.c.next(m=>m.id==='moving',{timeoutMs:250}),/no matching message/);
  const idle=await f.c.act('mc.stop',f.body); assert.deepEqual(idle.result.evidence,{cancelled:null});
});

test('an enclosed body exhausts flight search or reports walking stuck until deadline',async t=>{
  const f=await fixture(t); const at=await serverPos(f);
  // A sealed 3x3 room around the body; owner and RCON both see its enclosing wall.
  const x=Math.floor(at.x),y=Math.floor(at.y),z=Math.floor(at.z);
  await f.r.run(`fill ${x-1} ${y-1} ${z-1} ${x+1} ${y+2} ${z+1} glass hollow`);
  await until(()=>f.o.blockAt(x+1,y,z)==='glass');
  assert.match(await f.r.run(`execute if block ${x+1} ${y} ${z} glass`),/Test passed/);
  const start=Date.now(); const pending=f.c.act('mc.goto',f.body,{x:16,y,z},{id:'stuck',deadline_s:5});
  let result;
  if(bodyProfile(f.data).moves==='fly') {
    result=await pending;
    assert.equal(result.result.status,'failed'); assert.equal(result.result.code,'no_path');
    assert.ok(Date.now()-start<4900,'flight search terminates before the five-second deadline');
    await assert.rejects(f.c.next(m=>m.id==='stuck',{timeoutMs:250}),/no matching message/);
  } else {
    const stuck=await f.c.next(m=>m.method==='mc.stuck');
    assert.equal(stuck.params.data.task,'stuck'); assert.ok(Date.now()-start>=2900);
    assert.ok(!f.c.inbox.some(m=>m.id==='stuck'),'stuck is not completion');
    result=await pending; assert.equal(result.result.status,'timed_out');
  }
  const end=await agree(f,result.result.evidence.pos);
  assert.ok(end.x>x && end.x<x+1 && end.z>z && end.z<z+1 && end.y<y+2,'body stayed inside sealed room');
  await sleep(300); await agree(f,end,0.15);
});

test('roam and unavailable-target gates reject movement without any world effect',async t=>{
  const f=await fixture(t),at=await serverPos(f);
  assert.equal((await f.c.act('mc.goto',f.body,{x:200,y:80,z:0})).result.code,'not_in_claim');
  const other=await f.c.act('mc.follow',f.body,{player:'p_stranger',dist:3,seconds:1});
  assert.equal(other.result.status,'failed');
  assert.equal(other.result.code,'no_path');
  await agree(f,at,0.15);
});
