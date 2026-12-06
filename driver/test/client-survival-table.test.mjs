import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {installCraftFence,runNativeCraft} from '../../client-adapter/survival-craft.mjs';

function fixture({profile=true,count=1,hook=()=>{}}={}) {
 const bot=new EventEmitter(),client=new EventEmitter(),kernel={},writes=[];
 const recipe={requiresTable:true,result:{id:2,count:1},delta:[{id:1,count:-8},{id:2,count:1}]};
 const player=Array(46).fill(null);player[9]={itemId:1,itemCount:8*count};
 let menu,cursor=null,windowId=0;
 const target={name:'crafting_table',position:new Vec3(2,64,0)};
 const emit=()=>client.emit('window_items',{windowId:bot.currentWindow?.id??0,items:structuredClone(bot.currentWindow?menu:player),carriedItem:structuredClone(cursor)});
 const click=slot=>client.write('window_click',{windowId:bot.currentWindow.id,slot,mode:0,mouseButton:0});
 Object.assign(bot,{_client:client,entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,
  inventory:{id:0,slots:Array(46).fill(null),selectedItem:null},quickBarSlot:0,heldItem:null,getControlState:()=>false,
  registry:{itemsByName:{chest:{id:2,name:'chest'}},items:{1:{stackSize:64},2:{stackSize:64}}},
  supportFeature:()=>true,activateBlock:async()=>{throw new Error('native activation denied');},physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(){}};}},
  pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},blockAt:()=>target,world:{raycast:()=>target},
  recipesFor:(_id,_meta,_count,table)=>table?[recipe]:[],
  async craft(){
   await hook('look',{bot,client,target,player,emit});
   client.write('block_place',{location:target.position,hand:0});
   menu=Array(46).fill(null);menu.splice(10,36,...structuredClone(player.slice(9,45)));
   const w={id:++windowId,type:'minecraft:crafting',inventoryStart:10,inventoryEnd:46};bot.currentWindow=w;
   bot.emit('windowOpen',w);emit();await hook('open',{bot,client,target,player,menu,emit});
   click(10);await hook('source',{bot,client,target,player,menu,emit});
   menu[0]={itemId:2,itemCount:1};emit();click(0);
   menu[0]=null;menu[10].itemCount-=8;if(!menu[10].itemCount)menu[10]=null;
   const previous=menu[11]?.itemCount??0;menu[11]={itemId:2,itemCount:previous+1};emit();
   await bot._syncWindow(w);bot.closeWindow(w);
  },
  closeWindow(w){client.write('close_window',{windowId:w.id});if(w.id){player.splice(9,36,...structuredClone(menu.slice(10,46)));bot.currentWindow=null;}cursor=null;},
  async _syncWindow(w){client.write('window_click',{windowId:w.id,slot:-999,mode:5,mouseButton:2,changedSlots:[]});emit();}
 });
 bot.inventory.slots[9]={type:1,name:'oak_planks',count:8*count};
 client.write=(name,p)=>{writes.push({name,...structuredClone(p)});if(name==='window_click'&&p.slot>=0)emit();};
 installCraftFence(bot,kernel);
 let calls=0;
 const ctx={bot,kernel,port:{quarantined:false,async run(){calls++;for(let i=0;i<count;i++)await bot.craft(recipe,1,target);return {status:'done',cleanup:'released'};}},id:'table',args:{item:'minecraft:chest',count},survivalProfiles:profile?['craft-table-v2']:[],options:{expiresAt:performance.now()+10000,validateEffect:()=>true},inspect:()=>({visible:true,block:'crafting_table',distance:2,eyeDistance:2}),mayBreak:()=>true};
 return {ctx,bot,client,kernel,writes,target,player,run:()=>runNativeCraft(ctx),get calls(){return calls;}};
}

