import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, connector, command, until, agree, idleState, restart, sleep } from './fixture.mjs';

test('spawn announces a schema-valid body and the owner and server see its AI tag', async t=>{
  const f=await fixture(t);
  assert.match(f.body,/^h_/); assert.equal(f.data.kind,'allay');
  assert.equal(f.data.name,'[AI] Pip'); assert.match(f.data.owner.player,/^p_/);
  for(const op of ['mc.goto','mc.follow','mc.stop','mc.dig','mc.place','mc.query','mc.reply']) assert.ok(f.data.capabilities.ops.includes(op));
  assert.equal(f.data.capabilities.moves,'fly');
  assert.equal(f.o.customName(f.e),'[AI] Pip');
  assert.match(await f.r.run(`data get entity ${f.e.uuid} CustomName`),/\[AI\] Pip/);
  await agree(f,f.data.pos);
  const state=f.initialState;
  assert.deepEqual(state.pos,f.data.pos); assert.equal(state.hp,20); assert.deepEqual(state.inventory,[]);
});

test('every hello re-announces the same body, without spawning another entity', async t=>{
  const f=await fixture(t); const uuid=f.e.uuid;
  f.c.close(); f.c=await connector();
  const m=await f.c.next(m=>m.method==='body.appeared');
  assert.equal(m.params.body,f.body); assert.equal(m.params.seq,1);
  assert.deepEqual(m.params.data,f.data);
  assert.equal(f.o.entities('allay').filter(e=>f.o.customName(e)==='[AI] Pip').length,1);
  assert.equal(f.o.entityByUuid(uuid).uuid,uuid); await agree(f,m.params.data.pos);
});

test('owner cannot spawn a duplicate or an unapproved name; dismiss removes all three views', async t=>{
  const f=await fixture(t);
  await command(f.o,'/helper spawn Dot','already has');
  await assert.rejects(f.c.next(m=>m.method==='body.appeared',{timeoutMs:300}),/no matching message/);
  assert.equal(f.o.entities('allay').filter(e=>f.o.customName(e)==='[AI] Pip').length,1);
  await command(f.o,'/helper dismiss','dismissed');
  const gone=await f.c.next(m=>m.method==='body.gone');
  assert.equal(gone.params.body,f.body); assert.equal(gone.params.data.reason,'removed');
  await until(()=>!f.o.entityByUuid(f.e.uuid));
  assert.match(await f.r.run(`data get entity ${f.e.uuid} Pos`),/No entity was found/);
  const r=await f.c.act('mc.stop',f.body); assert.equal(r.result.code,'unknown_body');
  await command(f.o,'/helper spawn NotApproved','not approved');
  await sleep(200); assert.equal(f.o.entities('allay').filter(e=>f.o.customName(e)==='[AI] NotApproved').length,0);
});

test('real Paper restart preserves helper ID, player pseudonym, entity UUID and name', {timeout:180000},async t=>{
  const f=await fixture(t); const uuid=f.e.uuid;
  const moved=await f.c.act('mc.goto',f.body,{x:21,y:82,z:21});
  assert.equal(moved.result.code,'arrived');
  const before=await agree(f,moved.result.evidence.pos);
  assert.ok(before.x>=16 && before.z>=16,'helper crossed both chunk boundaries');
  // Move the owner beyond view/simulation distance; restoration must use the helper index.
  await f.r.run('tp Owner 1000 80 1000');
  await f.r.run('save-all flush');
  await restart(f);
  const m=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.equal(m.params.data.owner.player,f.data.owner.player);
  assert.equal(m.params.data.name,f.data.name);
  await f.r.run('tp Owner 0 78 0');
  f.e=await until(()=>f.o.entityByUuid(uuid));
  assert.equal(f.o.customName(f.e),f.data.name); await agree(f,before,0.15);
  // The persisted registry also retains the ownership gate, not just the visual tag.
  await command(f.o,'/helper spawn Dot','already has');
});
