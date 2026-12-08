import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
async function protection(f,mode) {
  const command=config.fixtures?.container_protection?.command;
  assert.ok(command,'container suite requires operator protection fixture');
  const reply=await f.r.run(command.replace('{mode}',mode));
  assert.match(reply,/protection mode=/,reply); return reply;
}
import { fixture, until, agree, serverPos, observeItemCount } from './fixture.mjs';
import { xyz, result, inventory, setHand, handViews, blockViews, selectedHand, setInventory } from './blocks-fixture.mjs';
import { arrivalTarget } from './capabilities.mjs';
import { storageSlots } from './inventory-fixture.mjs';
const ballast={item:'minecraft:stone',count:64};
const ballastStacks=f=>Array.from({length:storageSlots(f.data).length-1},()=>({...ballast}));
async function oneFreeStack(f,active=null) {
  const layout=storageSlots(f.data).map(()=>({...ballast}));
  layout[f.data.kind==='player'?27:0]=active;
  await setInventory(f,layout);
}
const withBallast=(f,n)=>[...ballastStacks(f),...stack(n)];
async function returnToContainer(f) {
  if(f.data.capabilities.moves==='walk') result(await f.c.act('mc.goto',f.body,{x:3,y:78,z:0,r:1}),'done','arrived');
}

const chest={x:4,y:78,z:0}, dirt='minecraft:dirt';
const args=(p=chest,count=1,item=dirt)=>({...p,item,count});
const code=op=>({'mc.take':'taken','mc.store':'stored','mc.pickup':'picked_up'})[op];
// Synthetic reference callbacks run as the owner; a native player callback must
// retain the real acting identity and action (never be relabelled as the owner).
const protectionActor=f=>f.data.kind==='player'?f.actor.bot.username:'Owner';
const stack=n=>n?[{item:dirt,count:n}]:[];
async function setup(t,type='chest',p=chest,items=[{slot:0,item:dirt,count:32}]) {
  const f=await fixture(t);
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  await f.r.run('kill @e[type=item,tag=container-test]');
  await f.r.run(`setblock ${xyz(p)} minecraft:${type}`);
  await blockViews(f,p,`minecraft:${type}`);
  await f.r.run(`data merge block ${xyz(p)} {Items:[${items.map(i=>`{Slot:${i.slot}b,id:"${i.item}",count:${i.count}}`).join(',')}]}`);
  for(const op of ['mc.take','mc.store','mc.view_container','mc.pickup']) assert.ok(f.data.capabilities.ops.includes(op));
  return f;
}
function contents(text) {
  return [...text.matchAll(/\{[^{}]*\}/g)].map(([s])=>({slot:Number(s.match(/Slot: (\d+)b/)?.[1]),item:s.match(/id: "([^"]+)"/)?.[1],count:Number(s.match(/count: (\d+)/)?.[1])})).sort((a,b)=>a.slot-b.slot);
}
async function containerViews(f,p,expected) {
  const server=[];
  for(let i=0;i<=expected.length;i++) {
    const text=await f.r.run(`data get block ${xyz(p)} Items[${i}]`);
    if(i===expected.length) { assert.match(text,/Found no elements|No elements/,text); break; }
    server.push(...contents(text));
  }
  assert.deepEqual(server,expected);
  const Vec=f.o.bot.entity.position.constructor;
  const window=await f.o.bot.openContainer(f.o.bot.blockAt(new Vec(p.x,p.y,p.z)));
  try {
    await until(()=>isDeepStrictEqual(window.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot),expected));
    assert.deepEqual(window.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot),expected);
  } finally { window.close(); }
  assert.deepEqual(f.c.violations,[]);
}
async function view(f,p=chest) { return result(await f.c.act('mc.view_container',f.body,p),'done','container_viewed').items; }
async function dropped(f,count=32,x=6,z=3) {
  await f.r.run(`summon item ${x} 79 ${z} {Tags:["container-test"],NoGravity:1b,Age:-32768s,PickupDelay:0s,Item:{id:"minecraft:dirt",count:${count}},Motion:[0d,0d,0d]}`);
  await until(()=>f.o.entities('item').some(e=>Math.abs(e.position.x-(x+.5))<.3));
}
async function dropCount(f) {
  const text=await f.r.run('data get entity @e[type=item,tag=container-test,limit=1] Item.count');
  if(/No entity/.test(text)) return 0;
  const m=text.match(/: (\d+)$/); assert.ok(m,text); return Number(m[1]);
}
async function dropViews(f,count,x=6) {
  assert.equal(await dropCount(f),count);
  await observeItemCount(f, {
    matches: e => Math.abs(e.position.x-(x+.5))<.3,
    count, itemId: f.o.bot.registry.itemsByName.dirt.id,
  });
}
for(const type of ['chest','barrel','shulker_box']) test(`${type}: partial take/store, view and duplicate IDs agree in three views`,async t=>{
  const f=await setup(t,type),at=await serverPos(f);
  const initial=[{slot:0,item:dirt,count:32}];
  assert.deepEqual(await view(f),initial); await containerViews(f,chest,initial);
  const take=await f.c.act('mc.take',f.body,args(chest,100),{id:'container-once'});
  assert.deepEqual(result(take,'done','taken'),{item:dirt,count:32,held:await selectedHand(f)});
  await inventory(f,stack(32)); await containerViews(f,chest,[]);
  assert.deepEqual(await f.c.act('mc.take',f.body,args(chest,100),{id:'container-once'}),take);
  await inventory(f,stack(32)); await containerViews(f,chest,[]);
  const stored=await f.c.act('mc.store',f.body,args(chest,100),{id:'store-once'});
  assert.deepEqual(result(stored,'done','stored'),{item:dirt,count:32,held:await selectedHand(f)});
  assert.deepEqual(await f.c.act('mc.store',f.body,args(chest,100),{id:'store-once'}),stored);
  assert.deepEqual(await view(f),initial); await containerViews(f,chest,initial); await inventory(f,[]); await agree(f,at,.15);
});