test('table profile uses actual Vec3 activation, native window layout and exact output/material witnesses',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence,{item:'minecraft:chest',count:1});assert.equal(f.kernel.fenced,undefined);assert.equal(f.bot.currentWindow,null);assert.equal(f.writes.filter(p=>p.name==='block_place').length,1);
 const narrow=fixture({profile:false});assert.equal((await narrow.run()).receipt.code,'unsupported');assert.equal(narrow.calls,0);
});
test('table profile supports native reopen with distinct menu IDs for multiple output batches',async()=>{
 const f=fixture({count:2});assert.deepEqual((await f.run()).evidence,{item:'minecraft:chest',count:2});assert.equal(f.writes.filter(p=>p.name==='block_place').length,2);
});
test('table final activation denies held block, item-use tool, sneaking and authoritative selected-slot correction during look',async()=>{
 for(const mode of ['block','flint','sneak','slot']){
  const f=fixture({hook:phase=>{if(phase!=='look')return;if(mode==='block')f.bot.heldItem={name:'dirt'};if(mode==='flint')f.bot.heldItem={name:'flint_and_steel'};if(mode==='sneak')f.bot.getControlState=()=>true;if(mode==='slot')f.client.emit('set_player_inventory',{slotId:0,contents:{itemId:1,itemCount:1}});}});
  await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='block_place').length,0,mode);
 }
});
test('table policy, native LOS and no-grief custody revalidate after native look and before any interaction',async()=>{
 for(const mode of ['policy','los','custody','replace']){
  const f=fixture({hook:phase=>{if(phase!=='look')return;if(mode==='policy')f.ctx.options.validateEffect=()=>false;if(mode==='los')f.bot.world.raycast=()=>null;if(mode==='custody')f.ctx.mayBreak=()=>false;if(mode==='replace')f.target.name='stone';}});
  // runNativeCraft captures mayBreak at entry, so vary the callback's live value.
  let owned=true;if(mode==='custody'){f.ctx.mayBreak=()=>owned;const craft=f.bot.craft;f.bot.craft=async(...a)=>{owned=false;return craft.apply(f.bot,a);};}
  await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='block_place').length,0,mode);
 }
});
test('table slot corrections cannot substitute unrelated ingredients or grant outside-drop authority',async()=>{
 for(const mode of ['source','drop','foreign','component']){
  const f=fixture({hook:(phase,{menu})=>{if(phase!=='open')return;
   if(mode==='source')f.client.emit('set_slot',{windowId:f.bot.currentWindow.id,slot:10,item:{itemId:55,itemCount:1}});
   if(mode==='component')f.client.emit('set_slot',{windowId:f.bot.currentWindow.id,slot:10,item:{itemId:1,itemCount:8,components:[{}]}});
   if(mode==='drop')f.client.write('window_click',{windowId:f.bot.currentWindow.id,slot:-999,mode:0,mouseButton:0});
   if(mode==='foreign')f.client.write('window_click',{windowId:99,slot:10,mode:0,mouseButton:0});
  }});await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0,mode);
 }
});
test('interrupted opened table returns native materials but retains a permanent native deny gate',async()=>{
 const f=fixture({hook:phase=>{if(phase==='source')f.ctx.options.validateEffect=()=>false;}});
 const run=f.ctx.port.run;f.ctx.port.run=async(...a)=>{try{return await run(...a);}catch{return {status:'failed',code:'interrupted',cleanup:'released'};}}; // Actual TaskPort releases after native unwind.
 await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);assert.equal(f.bot.currentWindow,null);
 assert.throws(()=>f.client.write('block_place',{location:f.target.position,hand:0}),e=>e.code==='cleanup_failed');
 assert.throws(()=>f.client.write('window_click',{windowId:0,slot:9,mode:0,mouseButton:0}),e=>e.code==='cleanup_failed');
});
test('pinned unawaited activateBlock rejection is owned and cancels execution instead of becoming unhandled',async()=>{
 const f=fixture();f.ctx.port.run=async()=>{void f.bot.activateBlock(f.target);await new Promise(r=>setImmediate(r));return {status:'failed',code:'interrupted',cleanup:'released'};};
 await assert.rejects(f.run(),/native activation denied/);assert.equal(f.writes.filter(p=>p.name==='block_place').length,0);
});
