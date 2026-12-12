import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, serverPos, until, sleep, restart, distance, command } from './fixture.mjs';

async function agree(f,expected,radius=1.5) {
  const server=await serverPos(f);
  assert.ok(distance(server,expected)<=radius,`server ${JSON.stringify(server)} vs ${JSON.stringify(expected)}`);
  await until(()=>distance(f.o.entityByUuid(f.e.uuid).position,server)<.15);
  assert.deepEqual(f.c.violations,[]);
}
async function act(f, op, args={}, options={}) {
  const reply=await f.c.act(op,f.body,args,options);
  assert.ok(reply.result,JSON.stringify(reply));
  const r=reply.result;
  assert.equal(r.status,'done',`${op} ${JSON.stringify(args)}: ${JSON.stringify(r)} at ${JSON.stringify(await serverPos(f))}`);
  return r;
}
async function go(f,x,y,z) {
  const r=await act(f,'mc.goto',{x:Math.floor(x),y,z:Math.floor(z),r:1},{deadline_s:15});
  assert.equal(r.code,'arrived'); await agree(f,{x:Math.floor(x),y,z:Math.floor(z)},1.05);
}
async function inventory(f) { return (await act(f,'mc.query',{what:'inventory'})).evidence.inventory; }
function count(inv) { return inv.reduce((n,s)=>n+s.count,0); }
async function rigCount(f) {
  const reply = await f.r.run(`execute as @e[type=minecraft:block_display,nbt={BukkitValues:{\"craftmaxadapter:helper_id\":\"${f.body}\"}}] run data get entity @s BukkitValues`);
  return (reply.match(/craftmaxadapter:golem_part/g) ?? []).length;
}
async function dig(f,x,y,z) {
  await act(f,'mc.dig',{x,y,z,expectedBlock:'minecraft:dirt'});
  assert.match(await f.r.run(`execute if block ${x} ${y} ${z} air`),/Test passed/);
  await until(()=>f.o.blockAt(x,y,z)==='air');
}

test('Silicon rig fits a one-by-two doorway and stays out of perception', async t => {
  const f = await fixture(t, {kind:'golem'});
  assert.match(await f.r.run(`attribute ${f.e.uuid} minecraft:scale base get`), /0\.4/);
  await f.r.run('fill 3 78 -8 3 80 7 stone');
  await f.r.run('fill 3 78 0 3 79 0 air');
  await f.r.run(`tp ${f.e.uuid} 0.5 78 0.5`);
  await go(f,5,78,0);
  assert.ok((await serverPos(f)).x > 3);
  const observed = await act(f,'mc.query',{what:'entities'});
  assert.ok(observed.evidence.entities.every(e => e.kind !== 'minecraft:block_display'));
  assert.match(await f.r.run(`execute if entity @e[type=minecraft:block_display,nbt={BukkitValues:{\"craftmaxadapter:helper_id\":\"${f.body}\"}}]`), /Test passed/);
});

test('low-eye walker sees exposed floor surfaces but not buried blocks; action LOS stays strict',async t=>{
  const f=await fixture(t,{kind:'golem'});
  await f.r.run(`tp ${f.e.uuid} 0.5 78 0.5`);
  await until(async()=>distance(await serverPos(f),{x:.5,y:78,z:.5})<.05);
  await f.r.run('setblock 0 75 0 diamond_block');
  const observed=(await act(f,'mc.query',{what:'nearest_blocks'})).evidence.blocks;
  await f.r.run('setblock 0 75 0 stone');
  assert.ok(observed.some(b=>b.pos.x===4&&b.pos.y===77&&b.pos.z===0&&b.block==='minecraft:stone'),
    'exposed top face supplies actual frontier support evidence');
  assert.ok(!observed.some(b=>b.pos.x===0&&b.pos.y===75&&b.pos.z===0),'surface sampling must not reveal buried material');
  const refused=(await f.c.act('mc.dig',f.body,{x:4,y:77,z:0,expectedBlock:'minecraft:stone'})).result;
  assert.equal(refused.status,'rejected');assert.equal(refused.code,'out_of_reach');
  assert.match(await f.r.run('execute if block 4 77 0 stone'),/Test passed/);
});

test('walker advertises ordinary operations and walks on supported terrain, never into the air',async t=>{
  const f=await fixture(t,{kind:'golem'});
  assert.equal(f.data.kind,'golem'); assert.equal(f.data.capabilities.moves,'walk');
  assert.equal(f.data.capabilities.inventory_stacks,9);
  assert.equal(f.o.customName(f.e),'[AI] Pip');
  assert.match(await f.r.run(`data get entity ${f.e.uuid} CustomName`),/\[AI\] Pip/);
  for(const op of ['mc.goto','mc.dig','mc.place','mc.take','mc.store','mc.pickup']) assert.ok(f.data.capabilities.ops.includes(op));
  await go(f,5.5,78,4.5);
  const unsupported=(await f.c.act('mc.goto',f.body,{x:5,y:82,z:4,r:1},{deadline_s:4})).result;
  assert.equal(unsupported.status,'timed_out'); await agree(f,{x:5,y:78,z:4},1.05);
  const pending=f.c.act('mc.goto',f.body,{x:-15,y:78,z:-15,r:1},{id:'walker-stop',deadline_s:15});
  await sleep(300); await act(f,'mc.stop'); assert.equal((await pending).result.status,'cancelled');
  const stopped=await serverPos(f); await sleep(400); await agree(f,stopped,.15);
});