for(const op of ['mc.take','mc.store','mc.view_container']) test(`${op}: stranger's chest outside claim is opaque and unchanged`,async t=>{
  const p={x:9,y:78,z:0},f=await setup(t,'chest',p);
  result(await f.c.act('mc.goto',f.body,arrivalTarget(f.data,{x:7,y:78,z:0},80)),'done','arrived');
  if(op==='mc.store') await setHand(f,dirt,1);
  const before=await f.r.run(`data get block ${xyz(p)} Items`);
  const evidence=result(await f.c.act(op,f.body,op==='mc.view_container'?p:args(p)),'rejected','not_in_claim');
  assert.deepEqual(evidence,{}); // No slot/item metadata, even for view.
  assert.equal(await f.r.run(`data get block ${xyz(p)} Items`),before);
  await f.r.run('tp Owner 6 78 -2');
  await containerViews(f,p,[{slot:0,item:dirt,count:32}]); await inventory(f,op==='mc.store'?stack(1):[]);
});

test('reach, line of sight, excluded containers, locked and covered chests reject without disclosure',async t=>{
  const f=await setup(t);
  const original=[{slot:0,item:dirt,count:32}];
  await f.r.run('fill 3 78 -1 3 82 1 stone');
  await blockViews(f,{x:3,y:79,z:0},'minecraft:stone');
  assert.deepEqual(result(await f.c.act('mc.view_container',f.body,chest),'rejected','out_of_reach'),{});
  await f.r.run('fill 3 78 -1 3 82 1 air');
  await blockViews(f,{x:3,y:79,z:0},'minecraft:air');
  await f.r.run('data merge block 4 78 0 {lock:{components:{"minecraft:custom_name":{text:"private"}}}}');
  assert.deepEqual(result(await f.c.act('mc.view_container',f.body,chest),'rejected','not_in_claim'),{});
  await f.r.run('data remove block 4 78 0 lock');
  await f.r.run('setblock 4 79 0 stone');
  await blockViews(f,{x:4,y:79,z:0},'minecraft:stone');
  result(await f.c.act('mc.take',f.body,args()),'rejected','out_of_reach');
  await f.r.run('setblock 4 79 0 air');
  await blockViews(f,{x:4,y:79,z:0},'minecraft:air');
  for(const type of ['furnace','hopper','ender_chest']) {
    await f.r.run(`setblock 4 78 2 ${type}`);
    await blockViews(f,{x:4,y:78,z:2},`minecraft:${type}`);
    result(await f.c.act('mc.view_container',f.body,{x:4,y:78,z:2}),'rejected','not_a_container');
  }
  result(await f.c.act('mc.view_container',f.body,{x:7,y:78,z:0}),'rejected','out_of_reach');
  assert.deepEqual(await view(f),original); await containerViews(f,chest,original); await inventory(f,[]);
});

