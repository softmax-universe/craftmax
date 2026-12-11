import test from 'node:test';
import assert from 'node:assert/strict';
import { Homestead } from './homestead-fixture.mjs';
const id = s => `minecraft:${s}`;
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
test('farm plants native-shaped farmland observations without invented air records',()=>{
  const w=farm(); w.omitAir=true;
  assert.equal(w.run('farm-and-replant',{radius:4}).done,true);
  assert.equal(w.blocks.get('2,64,0'),id('wheat'));
});
test('four-log reachable tree uses ground-level navigation rather than an elevated log destination',()=>{
  const w=tree().block(2,67,0,'oak_log');
  w.before=a=>{ if(a.kind==='goto') assert.equal(a.y,64); };
  assert.equal(w.run('fell-and-replant').done,true);
  assert.equal(w.blocks.get('2,64,0'),id('oak_sapling'));
});
for(const [crop,seed] of [['wheat','wheat_seeds'],['carrots','carrot'],['potatoes','potato'],['beetroots','beetroot_seeds']]) test(`farm ${crop}: mature-only native harvest, immediate replant, empty soil and food surplus`,()=>{
  const w=farm(crop,seed), r=w.run('farm-and-replant',{ crop:id(crop),radius:4 }); assert.equal(r.done,true);
  assert.equal(w.mature.size,0); assert.equal(w.blocks.get('1,64,0'),id(crop));
  assert.equal(w.blocks.get('2,64,0'),id(crop)); assert.equal(w.blocks.get('3,64,0'),id(crop));
  assert.equal(w.blocks.get('8,64,0'),id('air'));
  assert.equal(w.calls.filter(a=>a.kind==='harvest').length,1);
  const sow=w.calls.find(a=>a.kind==='till_sow'); assert.equal(sow.y,63); assert.equal(sow.seed,id(seed));
  assert.ok((w.items[id(seed)]||0)>=1 || crop==='wheat' || crop==='beetroots');
  assert.equal(w.calls.some(a=>a.kind==='store'), crop==='wheat' || crop==='beetroots');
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
for(const skill of ['farm-and-replant','fell-and-replant']) test(`${skill}: protection refusal and truncated observations never continue effects`,()=>{
  let w=skill==='sort-chests'?storage():skill==='farm-and-replant'?farm():tree(); w.refuse=()=>true;
  assert.match(w.run(skill).failed,/not_in_claim/); assert.equal(w.calls.length,1);
  w=new Homestead(); w.truncated=true; assert.match(w.run(skill).failed,/truncated/); assert.equal(w.calls.length,0);
});
test('farm retains ambiguous preexisting material instead of depositing named property',()=>{
  const w=farm(); w.items[id('wheat')]=7;
  assert.equal(w.run('farm-and-replant',{radius:4}).done,true);
  assert.equal(w.calls.some(a=>a.kind==='store' && a.item===id('wheat')),false);
  assert.ok(w.items[id('wheat')]>=7);
});
test('farm stops if planned surplus changes before storing, including new same-material stock',()=>{
  const w=farm(); w.after=a=>{if(a.kind==='goto' && w.calls.some(c=>c.kind==='view_container')) w.items[id('wheat')]++;};
  assert.match(w.run('farm-and-replant',{radius:4}).failed,/ambiguous_inventory/);
  assert.equal(w.calls.some(a=>a.kind==='store'),false);
});
test('farm partial stores drain only confirmed surplus and preserve a seed',()=>{
  const w=farm(); w.items={'minecraft:wooden_hoe':1}; w.limit=1;
  assert.equal(w.run('farm-and-replant',{radius:4}).done,true);
  assert.equal(w.chests.get('0,64,4')[id('wheat')],1);
  assert.equal(w.items[id('wheat')],0);
});
test('farm ignores occupied soil and reports missing seeds without speculative sow',()=>{
  const w=farm(); w.mature.clear(); w.items={};
  assert.match(w.run('farm-and-replant',{radius:4}).failed,/missing_materials/);
  assert.equal(w.calls.some(a=>a.kind==='till_sow'),false);
});
test('tree rejects changed log through guarded dig and never replants after refusal',()=>{
  const w=tree(); w.refuse=a=>a.kind==='dig';
  assert.match(w.run('fell-and-replant').failed,/not_in_claim/);
  assert.equal(w.calls.some(a=>a.kind==='place'),false);
});
test('tree accepts grass stumps but refuses out-of-radius trees and changed soil',()=>{
  let w=tree().block(2,63,0,'grass_block');
  assert.equal(w.run('fell-and-replant').done,true);
  w=tree(); assert.match(w.run('fell-and-replant',{radius:1}).failed,/none_found/);assert.equal(w.calls.length,0);
  w=tree();w.after=a=>{if(a.kind==='dig' && a.y===64) w.block(2,63,0,'stone');};
  assert.match(w.run('fell-and-replant').failed,/target_changed/);assert.equal(w.calls.some(a=>a.kind==='place'),false);
});
