import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, serverPos, agree, until, distance, owner } from './fixture.mjs';
import { blockViews, setBlock, setHand, inventory, query, hasBlock, drainStates, state, result, running } from './blocks-fixture.mjs';

const visible={x:3,y:80,z:-2},hidden={x:7,y:80,z:0};

test('query and pushed state see exposed blocks, never x-ray through an opaque wall, and refresh after removal',async t=>{
  const f=await fixture(t);
  await setBlock(f,visible,'minecraft:diamond_block');
  await setBlock(f,hidden,'minecraft:gold_block');
  // All rays to the hidden block cross this wall; the near diamond is on our side.
  await f.r.run('fill 5 78 -3 5 84 3 stone');
  await blockViews(f,{x:5,y:80,z:0},'minecraft:stone');
  const q=await query(f,'nearest_blocks');
  assert.ok(hasBlock(q.evidence.blocks,visible,'minecraft:diamond_block'));
  assert.ok(!hasBlock(q.evidence.blocks,hidden),'query must not reveal a block behind the wall');
  assert.ok(hasBlock(q.state.scan,visible,'minecraft:diamond_block'));
  assert.ok(hasBlock(q.state.near,visible,'minecraft:diamond_block'));
  for(const blocks of [q.state.near,q.state.scan]) assert.ok(!hasBlock(blocks,hidden));
  // No query to trigger this update: a visible world change itself must push fresh state.
  drainStates(f);
  await f.r.run('fill 5 78 -3 5 84 3 air');
  await blockViews(f,{x:5,y:80,z:0},'minecraft:air');
  const refreshed=await state(f,s=>hasBlock(s.scan,hidden,'minecraft:gold_block'));
  assert.ok(hasBlock(refreshed.scan,visible));
  const revealed=await query(f,'nearest_blocks');
  assert.ok(hasBlock(revealed.evidence.blocks,hidden,'minecraft:gold_block'));
  await blockViews(f,hidden,'minecraft:gold_block');
  await agree(f,f.initialState.pos);
});

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
const scanRadius=config.observation?.scan_radius ?? 16;

test('query and pushed scan respect their observation radii while near contains only reachable blocks',async t=>{
  const f=await fixture(t),close={x:3,y:80,z:2},middle={x:7,y:80,z:-3},far={x:14,y:80,z:2},outside={x:21,y:80,z:-2};
  // Keep this radius test sparse: terrain can exhaust Fabric's independent
  // 256-ray budget before a distant block, even when the radius includes it.
  await f.r.run('fill -20 63 -20 20 77 20 air');
  try {
    for(const p of [close,middle,far,outside]) await setBlock(f,p,'minecraft:emerald_block');
    const q=await query(f,'nearest_blocks');
    for(const [blocks,radius] of [[q.evidence.blocks,16],[q.state.scan,scanRadius]]) {
      assert.ok(hasBlock(blocks,close)); assert.ok(hasBlock(blocks,middle));
      assert.equal(hasBlock(blocks,far),radius===16,`only the radius-sixteen view includes the distant block: radius=${radius} pos=${JSON.stringify(q.state.pos)} count=${blocks.length} emeralds=${JSON.stringify(blocks.filter(b=>b.block==='minecraft:emerald_block'))}`);
      assert.ok(!hasBlock(blocks,outside),'loaded client blocks outside radius must not leak to wire');
      for(const b of blocks) assert.ok(distance(b.pos,q.state.pos)<=radius+1,'observation outside scan radius (allow block-centre rounding)');
    }
    assert.ok(hasBlock(q.state.near,close));
    for(const p of [middle,far,outside]) assert.ok(!hasBlock(q.state.near,p));
    for(const p of [close,middle,far,outside]) await blockViews(f,p,'minecraft:emerald_block');
  } finally {
    await f.r.run('fill -24 77 -24 24 77 24 stone');
  }
});

function privateEntities(entities,f,stranger) {
  const players=entities.filter(e=>e.kind==='minecraft:player');
  const owner=players.find(e=>e.player===f.data.owner.player);
  assert.ok(owner,'visible owner uses the stable announcement pseudonym');
  assert.equal(owner.data_class,f.data.owner.data_class);
  const other=players.find(e=>e.player!==f.data.owner.player);
  assert.ok(other,'visible stranger must be reported');
  assert.match(other.player,/^p_[0-9A-Za-z_-]+$/);
  assert.ok(['minor','adult'].includes(other.data_class),'every visible player has a class');
  for(const entity of entities) {
    const expected=entity.kind==='minecraft:player' ? ['kind','pos','player','data_class']
      : ['kind','pos','entity',...('name' in entity ? ['name'] : [])];
    assert.deepEqual(Object.keys(entity).sort(),expected.sort(),'player identity stays pseudonymous; mobs expose only target ID and optional custom name');
  }
  const serialized=JSON.stringify(entities);
  for(const secret of ['Owner','Stranger',f.o.bot.player.uuid,stranger.bot.player.uuid,'minecraft:diamond','minecraft:emerald','Inventory','inventory']) {
    assert.ok(!serialized.includes(secret),`entity observations leaked ${secret}`);
  }
  return other.player;
}