test('creative walker never fast-travels into distant unsupported air',async t=>{
  if(process.env.CRAFTMAX_CREATIVE_HELPER!=='true')return t.skip('creative fixture required');
  const f=await fixture(t,{kind:'golem'});
  assert.equal(f.data.capabilities.creative,true);
  const start=await serverPos(f),target={x:100,y:180,z:100,r:1};
  const result=(await f.c.act('mc.goto',f.body,target,{deadline_s:3})).result;
  assert.notEqual(result.code,'arrived');
  const end=await serverPos(f);
  assert.ok(end.y<90,'walker must remain supported, not teleport into air');
  assert.ok(distance(end,target)>32);
  assert.ok(distance(start,end)<32);
});

test('walker containers hold nine stacks, select reserve material for blocks/store, and conserve counts',async t=>{
  const f=await fixture(t,{kind:'golem'});
  await f.r.run('setblock 3 78 2 barrel');
  const items=['dirt','stone','cobblestone','oak_planks','glass','gold_block','iron_block','emerald_block','diamond_block'];
  for(let slot=0;slot<items.length;slot++) await f.r.run(`item replace block 3 78 2 container.${slot} with ${items[slot]} 64`);
  for(const item of items) assert.equal((await act(f,'mc.take',{x:3,y:78,z:2,item:`minecraft:${item}`,count:64})).evidence.count,64);
  const inv=await inventory(f); assert.equal(inv.length,9); assert.equal(count(inv),576);
  assert.deepEqual(inv.map(s=>s.item),items.map(s=>`minecraft:${s}`));
  await f.r.run('item replace block 3 78 2 container.0 with netherrack 64');
  const full=(await f.c.act('mc.take',f.body,{x:3,y:78,z:2,item:'minecraft:netherrack',count:1})).result;
  assert.equal(full.code,'inventory_full'); assert.equal(count(await inventory(f)),576);
  assert.match(await f.r.run('data get block 3 78 2 Items[0].count'),/64/);
  await act(f,'mc.place',{x:4,y:78,z:0,block:'minecraft:stone'});
  assert.match(await f.r.run('execute if block 4 78 0 stone'),/Test passed/);
  await until(()=>f.o.blockAt(4,78,0)==='stone');
  assert.equal(count(await inventory(f)),575);
  assert.equal((await act(f,'mc.store',{x:3,y:78,z:2,item:'minecraft:stone',count:64})).evidence.count,63);
  assert.equal(count(await inventory(f)),512);
  await until(()=>f.o.entityByUuid(f.e.uuid).equipment?.[0]?.count===64);
  assert.match(await f.r.run(`data get entity ${f.e.uuid} equipment.mainhand.count`),/64/);
  const denied=(await f.c.act('mc.take',f.body,{x:8,y:78,z:0,item:'minecraft:dirt',count:1})).result;
  assert.equal(denied.code,'not_in_claim'); assert.deepEqual(denied.evidence,{});
});

test('reserve stores expose the actual source item to owner protection and fence detached mutations',async t=>{
  const f=await fixture(t,{kind:'golem'});
  await f.r.run('setblock 3 78 2 barrel');
  for(const [slot,item] of ['dirt','stone'].entries()) {
    await f.r.run(`item replace block 3 78 2 container.${slot} with ${item} 16`);
    await act(f,'mc.take',{x:3,y:78,z:2,item:`minecraft:${item}`,count:16});
  }
  const before=await inventory(f);
  const store=item=>f.c.act('mc.store',f.body,{x:3,y:78,z:2,item:`minecraft:${item}`,count:1});
  await f.r.run('cmprotect stone-deny');
  assert.equal((await store('stone')).result.code,'interrupted');
  assert.match(await f.r.run('cmprotect status'),/click:Owner:MOVE_TO_OTHER_INVENTORY:STONE:1/);
  assert.deepEqual(await inventory(f),before);
  assert.deepEqual((await act(f,'mc.view_container',{x:3,y:78,z:2})).evidence.items,[]);
  await f.r.run('cmprotect stone-deny');
  assert.equal((await store('dirt')).result.code,'stored');
  assert.match(await f.r.run('cmprotect status'),/DIRT:0/);
  const after=await inventory(f);
  await f.r.run('cmprotect reserve-mutate');
  assert.equal((await store('stone')).result.code,'interrupted');
  assert.deepEqual(await inventory(f),after);
  const contents=(await act(f,'mc.view_container',{x:3,y:78,z:2})).evidence.items;
  assert.deepEqual(contents,[{slot:0,item:'minecraft:dirt',count:1}]);
  assert.match(await f.r.run(`data get entity ${f.e.uuid} equipment.mainhand.count`),/15/);
  await until(()=>f.o.entityByUuid(f.e.uuid).equipment?.[0]?.count===15);
  assert.deepEqual(f.c.violations,[]);
});