test('declared inventory and container capacity gates; partial store and pickup conserve the remainder',async t=>{
  const full=Array.from({length:27},(_,slot)=>({slot,item:dirt,count:64})),f=await setup(t,'chest',chest,full);
  await oneFreeStack(f,{item:'minecraft:stone',count:1});
  result(await f.c.act('mc.take',f.body,args()),'rejected','inventory_full');
  result(await f.c.act('mc.store',f.body,args()),'rejected','no_item');
  result(await f.c.act('mc.store',f.body,args(chest,1,'minecraft:stone')),'rejected','container_full');
  await containerViews(f,chest,full); await inventory(f,[...ballastStacks(f),{item:'minecraft:stone',count:1}]);
  await oneFreeStack(f,{item:dirt,count:63});
  result(await f.c.act('mc.take',f.body,args(chest,50)),'done','taken'); await inventory(f,withBallast(f,64));
  full[0].count=63; await containerViews(f,chest,full);
  assert.equal(result(await f.c.act('mc.store',f.body,args(chest,50)),'done','stored').count,1);
  full[0].count=64; await containerViews(f,chest,full); await inventory(f,withBallast(f,63));
  await dropped(f,3);
  assert.equal(result(await f.c.act('mc.pickup',f.body),'done','picked_up').count,1);
  await inventory(f,withBallast(f,64)); await dropViews(f,2);
  result(await f.c.act('mc.pickup',f.body),'rejected','inventory_full');
  assert.equal(await dropCount(f),2); await handViews(f,{item:dirt,count:64});
});

test('pickup respects radius eight and claim; duplicate pickup never consumes twice',async t=>{
  const f=await setup(t),initial=await view(f);
  await dropped(f,5,-6,-6); // Inside claim but beyond radius 8.
  result(await f.c.act('mc.pickup',f.body),'rejected','no_item');
  await dropViews(f,5,-6); await inventory(f,[]);
  await f.r.run('kill @e[type=item,tag=container-test]');
  await dropped(f,5,9,0); // Within radius 8 but outside the claim.
  result(await f.c.act('mc.pickup',f.body),'rejected','no_item');
  await dropViews(f,5,9); await inventory(f,[]);
  await f.r.run('kill @e[type=item,tag=container-test]');
  await dropped(f,5,6);
  const pickup=await f.c.act('mc.pickup',f.body,{}, {id:'pickup-once'});
  assert.deepEqual(result(pickup,'done','picked_up'),{item:dirt,count:5,held:await selectedHand(f)});
  assert.deepEqual(await f.c.act('mc.pickup',f.body,{}, {id:'pickup-once'}),pickup);
  assert.equal(await dropCount(f),0); await inventory(f,stack(5));
  await until(()=>!f.o.entities('item').some(e=>Math.abs(e.position.x-6.5)<.3));
  await returnToContainer(f);
  await containerViews(f,chest,initial);
});

