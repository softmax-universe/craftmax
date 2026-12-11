import test from 'node:test';
import assert from 'node:assert/strict';
import { Storage } from './sort-chests-fixture.mjs';
import { category, containers } from '../homestead.js';
const id = s => `minecraft:${s}`;
function storage() {
  return new Storage().chest(1,64,0,{ [id('oak_log')]:70,[id('carrot')]:3 })
    .chest(4,64,0,{ [id('carrot')]:30,[id('oak_log')]:2 })
    .chest(7,64,0,{ [id('oak_log')]:5 });
}
function total(w,item) { return (w.items[item] || 0)+[...w.chests.values()].reduce((n,c)=>n+(c[item]||0),0); }
test('sort infers existing categories, consolidates stacks, conserves every item and preexisting hand',()=>{
  const w=storage(); w.items[id('birch_log')]=11; w.limit=17;
  const before=Object.fromEntries(['oak_log','carrot'].map(s=>[id(s),total(w,id(s))]));
  assert.equal(w.run('sort-chests').done,true);
  assert.equal(w.chests.get('1,64,0')[id('oak_log')],77);
  assert.equal(w.chests.get('4,64,0')[id('carrot')],33);
  assert.equal(w.items[id('birch_log')],11);
  for(const [item,n] of Object.entries(before)) assert.equal(total(w,item),n);
  const calls=w.calls; assert.equal(calls.filter(a=>a.kind==='view_container').length,3);
  assert.ok(calls.findIndex(a=>a.kind==='take')>calls.map(a=>a.kind).lastIndexOf('view_container'));
});
test('sort refuses same-material carried property before an ambiguous withdrawal',()=>{
  const w=storage(); w.items[id('oak_log')]=11;
  assert.match(w.run('sort-chests').failed,/ambiguous_inventory/);
  assert.equal(w.calls.filter(a=>a.kind==='take' && a.item===id('oak_log')).length,0);
  assert.equal(w.items[id('oak_log')],11);
});
test('five categories include tool precedence, redstone/misc and namespaced IDs',()=>{
  for(const [s,c] of [['oak_log','wood'],['iron_ore','stone'],['iron_pickaxe','tools'],['potato','food'],['redstone_ore','misc'],['hopper','misc']]) assert.equal(category(id(s)),c);
  assert.equal(category('mod:oak_log'),'misc');
  const w=new Storage();
  for(const [i,s] of ['oak_log','stone','bread','iron_axe','redstone'].entries()) w.chest(i*3,64,0,{ [id(s)]:10 });
  w.chests.get('0,64,0')[id('iron_axe')]=1;
  assert.equal(w.run('sort-chests').done,true); assert.equal(w.chests.get('9,64,0')[id('iron_axe')],11);
});
test('adjacent double-chest endpoints are never transfer partners',()=>{
  const w=new Storage().chest(1,64,0,{ [id('oak_log')]:3 }).chest(2,64,0,{ [id('oak_log')]:3 });
  assert.equal(containers(w.obs({},null,1),w.pos,16).length,1);
  assert.equal(w.run('sort-chests').done,true); assert.equal(w.calls.filter(a=>a.kind==='take').length,0);
});
test('no destination category, empty chests and out-of-radius storage cause no speculative withdrawal',()=>{
  const w=new Storage().chest(1,64,0,{ [id('oak_log')]:20,[id('carrot')]:1 }).chest(10,64,0,{ [id('bread')]:20 }).chest(4,64,0,{});
  assert.equal(w.run('sort-chests',{ radius:5 }).done,true);
  assert.equal(w.calls.filter(a=>a.kind==='take').length,0);
});
test('transfer budget exhaustion is explicit and only after carried stock is deposited',()=>{
  const w=storage(); w.limit=1;
  const r=w.run('sort-chests',{ maxMoves:1 }); assert.match(r.failed,/budget_exhausted/); assert.equal(r.mem.carry,0);
});
for (const kind of ['take', 'store']) test(`sort reconciles ${kind} receipt before refusing truncated observation`, () => {
  const w=storage(); w.after=a=>{ if(a.kind===kind) w.truncated=true; };
  const r=w.run('sort-chests');
  assert.match(r.failed,/truncated/);
  const a=w.calls.at(-1); assert.equal(a.kind,kind);
  assert.equal(r.mem.carry,kind==='take'?a.count:0);
  assert.equal(r.mem.moved,kind==='store'?a.count:0);
  assert.equal(r.mem.action._tag,undefined);
});
test('sort refuses extra same-material property acquired in transit before storing', () => {
  const w=storage(); let taken=false;
  w.after=a=>{ if(a.kind==='take') taken=true; else if(a.kind==='goto' && taken) w.items[id('carrot')]+=11; };
  const r=w.run('sort-chests');
  assert.match(r.failed,/ambiguous_inventory/);
  assert.equal(w.calls.filter(a=>a.kind==='store').length,0);
  assert.equal(r.mem.carry,3); assert.equal(w.items[id('carrot')],14);
});
test('sort refuses missing in-transit stock before storing', () => {
  const w=storage(); w.after=a=>{ if(a.kind==='take') w.items[a.item]--; };
  const r=w.run('sort-chests');
  assert.match(r.failed,/ambiguous_inventory/);
  assert.equal(w.calls.filter(a=>a.kind==='store').length,0);
  assert.equal(r.mem.carry,3);
});
test('container alias grouping crosses the radius boundary before choosing bounded endpoints', () => {
  const w=new Storage();
  for(const [x,z] of [[-1,0],[-1,1],[0,1],[1,1],[1,0]]) w.chest(x,64,z,{[id('oak_log')]:3});
  assert.equal(containers(w.obs({},null,1),w.pos,1).length,1);
});
