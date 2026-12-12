// Native adapter smoke: observed names/IDs, entity following and creative travel.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, until, serverPos, distance, sleep} from '../conformance/fixture.mjs';

test('named entity is recognized in query/state and followed as it moves', async t => {
  const f=await fixture(t);
  const tag='craftmax_follow_smoke';
  t.after(async()=>{await f.r.run(`kill @e[tag=${tag}]`).catch(()=>{});});
  await f.r.run(`summon allay 8 80 0 {NoAI:1b,NoGravity:1b,Tags:["${tag}"],CustomName:{text:"[AI] Dot"}}`);
  let dot;
  await until(async()=>{
    const r=await f.c.act('mc.query',f.body,{what:'entities'});
    dot=r.result.evidence.entities.find(e=>e.name==='[AI] Dot');
    return dot;
  });
  assert.match(dot.entity,/^e_/);
  const state=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body && m.params.data.entities.some(e=>e.entity===dot.entity));
  assert.equal(state.params.data.entities.find(e=>e.entity===dot.entity).name,'[AI] Dot');
  const pending=f.c.act('mc.follow',f.body,{entity:dot.entity,dist:2,seconds:5},{deadline_s:7});
  await sleep(1800);
  assert.ok(distance(await serverPos(f),dot.pos)<=2.3);
  await f.r.run(`tp @e[tag=${tag}] 16 80 0`);
  await sleep(1800);
  assert.ok(distance(await serverPos(f),{x:16,y:80,z:0})<=2.3);
  assert.equal((await pending).result.code,'deadline_reached');
  assert.deepEqual(f.c.violations,[]);
});

test('creative sandbox goto crosses many former claim widths in one action',async t=>{
  const f=await fixture(t);
  assert.equal(f.data.capabilities.creative,true,'run with creative-helper=true, enforce-claims=false');
  const target={x:256,y:100,z:256};
  const r=await f.c.act('mc.goto',f.body,{...target,r:2},{deadline_s:10});
  assert.equal(r.result.code,'arrived');
  assert.ok(distance(await serverPos(f),target)<=2.1);
  assert.deepEqual(f.c.violations,[]);
});

test('creative walker never fast-travels into distant unsupported air',async t=>{
  const f=await fixture(t,{kind:'golem'});
  assert.equal(f.data.capabilities.creative,true,'run with creative-helper=true, enforce-claims=false');
  const start=await serverPos(f),target={x:100,y:180,z:100,r:1};
  const result=(await f.c.act('mc.goto',f.body,target,{deadline_s:3})).result;
  assert.notEqual(result.code,'arrived');
  const end=await serverPos(f);
  assert.ok(end.y<90,'walker must remain supported, not teleport into air');
  assert.ok(distance(end,target)>32);
  assert.ok(distance(start,end)<32);
});