test('all four operations respect the task slot while query and stop remain instant',async t=>{
  const f=await setup(t),initial=await view(f);
  const follow=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:3,seconds:10},{id:'container-busy'});
  for(const op of ['mc.take','mc.store','mc.view_container','mc.pickup']) result(await f.c.act(op,f.body,op==='mc.pickup'?{}:op==='mc.view_container'?chest:args()),'rejected','busy');
  result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
  result(await f.c.act('mc.stop',f.body),'done','stopped'); result(await follow,'cancelled','stopped');
  await returnToContainer(f);
  assert.deepEqual(await view(f),initial); await containerViews(f,chest,initial); await inventory(f,[]);
});

test('100 seeded random take/store/pickup steps conserve counts in wire, owner and RCON views', {timeout:180000},async t=>{
  const f=await setup(t); await oneFreeStack(f); await dropped(f,32); let seed=0x25c0ffee,held=0,stored=32,ground=32;
  const observed={take:0,store:0,pickup:0};
  for(let step=0;step<100;step++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const kind=['take','store','pickup'][seed%3],n=1+((seed>>>8)%80),op=`mc.${kind}`;
    const expected=kind==='take'?Math.min(n,stored,64-held):kind==='store'?Math.min(n,held):Math.min(ground,64-held);
    const response=await f.c.act(op,f.body,kind==='pickup'?{}:args(chest,n)); observed[kind]++;
    if(expected>0) {
      if(kind==='take') {held+=expected;stored-=expected;}
      if(kind==='store') {held-=expected;stored+=expected;}
      if(kind==='pickup') {held+=expected;ground-=expected;}
      assert.deepEqual(result(response,'done',code(op)),{item:dirt,count:expected,held:await selectedHand(f)},`step ${step}`);
    } else assert.equal(response.result.status,'rejected',`step ${step}`);
    await returnToContainer(f);
    const items=await view(f); assert.equal(items.reduce((n,i)=>n+i.count,0),stored,`wire stored step ${step}`);
    await containerViews(f,chest,items); await inventory(f,withBallast(f,held));
    await dropViews(f,ground);
    assert.equal(stored+held+ground,64,`conserved step ${step}`);
  }
  for(const n of Object.values(observed)) assert.ok(n>0); t.diagnostic(`seed=0x25c0ffee steps=100 distribution=${JSON.stringify(observed)} conserved=64`);
});

test('double chest cannot disclose the half across a claim boundary',async t=>{
  const p={x:7,y:78,z:0},f=await setup(t,'chest',p);
  await f.r.run('setblock 7 78 0 chest[facing=north,type=left]');
  await f.r.run('setblock 8 78 0 chest[facing=north,type=right]');
  await f.r.run('item replace block 8 78 0 container.0 with diamond 3');
  result(await f.c.act('mc.goto',f.body,arrivalTarget(f.data,{x:6,y:78,z:0},80)),'done','arrived');
  for(const op of ['mc.view_container','mc.take']) assert.deepEqual(result(await f.c.act(op,f.body,op==='mc.take'?args(p,1,'minecraft:diamond'):p),'rejected','not_in_claim'),{});
  assert.match(await f.r.run('data get block 8 78 0 Items[0].count'),/: 3$/);
  await inventory(f,[]);
});

test('material stack limits and item components survive a take/store roundtrip',async t=>{
  const f=await setup(t,'barrel',chest,[{slot:0,item:'minecraft:snowball',count:16}]);
  assert.equal(result(await f.c.act('mc.take',f.body,args(chest,2147483648,'minecraft:snowball')),'done','taken').count,16);
  await inventory(f,[{item:'minecraft:snowball',count:16}]);
  result(await f.c.act('mc.store',f.body,args(chest,999,'minecraft:snowball')),'done','stored');
  await inventory(f,[]);
  await f.r.run(`item replace block 4 78 0 container.0 with dirt[custom_name='"keepsake"'] 3`);
  const before=await f.r.run('data get block 4 78 0 Items[0].components');
  assert.match(before,/keepsake/);
  result(await f.c.act('mc.take',f.body,args(chest,2)),'done','taken');
  const componentPath=f.data.kind==='player'?'Inventory[{id:"minecraft:dirt"}].components':'equipment.mainhand.components';
  assert.match(await f.r.run(`data get entity ${f.e.uuid} ${componentPath}`),/keepsake/);
  await inventory(f,stack(2));
  result(await f.c.act('mc.store',f.body,args(chest,2)),'done','stored');
  assert.equal(await f.r.run('data get block 4 78 0 Items[0].components'),before);
  assert.match(await f.r.run('data get block 4 78 0 Items[0].count'),/: 3$/);
  await inventory(f,[]);
});

