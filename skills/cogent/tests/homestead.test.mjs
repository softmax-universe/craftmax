import test from 'node:test';
import assert from 'node:assert/strict';
import { Homestead } from './homestead-fixture.mjs';
import { category, containers } from '../homestead.js';
const id = s => `minecraft:${s}`;
function storage() {
  return new Homestead().chest(1,64,0,{ [id('oak_log')]:70,[id('carrot')]:3 })
    .chest(4,64,0,{ [id('carrot')]:30,[id('oak_log')]:2 })
    .chest(7,64,0,{ [id('oak_log')]:5 });
}
function total(w,item) { return (w.items[item] || 0)+[...w.chests.values()].reduce((n,c)=>n+(c[item]||0),0); }
function farm(crop='wheat',seed='wheat_seeds') {
  const w = new Homestead().block(1,63,0,'farmland').block(1,64,0,crop)
    .block(2,63,0,'farmland').block(2,64,0,'air')
    .block(3,63,0,'farmland').block(3,64,0,crop)
    .block(8,63,0,'farmland').block(8,64,0,'air')
    .chest(0,64,4,{ [id('bread')]:8 });
  w.items[id(seed)]=1; w.mature.add('1,64,0'); return w;
}
function tree(species='oak') {
  const w=new Homestead().block(2,63,0,'dirt').block(2,64,0,`${species}_log`)
    .block(2,65,0,`${species}_log`).block(2,66,0,`${species}_log`).block(3,66,0,`${species}_leaves`);
  w.items[id(`${species}_sapling`)]=1; return w;
}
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
test('farm plants native-shaped farmland observations without invented air records',()=>{
  const w=farm(); w.omitAir=true;
  assert.equal(w.run('farm-and-replant',{radius:4}).done,true);
  assert.equal(w.blocks.get('2,64,0'),id('wheat'));
});
test('ordinary tall tree uses ground-level navigation rather than an elevated log destination',()=>{
  const w=tree().block(2,67,0,'oak_log').block(2,68,0,'oak_log');
  w.before=a=>{ if(a.kind==='goto') assert.equal(a.y,64); };
  assert.equal(w.run('fell-and-replant').done,true);
  assert.equal(w.blocks.get('2,64,0'),id('oak_sapling'));
});
test('five categories include tool precedence, redstone/misc and namespaced IDs',()=>{
  for(const [s,c] of [['oak_log','wood'],['iron_ore','stone'],['iron_pickaxe','tools'],['potato','food'],['redstone_ore','misc'],['hopper','misc']]) assert.equal(category(id(s)),c);
  assert.equal(category('mod:oak_log'),'misc');
  const w=new Homestead();
  for(const [i,s] of ['oak_log','stone','bread','iron_axe','redstone'].entries()) w.chest(i*3,64,0,{ [id(s)]:10 });
  w.chests.get('0,64,0')[id('iron_axe')]=1;
  assert.equal(w.run('sort-chests').done,true); assert.equal(w.chests.get('9,64,0')[id('iron_axe')],11);
});
test('adjacent double-chest endpoints are never transfer partners',()=>{
  const w=new Homestead().chest(1,64,0,{ [id('oak_log')]:3 }).chest(2,64,0,{ [id('oak_log')]:3 });
  assert.equal(containers(w.obs({},null,1),w.pos,16).length,1);
  assert.equal(w.run('sort-chests').done,true); assert.equal(w.calls.filter(a=>a.kind==='take').length,0);
});
test('no destination category, empty chests and out-of-radius storage cause no speculative withdrawal',()=>{
  const w=new Homestead().chest(1,64,0,{ [id('oak_log')]:20,[id('carrot')]:1 }).chest(10,64,0,{ [id('bread')]:20 }).chest(4,64,0,{});
  assert.equal(w.run('sort-chests',{ radius:5 }).done,true);
  assert.equal(w.calls.filter(a=>a.kind==='take').length,0);
});
test('transfer budget exhaustion is explicit and only after carried stock is deposited',()=>{
  const w=storage(); w.limit=1;
  const r=w.run('sort-chests',{ maxMoves:1 }); assert.match(r.failed,/budget_exhausted/); assert.equal(r.mem.carry,0);
});
for(const [crop,seed] of [['wheat','wheat_seeds'],['carrots','carrot'],['potatoes','potato'],['beetroots','beetroot_seeds']]) test(`farm ${crop}: mature-only native harvest, immediate replant, empty soil and food surplus`,()=>{
  const w=farm(crop,seed), r=w.run('farm-and-replant',{ crop:id(crop),radius:4 }); assert.equal(r.done,true);
  assert.equal(w.mature.size,0); assert.equal(w.blocks.get('1,64,0'),id(crop));
  assert.equal(w.blocks.get('2,64,0'),id(crop)); assert.equal(w.blocks.get('3,64,0'),id(crop));
  assert.equal(w.blocks.get('8,64,0'),id('air'));
  assert.equal(w.calls.filter(a=>a.kind==='harvest').length,1);
  const sow=w.calls.find(a=>a.kind==='till_sow'); assert.equal(sow.y,63); assert.equal(sow.seed,id(seed));
  assert.ok((w.items[id(seed)]||0)>=1 || crop==='wheat' || crop==='beetroots');
  assert.ok(w.calls.some(a=>a.kind==='store'));
});
test('farm no mature crops still plants the last seed, without inventing a harvest gain',()=>{
  const w=farm(); w.mature.clear(); w.chests.clear(); w.blocks.delete('0,64,4');
  const r=w.run('farm-and-replant',{ radius:4 }); assert.equal(r.done,true); assert.equal(w.items[id('wheat_seeds')],0);
  assert.equal(w.calls.filter(a=>a.kind==='store').length,0);
});
test('farm refuses unconfirmed replant without depositing or continuing',()=>{
  const w=farm(); w.receipt=a=>a.kind==='harvest'?{ status:'done',code:'harvested',note:'',evidence:{ changed:1,replanted:0 } }:null;
  assert.match(w.run('farm-and-replant').failed,/replant/); assert.equal(w.calls.length,1);
});
for(const name of ['oak','birch','spruce','jungle','acacia','dark_oak','cherry']) test(`fell ${name}: top-down exact dig and matching sapling on unchanged dirt`,()=>{
  const w=tree(name); assert.equal(w.run('fell-and-replant').done,true);
  assert.equal(w.blocks.get('2,64,0'),id(`${name}_sapling`)); assert.equal(w.items[id(`${name}_sapling`)],0);
  assert.equal(w.items[id(`${name}_log`)],3); assert.equal(w.blocks.get('2,63,0'),id('dirt'));
  assert.deepEqual(w.calls.filter(a=>a.kind==='dig').map(a=>a.y),[66,65,64]);
});
test('fell without a matching sapling gathers logs but never substitutes a species',()=>{
  const w=tree(); w.items={ [id('birch_sapling')]:2 }; assert.equal(w.run('fell-and-replant').done,true);
  assert.equal(w.blocks.get('2,64,0'),id('air')); assert.equal(w.items[id('birch_sapling')],2);
});
test('tree budget and leaf/soil/radius witnesses fail before effects',()=>{
  for(const change of [w=>w.blocks.delete('3,66,0'),w=>w.block(2,63,0,'stone'),()=>{}]) {
    const w=tree(); change(w); assert.match(w.run('fell-and-replant',{ maxLogs:2 }).failed,/none_found/); assert.equal(w.calls.length,0);
  }
});
test('stump changed after felling is never overwritten',()=>{
  const w=tree(); w.after=a=>{ if(a.kind==='dig' && a.y===64) w.block(2,64,0,'stone'); };
  assert.match(w.run('fell-and-replant').failed,/target_changed/); assert.equal(w.calls.filter(a=>a.kind==='place').length,0);
});
for(const skill of ['sort-chests','farm-and-replant','fell-and-replant']) test(`${skill}: protection refusal and truncated observations never continue effects`,()=>{
  let w=skill==='sort-chests'?storage():skill==='farm-and-replant'?farm():tree(); w.refuse=()=>true;
  assert.match(w.run(skill).failed,/not_in_claim/); assert.equal(w.calls.length,1);
  w=new Homestead(); w.truncated=true; assert.match(w.run(skill).failed,/truncated/); assert.equal(w.calls.length,0);
});