test('walker identity, kind and reserve inventory persist through a real Paper restart',{timeout:180000},async t=>{
  const f=await fixture(t,{kind:'golem'}), uuid=f.e.uuid;
  await f.r.run('setblock 3 78 2 barrel');
  for(const [slot,item] of ['dirt','stone'].entries()) {
    await f.r.run(`item replace block 3 78 2 container.${slot} with ${item} 64`);
    await act(f,'mc.take',{x:3,y:78,z:2,item:`minecraft:${item}`,count:64});
  }
  assert.equal(await rigCount(f),10);
  await f.r.run('save-all flush'); await restart(f);
  const appeared=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.equal(appeared.params.data.kind,'golem'); assert.deepEqual(appeared.params.data.capabilities,f.data.capabilities);
  f.e=await until(()=>f.o.entityByUuid(uuid));
  assert.equal(count(await inventory(f)),128); assert.equal((await inventory(f)).length,2);
  await go(f,5.5,78,0.5);
  assert.equal(await rigCount(f),10,'restart rebuilds exactly one rig');
  await command(f.o,'/helper dismiss','dismissed');
  assert.equal(await rigCount(f),0,'dismiss removes all display parts');
});

test('golem digs a three-deep quarry and its escape ramp, then walks out without any exterior block change',{timeout:180000},async t=>{
  const f=await fixture(t,{kind:'golem'});
  // Scaffolding supplies untouched terrain, not an excavated pit or ramp.
  await f.r.run('fill -1 74 -1 7 77 1 dirt');
  await f.r.run('tp Owner -4.5 78 0.5');
  await f.r.run(`tp ${f.e.uuid} 0.5 78 0.5`);
  await f.r.run('forceload add 100 100 190 118');
  try {
  const strips=[[-9,73,-9,-9,82,8], [8,73,-9,8,82,8], [-8,73,-9,7,82,-9], [-8,73,8,7,82,8]];
  for(let i=0;i<strips.length;i++) {
    const [x,y,z,X,Y,Z]=strips[i];
    assert.match(await f.r.run(`clone ${x} ${y} ${z} ${X} ${Y} ${Z} ${100+i*25} ${y} 100 replace force`),/Successfully cloned/);
  }
  for(let y=77;y>=75;y--) {
    for(let x=-1;x<=1;x++) for(let z=-1;z<=1;z++) await dig(f,x,y,z);
    await until(async()=>Math.abs((await serverPos(f)).y-y)<.1).catch(async e=>{throw new Error(`layer ${y}: ${JSON.stringify(await serverPos(f))}: ${e.message}`);});
  }
  assert.equal(count(await inventory(f)),27);
  await agree(f,{x:.5,y:75,z:.5},.35);
  // Two-cell treads retain the original 45-block excavation/conservation exam.
  // The narrow base must centre over the riser at x=2; unlike a full-size
  // IronGolem, its footprint cannot stand one block early at x=1.
  for(let y=77;y>=76;y--) for(let z=-1;z<=1;z++) await dig(f,2,y,z);
  await go(f,2,76,0);
  // With the smaller eye height, expose the next tread's lower face first;
  // do not ask the walker to see the upper block through the lower riser.
  for(let y=76;y<=77;y++) for(const z of [0,-1,1]) await dig(f,3,y,z);
  await go(f,3,76,0);
  for(let x=4;x<=5;x++) for(const z of [0,-1,1]) await dig(f,x,77,z);
  await go(f,5,77,0); await go(f,7,78,0);
  assert.equal(count(await inventory(f)),45,'all 45 excavated dirt blocks retained');
  assert.match(await f.r.run(`data get entity ${f.e.uuid} equipment.mainhand.count`),/45/);
  await until(()=>f.o.entityByUuid(f.e.uuid).equipment?.[0]?.count===45);
  for(let i=0;i<strips.length;i++) {
    const [x,y,z,X,Y,Z]=strips[i];
    assert.match(await f.r.run(`execute if blocks ${x} ${y} ${z} ${X} ${Y} ${Z} ${100+i*25} ${y} 100 all`),/Test passed/);
  }
  } finally { await f.r.run('forceload remove 100 100 190 118'); }
  const denied=(await f.c.act('mc.dig',f.body,{x:8,y:77,z:0,expectedBlock:'minecraft:stone'})).result;
  assert.equal(denied.code,'not_in_claim');
  assert.deepEqual(f.c.violations,[]);
});