for(const double of [false,true]) test(`sitting cat blocks ${double?'other half of double':'single'} chest for view/take/store`,async t=>{
  let f;
  t.after(async()=>{if(f?.r) await f.r.run('kill @e[type=cat,tag=container-cat]');});
  f=await setup(t);const initial=[{slot:0,item:dirt,count:32}];
  if(double) {
    await f.r.run('setblock 4 78 0 chest[facing=north,type=left]');
    await f.r.run('setblock 5 78 0 chest[facing=north,type=right]');
    await f.r.run('item replace block 4 78 0 container.0 with dirt 32');
    if(f.actor) {
      const bot=f.actor.bot,V=bot.entity.position.constructor;
      await until(()=>bot.blockAt(new V(4,78,0))?.getProperties().type==='left' && bot.blockAt(new V(5,78,0))?.getProperties().type==='right');
    }
  }
  const x=double?5:4;
  await f.r.run(`summon cat ${x} 79 0 {Tags:["container-cat"],Sitting:1b,NoAI:1b,NoGravity:1b,Invulnerable:1b,PersistenceRequired:1b}`);
  await until(()=>f.o.entities('cat').some(e=>Math.abs(e.position.x-(x+.5))<.3));
  if(f.actor) await until(()=>Object.values(f.actor.bot.entities).some(e=>e.name==='cat' && Math.abs(e.position.x-(x+.5))<.3 && (e.metadata?.[17]&1)!==0));
  assert.match(await f.r.run('data get entity @e[type=cat,tag=container-cat,limit=1] Sitting'),/: 1b$/);
  if(f.actor) {
    const bot=f.actor.bot,V=bot.entity.position.constructor;
    console.log('NATIVE_CAT_PREFLIGHT '+JSON.stringify({double,blocks:[4,5].map(x=>({x,properties:bot.blockAt(new V(x,78,0))?.getProperties()})),cats:Object.values(bot.entities).filter(e=>e.name==='cat').map(e=>({pos:e.position,sitting:e.metadata?.[17]}))}));
  }
  for(const op of ['mc.view_container','mc.take','mc.store']) {
    assert.deepEqual(result(await f.c.act(op,f.body,op==='mc.view_container'?chest:args()),'rejected','out_of_reach'),{});
  }
  assert.match(await f.r.run('data get block 4 78 0 Items[0].count'),/: 32$/);
  await inventory(f,[]);
  await f.r.run('tp @e[type=cat,tag=container-cat] 1000 80 1000');
  await f.r.run('kill @e[type=cat,tag=container-cat]');
  const items=await view(f);assert.equal(items.reduce((n,i)=>n+i.count,0),32);
  if(!double) await containerViews(f,chest,initial);
});

