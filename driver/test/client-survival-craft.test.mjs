import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {Vec3} from 'vec3';
import {installCraftFence,runNativeCraft,canReturnCraftItems} from '../../client-adapter/survival-craft.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
function fixture({leg=()=>{},policy=()=>true,effect=true}={}) {
 const client=new EventEmitter(),bot=new EventEmitter(),kernel={},writes=[];
 const recipe={requiresTable:false,result:{id:2,count:4},delta:[{id:1,count:-1},{id:2,count:4}]};
 let raw=Array(46).fill(null);raw[9]={itemId:1,itemCount:3};let cursor=null,calls=0;
 Object.assign(bot,{_client:client,entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,
  inventory:{id:0,slots:Array(46).fill(null),selectedItem:null},registry:{itemsByName:{oak_planks:{id:2,name:'oak_planks'}},items:{1:{stackSize:64},2:{stackSize:64}}},
  supportFeature:()=>true,physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},
  pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},recipesFor:()=>[recipe],
  craft(){},closeWindow(){client.write('close_window',{windowId:0});for(const s of raw.slice(1,5))if(s){raw[9]??={itemId:s.itemId,itemCount:0};raw[9].itemCount+=s.itemCount;}raw.fill(null,0,5);if(cursor){raw[9]??={itemId:cursor.itemId,itemCount:0};raw[9].itemCount+=cursor.itemCount;}cursor=null;},
  async _syncWindow(){client.write('window_click',{windowId:0,slot:-999,mode:5,mouseButton:2,changedSlots:[]});client.emit('window_items',{windowId:0,items:structuredClone(raw),carriedItem:cursor});}});
 bot.inventory.slots[9]={name:'oak_log',count:3,slot:9};
 client.write=(name,p)=>{writes.push({name,...p});if(name==='window_click'&&p.slot>=0){client.emit('window_items',{windowId:0,items:structuredClone(raw),carriedItem:cursor});}};
 installCraftFence(bot,kernel);
 const options={expiresAt:performance.now()+10000,deadline_s:10,validateEffect:policy};
 const port={quarantined:false,async run(){calls++;await leg({bot,kernel,raw,recipe,setCursor:s=>cursor=s});bot.craft(recipe,1);
  client.write('window_click',{windowId:0,slot:9,mode:0,mouseButton:0});
  raw[0]={itemId:2,itemCount:4};client.emit('window_items',{windowId:0,items:structuredClone(raw),carriedItem:null});
  client.write('window_click',{windowId:0,slot:0,mode:0,mouseButton:0});raw[0]=null;
  if(effect){raw[9].itemCount--;raw[10]={itemId:2,itemCount:4};}
  return {status:'done',cleanup:'released'};}};
 const ctx={bot,kernel,port,id:'craft',args:{item:'minecraft:oak_planks',count:1},options};
 return {...ctx,ctx,client,writes,raw,recipe,run:()=>runNativeCraft(ctx),get calls(){return calls;}};
}
test('craft requires native output AND exact recipe material delta, not settled receipt',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence,{item:'minecraft:oak_planks',count:4});assert.equal(f.kernel.craftExecution,null);
 const g=fixture({effect:false});assert.equal((await g.run()).receipt.code,'interrupted');
 const h=fixture({leg:({raw})=>raw[20]={itemId:55,itemCount:1}});assert.equal((await h.run()).receipt.code,'interrupted');
});
test('craft final click uses incremental native source/component updates, including vanilla inventory mapping',async()=>{
 for(const mode of ['set_slot','player_slot','cursor']){
  const f=fixture({leg:({bot})=>{
   if(mode==='set_slot')bot._client.emit('set_slot',{windowId:0,slot:9,item:{itemId:55,itemCount:1}});
   if(mode==='player_slot')bot._client.emit('set_player_inventory',{slotId:9,contents:{itemId:1,itemCount:3,components:[{type:'custom_name'}]}});
   if(mode==='cursor')bot._client.emit('set_slot',{windowId:-1,slot:-1,item:{itemId:55,itemCount:1}});
  }});await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0,mode);
 }
});
test('craft caps result pickups before transmission, including pinned retry paths',async()=>{
 const f=fixture();f.ctx.port.run=async()=>{
  f.bot.craft(f.recipe,1);
  for(let n=0;n<2;n++){
   f.raw[0]={itemId:2,itemCount:4};f.client.emit('window_items',{windowId:0,items:structuredClone(f.raw),carriedItem:null});
   f.client.write('window_click',{windowId:0,slot:0,mode:0,mouseButton:0});
  }
  return {status:'done',cleanup:'released'};
 };
 await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot===0).length,1);
});
test('craft success is checked against the final cleanup frame, not an earlier output witness',async()=>{
 const f=fixture(),close=f.bot.closeWindow;
 f.bot.closeWindow=function(...a){const r=close.apply(this,a);f.raw[10]=null;return r;};
 assert.equal((await f.run()).receipt.code,'interrupted');
});
test('craft refuses complex inventory, occupied grid, armor, offhand, table and unknown namespace without submitting',async()=>{
 for(const mode of ['grid','armor','offhand','nbt','components','namespace','table']){
  const f=fixture();if(mode==='grid')f.bot.inventory.slots[1]={name:'oak_log'};if(mode==='armor')f.bot.inventory.slots[5]={name:'helmet'};if(mode==='offhand')f.bot.inventory.slots[45]={name:'shield'};
  if(mode==='nbt')f.bot.inventory.slots[9].nbt={};if(mode==='components')f.bot.inventory.slots[9].components=[{type:'custom_name'}];if(mode==='namespace')f.ctx.args.item='mod:oak_planks';if(mode==='table')f.recipe.requiresTable=true;
  assert.equal((await f.run()).receipt.code,'unsupported',mode);assert.equal(f.calls,0,mode);
 }
});
test('craft fences nested solver effects, movement and changed recipe at native boundaries',async()=>{
 for(const mode of ['place','dig','equip','entity','drop','armor','table','recipe','movement']){
  const f=fixture({leg:({bot,recipe})=>{
   if(mode==='place')bot._client.write('block_place',{});if(mode==='dig')bot._client.write('block_dig',{status:0});if(mode==='equip')bot._client.write('held_item_slot',{slotId:1});
   if(mode==='entity')bot._client.write('use_entity',{});if(mode==='drop')bot._client.write('window_click',{windowId:0,slot:-999,mode:0,mouseButton:0});
   if(mode==='armor')bot._client.write('window_click',{windowId:0,slot:5,mode:0,mouseButton:0});if(mode==='table')bot.craft(recipe,1,{});if(mode==='recipe')bot.craft({...recipe,result:{id:3,count:1}},1);
   if(mode==='movement')bot.setControlState('forward',true);
  }});await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='block_place'||p.name==='use_entity'||p.name==='window_click'&&p.slot>=0).length,0,mode);assert.equal(f.kernel.fenced,true,mode);
 }
});
test('craft authorizes current actor footprint before a click even after small inbound correction',async()=>{
 const checked=[];let armed=false;
 const f=fixture({policy:p=>{checked.push(p.x);return !armed||p.x!==1;},leg:({bot})=>{armed=true;bot.entity.position.x=.73;}});f.bot.entity.position.x=.69;
 await assert.rejects(f.run());assert(checked.includes(1));assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0);
});
test('craft restores tracked unsent prediction only and retains native deny fence on uncertainty',async()=>{
 for(const mode of ['prediction','inbound']){let permitted=true;
  const f=fixture({policy:()=>permitted,leg:({bot})=>{
   if(mode==='prediction'){const state=bot.physics.simulatePlayer();state.pos.x+=.04;state.apply(bot);}else bot.entity.position.x+=.04;
   permitted=false;bot._client.write('position',{x:.54,y:64,z:.5});
  }});await assert.rejects(f.run());assert.equal(f.bot.entity.position.x,mode==='prediction'?.5:.54);assert.equal(f.kernel.fenced,true);assert.throws(()=>f.client.write('window_click',{windowId:0,slot:9,mode:0,mouseButton:0}),e=>e.code==='cleanup_failed');
 }
});
test('native unfinished-grid return capacity never drops material into the world',()=>{
 const items=Array(46).fill(null);for(let i=9;i<45;i++)items[i]={itemId:2,itemCount:64};items[1]={itemId:1,itemCount:1};const frame={items,carriedItem:{itemId:1,itemCount:64}};
 assert.equal(canReturnCraftItems(frame,{items:{1:{stackSize:64},2:{stackSize:64}}}),false);
 items[9]=null;items[10]=null;assert.equal(canReturnCraftItems(frame,{items:{1:{stackSize:64},2:{stackSize:64}}}),true);
});
test('installed native initial-sync wait is bounded and its waiter removed on deadline without synthetic events',async()=>{
 const require=createRequire(import.meta.url),inject=require('mineflayer/lib/plugins/inventory.js'),data=require('minecraft-data')('1.21.8');
 const f=fixture();Object.assign(f.bot,{registry:data,version:'1.21.8',QUICK_BAR_START:36,heldItem:null});
 // The installed utility has the same options-vs-numeric once mismatch as the
 // pinned plugin. No server response is emitted by this test's client.
 inject(f.bot,{hideErrors:true});f.bot.inventory.slots[9]=null;f.options.expiresAt=performance.now()+25;
 const prior=f.bot.listenerCount('setWindowItems:0'),start=performance.now();
 await assert.rejects(f.run(),e=>e.code==='cleanup_failed');
 assert(performance.now()-start<2200);assert.equal(f.bot.listenerCount('setWindowItems:0'),prior);assert.equal(f.kernel.fenced,true);assert.equal(f.calls,0);
});
test('craft absent/missing/enabled profiles gate before observations and independently advertise',async()=>{
 for(const mode of ['absent','missing','enabled']){let calls=0,reads=0,seq=0;
  const bridge={survivalOps:mode==='absent'?[]:['mc.craft'],port:{quarantined:false},close:async()=>{},observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
  if(mode!=='missing')bridge.runCraft=async(id,args,o)=>{calls++;assert(o.validateEffect({x:0,y:64,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{item:args.item,count:4}};};
  const session=createWireSession({bridge,bodyId:'h_craft',name:'[AI] Crafter',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
  const before=reads,r=await session.act({jsonrpc:'2.0',id:'craft',method:'mc.craft',params:{body:'h_craft',deadline_s:10,args:{item:'minecraft:oak_planks',count:1}}});
  assert.equal(r.code,mode==='enabled'?'crafted':'unsupported');assert.equal(calls,mode==='enabled'?1:0);if(mode!=='enabled')assert.equal(reads,before);
  await session.close();
 }
});
