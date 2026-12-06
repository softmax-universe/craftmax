import test from 'node:test';
import assert from 'node:assert/strict';
import { storageSlots, fullInventory, stackList, readStorage, writeStorage } from '../conformance/inventory-fixture.mjs';
import { inventory, selectedHand } from '../conformance/blocks-fixture.mjs';
const player={kind:'player',capabilities:{moves:'walk',inventory_stacks:36,bare_hand_drops:'vanilla'}};
const allay={kind:'allay',capabilities:{moves:'fly',inventory_stacks:1}};
const uuid='00000000-0000-0000-0000-000000000001';
const dirt={item:'minecraft:dirt',count:64};
function evidenceFixture(actual,server=actual) {
  const slots=storageSlots(player), byPath=new Map(slots.map((s,i)=>[s.path,server[i]]));
  return {data:player,e:{uuid},c:{inbox:[],violations:[],
    async act(){return {result:{status:'done',code:'queried',evidence:{what:'inventory',inventory:actual}}};},
    async next(predicate){const m={method:'mc.state',params:{body:'body',data:{inventory:actual}}};assert.ok(predicate(m));return m;},
  },body:'body',r:{async run(c){
    const path=c.slice(c.indexOf(' Inventory')+1),s=byPath.get(path.replace(/\.(id|count)$/,''));
    return !s?'Found no elements matching Inventory':`P has the following entity data: ${c.endsWith('.id')?JSON.stringify(s.item):s.count}`;
  }}};
}
for(const [name,mutate] of [
  ['omitted nonselected slot',s=>s.slice(0,35)],
  ['wrong nonselected count',s=>s.map((x,i)=>i===35?{...x,count:63}:x)],
]) test(`shared inventory assertion rejects ${name} even with an unchanged hand`,async()=>{
  const expected=fullInventory(player,dirt);
  await assert.rejects(inventory(evidenceFixture(mutate(expected)),expected),/deep-equal/);
});
test('matching wire and state cannot hide a missing server-side nonselected stack',async()=>{
  const expected=fullInventory(player,dirt);
  await assert.rejects(inventory(evidenceFixture(expected,expected.slice(0,35)),expected),/deep-equal/);
});

test('player storage maps exactly main9..35 and hotbar0..8, never equipment/offhand',()=>{
  const slots=storageSlots(player);
  assert.equal(slots.length,36);
  assert.equal(new Set(slots.map(s=>s.path)).size,36);
  assert.deepEqual(slots[0],{command:'inventory.0',path:'Inventory[{Slot:9b}]'});
  assert.deepEqual(slots[26],{command:'inventory.26',path:'Inventory[{Slot:35b}]'});
  assert.deepEqual(slots[27],{command:'hotbar.0',path:'Inventory[{Slot:0b}]'});
  assert.deepEqual(slots[35],{command:'hotbar.8',path:'Inventory[{Slot:8b}]'});
});
test('fullness fills declared storage, not just selected hand; allay remains one stack',()=>{
  assert.deepEqual(fullInventory(allay,dirt),[dirt]);
  const layout=fullInventory(player,dirt);assert.equal(layout.length,36);
  layout[35].count=63;assert.equal(layout[0].count,64);assert.equal(dirt.count,64);
  assert.deepEqual(storageSlots(allay),[{command:'weapon.mainhand',path:'equipment.mainhand'}]);
});
test('unknown layouts fail closed rather than assuming 36 slots from player kind',()=>{
  for(const stacks of [1,35,37]) assert.throws(()=>storageSlots({...player,capabilities:{...player.capabilities,inventory_stacks:stacks}}));
  assert.throws(()=>storageSlots({...player,capabilities:{moves:'walk',inventory_stacks:36}}));
});
test('stack comparison ignores order only, retains duplicates and exact counts',()=>{
  assert.deepEqual(stackList([dirt,{item:'minecraft:stone',count:1},dirt]),[dirt,dirt,{item:'minecraft:stone',count:1}]);
  assert.notDeepEqual(stackList([dirt,dirt]),stackList([dirt]));
  assert.notDeepEqual(stackList([dirt]),stackList([{...dirt,count:63}]));
});
test('writes validate every slot before first command; clears empty slots explicitly',async()=>{
  const calls=[],r={async run(c){calls.push(c);return 'Replaced a slot';}};
  await assert.rejects(writeStorage(r,uuid,player,[dirt]));assert.equal(calls.length,0);
  const bad=fullInventory(player,dirt);bad[35]={item:'minecraft:dirt 64; bad',count:1};
  await assert.rejects(writeStorage(r,uuid,player,bad));assert.equal(calls.length,0);
  const layout=fullInventory(player,dirt);layout[27]=null;
  await writeStorage(r,uuid,player,layout);assert.equal(calls.length,36);
  assert.equal(calls[27],`item replace entity ${uuid} hotbar.0 with minecraft:air`);
  assert.equal(calls[35],`item replace entity ${uuid} hotbar.8 with minecraft:dirt 64`);
});
test('per-slot scalar reader includes late main/hotbar slots, not truncated bulk SNBT',async()=>{
  const calls=[],r={async run(c){calls.push(c);
    if(c.includes('Slot:35b')||c.includes('Slot:8b')) return c.endsWith('.id')?'P has the following entity data: "minecraft:dirt"':'P has the following entity data: 63';
    return 'Found no elements matching Inventory';}};
  assert.deepEqual(await readStorage(r,uuid,player),[{item:'minecraft:dirt',count:63},{item:'minecraft:dirt',count:63}]);
  assert.equal(calls.length,38);
  assert.ok(calls.every(c=>c.endsWith('.id')||c.endsWith('.count')));
});
test('unknown server responses and failed fixture writes are not empty/success',async()=>{
  for(const reply of ['Unknown command','No entity was found','P has the following entity data: {}'])
    await assert.rejects(readStorage({run:async()=>reply},uuid,player));
  await assert.rejects(writeStorage({run:async()=>'No entity was found'},uuid,allay,[dirt]));
});
for(const held of [null,{item:'minecraft:dirt',count:32}]) test(`selected-hand evidence is independently read from hotbar slot, held=${JSON.stringify(held)}`,async()=>{
  const calls=[];
  const f={data:player,e:{uuid},o:{entityByUuid:()=>({equipment:held?[{name:'dirt',count:32}]:[]})},r:{async run(c){
    calls.push(c);
    if(c.endsWith('SelectedItemSlot')) return 'P has the following entity data: 4';
    if(c.includes(' Inventory[{Slot:4b}].id')) return held?'P has the following entity data: "minecraft:dirt"':'Found no elements matching Inventory';
    if(c.includes(' Inventory[{Slot:4b}].count')) return 'P has the following entity data: 32';
    if(c.startsWith('execute ')) return 'Test passed';
    throw new Error(`unexpected command ${c}`);
  }}};
  assert.deepEqual(await selectedHand(f),held);
  assert.ok(!calls.some(c=>c.includes('Slot:9b')),'main inventory first stack must not determine selected hand');
});

test('allay reader retains mainhand id/count; malformed count fails',async()=>{
  const calls=[];
  assert.deepEqual(await readStorage({async run(c){calls.push(c);return c.endsWith('.id')?'P has the following entity data: "minecraft:dirt"':'P has the following entity data: 64';}},uuid,allay),[dirt]);
  assert.ok(calls[0].endsWith('equipment.mainhand.id'));
  await assert.rejects(readStorage({run:async c=>c.endsWith('.id')?'P has the following entity data: "minecraft:dirt"':'P has the following entity data: 0'},uuid,allay));
});