test('visible players carry stable pseudonyms and classes, mobs have no player fields, and inventories never leak',async t=>{
  const f=await fixture(t);
  const stranger=await owner({username:'Stranger'});
  try {
    await f.r.run('gamemode creative Stranger');
    await f.r.run('tp Stranger 6 78 2');
    await f.r.run('clear Stranger'); await f.r.run('give Stranger minecraft:diamond 17');
    await f.r.run('clear Owner'); await f.r.run('give Owner minecraft:emerald 13');
    await until(()=>stranger.bot.inventory.items().some(i=>i.name==='diamond' && i.count===17));
    await until(()=>f.o.bot.inventory.items().some(i=>i.name==='emerald' && i.count===13));
    assert.match(await f.r.run('data get entity Stranger Inventory'),/minecraft:diamond/);
    assert.match(await f.r.run('data get entity Owner Inventory'),/minecraft:emerald/);
    await until(()=>f.o.entityByUuid(stranger.bot.player.uuid));
    await f.r.run('summon minecraft:cow 3 78 -3 {Tags:["slice4-sight"],NoAI:1b,Invulnerable:1b}');
    await until(()=>f.o.entities('cow').some(e=>distance(e.position,{x:3,y:78,z:-3})<1));
    assert.match(await f.r.run('execute if entity @e[type=cow,tag=slice4-sight]'),/Test passed/);
    // A pre-summon snapshot may still be in flight after query drains states.
    const q=await query(f,'entities',s=>s.entities.some(e=>e.kind==='minecraft:cow'));
    const pseudonym=privateEntities(q.evidence.entities,f,stranger);
    assert.equal(privateEntities(q.state.entities,f,stranger),pseudonym);
    assert.ok(q.evidence.entities.some(e=>e.kind==='minecraft:cow'));
    assert.ok(q.state.entities.some(e=>e.kind==='minecraft:cow'));
    await f.r.run('fill 4 78 0 4 84 4 stone');
    await blockViews(f,{x:4,y:80,z:2},'minecraft:stone');
    const obscured=await query(f,'entities');
    for(const entities of [obscured.evidence.entities,obscured.state.entities]) {
      assert.ok(!entities.some(e=>e.player===pseudonym),'players behind walls are omitted, not merely redacted');
      assert.ok(entities.some(e=>e.player===f.data.owner.player));
    }
    await f.r.run('fill 4 78 0 4 84 4 air');
    await blockViews(f,{x:4,y:80,z:2},'minecraft:air');
    assert.equal(privateEntities((await query(f,'entities')).evidence.entities,f,stranger),pseudonym);
  } finally {
    await f.r.run('kill @e[type=cow,tag=slice4-sight]');
    stranger.quit();
  }
});

test('all query variants are read-only; clear_path refers to the owner and observes intervening walls',async t=>{
  const f=await fixture(t),at=await serverPos(f),p={x:4,y:78,z:2};
  await setBlock(f,p,'minecraft:dirt'); await setHand(f,'minecraft:dirt',5);
  const held={item:'minecraft:dirt',count:5};
  for(const what of ['nearest_blocks','inventory','entities','clear_path']) {
    const q=await query(f,what);
    if(what==='clear_path') assert.equal(q.evidence.clear,true);
    assert.equal(q.state.task,null); assert.deepEqual(q.state.inventory,[held]);
    await blockViews(f,p,'minecraft:dirt'); await inventory(f,[held]); await agree(f,at,0.15);
  }
  // Owner is west of the helper, so a wall at x=1 separates their sight lines.
  await f.r.run('fill 1 78 -3 1 84 3 stone');
  await blockViews(f,{x:1,y:80,z:0},'minecraft:stone');
  const blocked=await query(f,'clear_path');
  assert.equal(blocked.evidence.clear,false);
  assert.equal(blocked.state.owner.online,true); assert.ok(!('pos' in blocked.state.owner));
  await f.r.run('fill 1 78 -3 1 84 3 air');
  await blockViews(f,{x:1,y:80,z:0},'minecraft:air');
  assert.equal((await query(f,'clear_path')).evidence.clear,true);
  await blockViews(f,p,'minecraft:dirt'); await inventory(f,[held]); await agree(f,at,0.15);
});

test('queries remain instant during digging without cancelling, replacing or accelerating the task',async t=>{
  const f=await fixture(t),p={x:4,y:78,z:0};
  await setBlock(f,p,'minecraft:stone');
  const pending=f.c.act('mc.dig',f.body,{...p,expectedBlock:'minecraft:stone'},{id:'query-dig',deadline_s:30});
  await running(f,'query-dig');
  for(const what of ['nearest_blocks','inventory','entities','clear_path']) {
    const q=await query(f,what);
    assert.equal(q.state.task,'query-dig'); assert.deepEqual(q.state.inventory,[]);
    await blockViews(f,p,'minecraft:stone');
  }
  result(await pending,'done','broken');
  await blockViews(f,p,'minecraft:air'); await inventory(f,[{item:'minecraft:stone',count:1}]);
});
