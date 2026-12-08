import { test } from 'node:test';
import { arrivalTarget } from './capabilities.mjs';
import assert from 'node:assert/strict';
import { fixture, agree, idleState, serverPos, sleep } from './fixture.mjs';

test('a duplicate in-flight ID and a replayed completed ID move the body only once',async t=>{
  const f=await fixture(t), target=arrivalTarget(f.data,{x:16,y:78,z:0},80);
  const pending=f.c.act('mc.goto',f.body,target,{id:'once',deadline_s:10});
  f.c.sendRaw({jsonrpc:'2.0',id:'once',method:'mc.goto',params:{body:f.body,deadline_s:10,args:target}});
  const first=await pending;
  assert.equal(first.result.code,'arrived');
  await agree(f,target,1.1);
  const stopped=await serverPos(f);
  f.c.inbox=[]; // a replay must produce a fresh post-result state, not reuse the first one
  assert.deepEqual(await f.c.act('mc.goto',f.body,{x:-16,y:85,z:0},{id:'once'}),first);
  await sleep(400); await agree(f,stopped,0.15);
  await assert.rejects(f.c.next(m=>m.id==='once',{timeoutMs:300}),/no matching message/);
  const state=await idleState(f); assert.deepEqual(state.pos,first.result.evidence.pos);
});

test('second task is busy while advertised instant actions remain available without world changes',async t=>{
  const f=await fixture(t);
  const pending=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:2,seconds:2},{deadline_s:5});
  const busy=await f.c.act('mc.goto',f.body,{x:20,y:80,z:0});
  assert.equal(busy.result.status,'rejected'); assert.equal(busy.result.code,'busy');
  assert.ok(f.data.capabilities.ops.includes('mc.reply'));
  const reply=await f.c.act('mc.reply',f.body,{text:'Still available during a task.'});
  assert.equal(reply.result.code,'shown');
  assert.equal((await f.c.act('mc.query',f.body,{what:'inventory'})).result.code,'queried');
  assert.equal((await pending).result.code,'deadline_reached');
  const state=await idleState(f); await agree(f,state.pos);
  assert.ok((await serverPos(f)).x<5,'rejected goto did not run');
});

test('short deadline times out once, holds position and frees the task slot',async t=>{
  const f=await fixture(t);
  const start=Date.now();
  const r=await f.c.act('mc.goto',f.body,arrivalTarget(f.data,{x:23,y:78,z:23},110),{deadline_s:1,id:'deadline'});
  assert.equal(r.result.status,'timed_out'); assert.equal(r.result.code,'deadline');
  assert.ok(Date.now()-start>=900); assert.ok(Date.now()-start<2500);
  const at=await serverPos(f);
  // Wire positions are floored block cells, not points within a radius-1.5 sphere.
  // Require exact cell equality AND independent physical position agreement.
  assert.deepEqual(r.result.evidence.pos,Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(at[k])])));
  await agree(f,at,0.15);
  await sleep(400); await agree(f,at,0.15);
  await assert.rejects(f.c.next(m=>m.id==='deadline',{timeoutMs:200}),/no matching message/);
  assert.equal((await f.c.act('mc.goto',f.body,arrivalTarget(f.data,{x:0,y:78,z:0},80))).result.code,'arrived');
});
