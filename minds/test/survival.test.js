import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest,recoveryDrops,verifyPen,selectOffer,verifyTrade,portalCells,supportedExit} from '../survival/verify.js';
const p={x:1,y:64,z:1};
const dirt={item:'minecraft:dirt',count:3};
const death={pos:p,dimension:'minecraft:overworld',manifest:manifest([dirt]),fence:'exclusive'};
const lease={id:'exclusive',dimension:death.dimension,bounds:{min:{x:0,y:60,z:0},max:{x:4,y:70,z:4}}};
const drop={id:1,pos:p,item:dirt.item,count:3,visible:true};
const frame=()=>({pos:p,dimension:death.dimension,inventory:[],drops:[structuredClone(drop)]});
test('recovery never promotes type/count/location into ownership',()=>{
  assert.throws(()=>recoveryDrops(death,frame(),null),/ownership/);
  assert.throws(()=>recoveryDrops(death,frame(),{...lease,id:'foreign'}),/ownership/);
  assert.deepEqual(recoveryDrops(death,frame(),lease),[drop]);
});
for(const [name,change] of Object.entries({mixed:f=>f.drops[0].mixed=true,foreign:f=>f.drops[0].item='minecraft:stone',merged:f=>f.drops[0].count=4,
  hidden:f=>f.drops[0].visible=false,duplicate:f=>f.drops.push({...drop}),dimension:f=>f.dimension='minecraft:the_nether'})) {
  test(`recovery refuses ${name} drop ambiguity`,()=>{const f=frame();change(f);assert.throws(()=>recoveryDrops(death,f,lease));});
}
test('recovery requires exact conserved manifest, including incidental movement pickups',()=>{
  const f=frame();f.inventory=[{...dirt,count:1}];f.drops[0].count=2;
  assert.equal(recoveryDrops(death,f,lease).length,1);
  f.drops=[];assert.throws(()=>recoveryDrops(death,f,lease),/unreconciled/);
  assert.deepEqual(recoveryDrops(death,f,lease,false),[]);
  f.inventory=[dirt];assert.deepEqual(recoveryDrops(death,f,lease),[]);
});
test('manifest rejects components and malformed inventory',()=>{
  for(const s of [{...dirt,complex:true},{...dirt,count:0},{...dirt,nbt:{}},{...dirt,components:[{}]}])assert.throws(()=>manifest([s]));
});
export const pen={min:{x:0,y:64,z:0},max:{x:2,y:64,z:2}};
export function penFrame() {
  const blocks=[];
  for(let x=0;x<=2;x++)for(let z=0;z<=2;z++) {
    blocks.push({pos:{x,y:63,z},block:'minecraft:stone',solid:true,visible:true});
    blocks.push({pos:{x,y:64,z},block:x===1&&z===1?'minecraft:air':x===1&&z===0?'minecraft:oak_fence_gate':'minecraft:oak_fence',visible:true,...(x===1&&z===0?{open:false,facing:'north'}:{})});
    blocks.push({pos:{x,y:65,z},block:'minecraft:air',visible:true});
  }
  return {pos:p,blocks,animals:[{id:1,mob:'cow',pos:p,visible:true},{id:2,mob:'cow',pos:p,visible:true}]};
}
test('pasture requires every floor/boundary/gate cell and bounded population',()=>{
  assert.equal(verifyPen(pen,penFrame(),3).gates.length,1);
  const f=penFrame();f.blocks.find(b=>b.open===false).open=true;assert.throws(()=>verifyPen(pen,f,3),/gate_open/);
  assert.equal(verifyPen(pen,f,3,{closed:false}).gates.length,1);
  f.blocks.pop();assert.throws(()=>verifyPen(pen,f,3),/pen_unconfirmed|gate_open/);
  assert.throws(()=>verifyPen(pen,penFrame(),1));
  const outside=penFrame();outside.animals.push({id:3,mob:'cow',pos:{...p,x:3},visible:true});
  assert.throws(()=>verifyPen(pen,outside,4),/population/);
});
test('pasture requires gate barrier alignment and refuses corner gates',()=>{
  const f=penFrame(),gate=f.blocks.find(b=>b.open===false);
  gate.facing='east';assert.throws(()=>verifyPen(pen,f,3),/orientation/);
  gate.facing='south';assert.equal(verifyPen(pen,f,3).gates.length,1);
  Object.assign(f.blocks.find(b=>b.pos.x===0&&b.pos.z===0&&b.pos.y===64),{block:gate.block,open:false,facing:'north'});
  assert.throws(()=>verifyPen(pen,f,3),/orientation/);
});
for(const fault of ['air','hidden','hazard'])test(`pasture rejects ${fault} support beneath boundary fences and gates`,()=>{
  const f=penFrame();
  for(const b of f.blocks.filter(b=>b.pos.y===63&&(b.pos.x!==1||b.pos.z!==1))) {
    if(fault==='air')Object.assign(b,{block:'minecraft:air',solid:false});
    if(fault==='hidden')b.visible=false;
    if(fault==='hazard')b.hazard=true;
  }
  assert.throws(()=>verifyPen(pen,f,3),/pen_unconfirmed/);
});
export const offer={index:0,give:[{item:'minecraft:wheat',count:3}],get:{item:'minecraft:emerald',count:1},remaining:5};
test('merchant matches stack values independently of JSON property order',()=>{
  const reorder=({item,count})=>({count,item});
  const request={give:offer.give.map(reorder),get:reorder(offer.get)};
  assert.deepEqual(selectOffer([offer],request,offer.give),offer);
  const listed={...offer,...request};
  assert.deepEqual(selectOffer([listed],offer,offer.give),listed);
  assert.throws(()=>selectOffer([offer],{...request,get:{...request.get,complex:true}},offer.give),/inventory_unconfirmed/);
});
test('merchant selects exact visible terms with stock, verifies whole inventory delta',()=>{
  assert.deepEqual(selectOffer([offer],offer,offer.give),offer);
  assert.throws(()=>selectOffer([offer],{...offer,get:{...offer.get,count:2}},offer.give),/offer_missing/);
  assert.throws(()=>selectOffer([offer],offer,[]),/missing_materials/);
  verifyTrade(offer.give,[offer.get],offer,[{item:'minecraft:emerald',count:1},{item:'minecraft:wheat',count:-3}]);
  assert.throws(()=>verifyTrade(offer.give,[offer.get,dirt],offer,[{item:'minecraft:emerald',count:1},{item:'minecraft:wheat',count:-3}]),/unreconciled/);
  assert.throws(()=>verifyTrade(offer.give,[offer.get],offer,[]),/unreconciled/);
});
for(const axis of ['x','z'])test(`portal ${axis} has bounded supported frontier and six interior cells`,()=>{
  const c=portalCells(p,axis);assert.equal(c.frame.length,14);assert.equal(c.interior.length,6);
  const placed=[];for(const q of c.frame){assert.ok(q.y===63||placed.some(a=>Math.abs(a.x-q.x)+Math.abs(a.y-q.y)+Math.abs(a.z-q.z)===1));placed.push(q);}
});
test('supported exit rejects missing floor, hazards, ungrounded actor and occluded floor',()=>{
  const f={pos:p,grounded:true,blocks:[{pos:{...p,y:63},block:'minecraft:stone',solid:true,visible:true},{pos:p,block:'minecraft:nether_portal',visible:true},{pos:{...p,y:65},block:'minecraft:air',visible:true}]};
  assert.equal(supportedExit(f),true);
  assert.equal(supportedExit({...f,grounded:false}),false);
  f.blocks[0].hazard=true;assert.equal(supportedExit(f),false);
  f.blocks[0].hazard=false;f.blocks[0].visible=false;assert.equal(supportedExit(f),false);
  f.blocks[0].visible=true;f.blocks[2].visible=false;assert.equal(supportedExit(f),false);
  f.blocks[2].visible=true;f.blocks[1].hazard=true;assert.equal(supportedExit(f),false);
});