for(const type of ['chest','barrel','shulker_box','double-other']) for(const event of ['open','click']) for(const op of ['mc.take','mc.store']) {
  test(`${type}: ${op} conserves items after identical replacement in ${event} callback`,async t=>{
    let f;
    t.after(async()=>{if(f?.r) await protection(f,'off');});
    const double=type==='double-other',store=op==='mc.store';
    f=await setup(t,double?'chest':type);
    if(double) {
      await f.r.run('setblock 4 78 0 chest[facing=north,type=left]');
      await f.r.run('setblock 5 78 0 chest[facing=north,type=right]');
      // Force the moved slot into the replaced (right) half for both directions.
      await f.r.run(`data merge block 4 78 0 {Items:[${store?Array.from({length:27},(_,i)=>`{Slot:${i}b,id:"minecraft:dirt",count:64}`).join(','):''}]}`);
      await f.r.run('item replace block 5 78 0 container.0 with dirt 32');
    }
    const initial=32+(double&&store?27*64:0);
    if(store) await setHand(f,dirt,5);
    await protection(f,`${event}-replace${double?'-other':''}`);
    const response=await f.c.act(op,f.body,args(chest,5));
    assert.equal(result(response,'done',store?'stored':'taken').count,5);
    const status=await protection(f,'status');assert.match(status,new RegExp(`last=${event}:${protectionActor(f)}`));
    if(config.fixtures?.container_protection?.replacement_position) assert.match(status,new RegExp(`:replacement=${double?5:4},78,0(?:$|\\s)`),'fixture must replace the tile whose moved slot is independently checked');
    if(f.data.kind==='player' && event==='click') assert.match(status,/:replacement-committed/,'native replacement must actually commit before acceptance');
    await protection(f,'off');
    const held=store?0:5,expected=initial+(store?5:-5);
    const items=await view(f);assert.equal(items.reduce((n,i)=>n+i.count,0),expected);
    let server=0;
    for(const x of double?[4,5]:[4]) {
      const slots=double&&store&&x===4?27:1;
      for(let i=0;i<slots;i++) server+=contents(await f.r.run(`data get block ${x} 78 0 Items[${i}]`)).reduce((n,item)=>n+item.count,0);
    }
    assert.equal(server,expected);await inventory(f,stack(held));
    const Vec=f.o.bot.entity.position.constructor;
    const window=await f.o.bot.openContainer(f.o.bot.blockAt(new Vec(chest.x,chest.y,chest.z)));
    try {await until(()=>window.containerItems().reduce((n,i)=>n+i.count,0)===expected);} finally {window.close();}
    assert.equal(server+held,initial+(store?5:0));assert.deepEqual(f.c.violations,[]);
  });
}

for(const [mode,op] of [['open-deny','mc.view_container'],['click-deny','mc.take'],['click-deny','mc.store'],['pickup-deny','mc.pickup'],['mutate','mc.take'],['kill','mc.take'],['slow','mc.take']]) {
  test(`owner-attributed protection ${mode} fences ${op} before transfer`,async t=>{
    let f;
    t.after(async()=>{ if(f?.r) { await protection(f,'off'); await f.r.run('helper release Pip'); } });
    f=await setup(t); const initial=await view(f);
    if(op==='mc.store') await setHand(f,dirt,5);
    if(op==='mc.pickup') await dropped(f,5);
    await protection(f,mode);
    const response=await f.c.act(op,f.body,op==='mc.pickup'?{}:op==='mc.view_container'?chest:args(),{deadline_s:1});
    result(response,mode==='kill'?'cancelled':mode==='slow'?'timed_out':'failed',mode==='kill'?'killed':mode==='slow'?'deadline':'interrupted');
    const status=await protection(f,'status');
    const actor=protectionActor(f), action=f.data.kind==='player'?'[A-Z_]+':'MOVE_TO_OTHER_INVENTORY';
    assert.match(status,new RegExp(op==='mc.pickup'?`last=pickup:${actor}`:mode==='open-deny'?`last=open:${actor}`:`last=click:${actor}:${action}`));
    if(op==='mc.pickup') await returnToContainer(f);
    await protection(f,'off');
    if(mode==='kill') await f.r.run('helper release Pip');
    const expected=mode==='mutate'?[{slot:0,item:'minecraft:stone',count:7}]:initial;
    assert.deepEqual(await view(f),expected); await containerViews(f,chest,expected);
    await inventory(f,op==='mc.store'?stack(5):[]);
    if(op==='mc.pickup') assert.equal(await dropCount(f),5);
  });
}
