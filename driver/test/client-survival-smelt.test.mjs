import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {createRequire} from 'node:module';
import {createWireSession} from '../../client-adapter/session.mjs';
const require=createRequire(import.meta.url);
import {installSmeltFence,runNativeSmelt,canReturnSmeltCursor} from '../../client-adapter/survival-smelt.mjs';
import {checkedSurvivalProfiles,smeltOutput} from '../../client-adapter/survival-profiles.mjs';
const stack=(id,n)=>n?{itemId:id,itemCount:n}:null;
function fixture({leg=()=>{},policy=()=>true,effect=true,occupied=false,shift=false,input='raw_iron',output='iron_ingot',survivalProfiles=[]}={}){
 const bot=new EventEmitter(),client=new EventEmitter(),kernel={},writes=[];
 let player=Array(46).fill(null),menu=Array(39).fill(null),cursor=null,w,calls=0;
 player[9]=stack(1,3);player[10]=stack(3,2);
 const target={name:'furnace',position:new Vec3(2,64,0),getProperties:()=>({facing:'north'})};
 function refresh(){menu.splice(3,36,...player.slice(9,36),...player.slice(36,45));}
 function exportPlayer(){for(let i=3;i<30;i++)player[i+6]=structuredClone(menu[i]);for(let i=30;i<39;i++)player[i+6]=structuredClone(menu[i]);}
 const emit=()=>client.emit('window_items',{windowId:w?.id??0,items:structuredClone(w?menu:player),carriedItem:structuredClone(cursor)});
 Object.assign(bot,{_client:client,entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,
  inventory:{id:0,slots:Array(46).fill(null),selectedItem:null},heldItem:null,
  registry:{itemsByName:{[input]:{id:1,name:input},[output]:{id:2,name:output},coal:{id:3,name:'coal'}},items:{1:{stackSize:64},2:{stackSize:64},3:{stackSize:64}}},
  supportFeature:()=>true,physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(t){t.entity.position=this.pos;}};}},
  pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},equip(){},craft(){},dig(){},placeBlock(){},attack(){},consume(){},
  blockAt:()=>target,world:{raycast:()=>target},transfer(){},
  async openFurnace(b){client.write('block_place',{location:b.position,hand:0,direction:1});w={id:4,type:'minecraft:furnace',inventoryStart:3,inventoryEnd:39};bot.currentWindow=w;refresh();if(occupied)menu[1]=stack(3,1);emit();return w;},
  closeWindow(win){client.write('close_window',{windowId:win.id});if(w){exportPlayer();if(cursor){let i=player.findIndex((s,i)=>i>=9&&i<45&&!s);if(i<0)throw new Error('full');player[i]=cursor;cursor=null;}w=null;bot.currentWindow=null;}},
  async _syncWindow(win){client.write('window_click',{windowId:win.id,stateId:-1,slot:-999,mode:5,mouseButton:2,changedSlots:[]});emit();}});
 bot.inventory.slots[9]={type:1,name:input,count:3};bot.inventory.slots[10]={type:3,name:'coal',count:2};
 client.write=(name,p)=>{writes.push({name,...structuredClone(p)});if(name==='window_click'&&p.slot>=0){const s=menu[p.slot];if(p.mode===1){menu[5]=s;menu[p.slot]=null;}else if(!cursor){cursor=s;menu[p.slot]=null;}else if(!s||s.itemId===cursor.itemId){const n=p.mouseButton===1?1:cursor.itemCount;menu[p.slot]=stack(cursor.itemId,(s?.itemCount??0)+n);cursor=stack(cursor.itemId,cursor.itemCount-n);}else throw new Error('unexpected swap');emit();}};
 installSmeltFence(bot,kernel);
 const click=(slot,button=0)=>client.write('window_click',{windowId:w.id,slot,mode:0,mouseButton:button});
 const options={expiresAt:performance.now()+10000,deadline_s:10,validateEffect:policy};
 const port={quarantined:false,async run(id,op,args){calls++;assert.equal(op,'mc.smelt');assert.deepEqual(args,{item:input,count:1});
  await leg({bot,kernel,client,menu,player,target,click,emit,setCursor:s=>cursor=s});
  const furnace=await bot.openFurnace(target);
  await bot.transfer({window:furnace,itemType:3,count:1,metadata:null,sourceStart:3,sourceEnd:39,destStart:1,destEnd:2});
  click(4);click(1,1);click(4);
  await bot.transfer({window:furnace,itemType:1,count:1,metadata:null,sourceStart:3,sourceEnd:39,destStart:0,destEnd:1});
  click(3);click(0,1);click(3);
  menu[0]=null;menu[1]=null;menu[2]=stack(2,1);emit();
  if(effect){if(shift)client.write('window_click',{windowId:w.id,slot:2,mode:1,mouseButton:0});else{click(2);click(5);}} // native output pickup and player placement
  else {menu[2]=null;emit();}
  bot.closeWindow(furnace);return {status:'done',cleanup:'released'};
 }};
 const ctx={bot,kernel,port,id:'smelt',args:{item:`minecraft:${input}`,count:1},options,survivalProfiles,inspect:()=>({visible:true,block:'furnace',distance:2,eyeDistance:2}),mayBreak:()=>true};
 return {ctx,bot,kernel,client,menu,player,target,writes,click,emit,options,run:()=>runNativeSmelt(ctx),get calls(){return calls;}};
}
test('smelt uses pinned task seam and proves actual output plus exact carried ore/coal delta',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence,{item:'minecraft:iron_ingot',count:1});assert.equal(f.kernel.smeltExecution,null);assert.equal(f.kernel.fenced,undefined);
 const nativeShift=fixture({shift:true});assert.deepEqual((await nativeShift.run()).evidence,{item:'minecraft:iron_ingot',count:1});assert(nativeShift.writes.some(p=>p.name==='window_click'&&p.slot===2&&p.mode===1));
 const g=fixture({effect:false});await assert.rejects(g.run(),e=>e.code==='cleanup_failed');assert.equal(g.kernel.fenced,true);
});
test('settled receipt and output witness cannot conceal unrelated inventory changes',async()=>{
 const f=fixture();const run=f.ctx.port.run;f.ctx.port.run=async(...a)=>{const r=await run(...a);f.player[20]=stack(55,1);return r;};
 assert.equal((await f.run()).receipt.code,'interrupted');
});
test('smelt refuses non-input names, table/dependency inventory, equipment and complex stacks before execution',async()=>{
 for(const mode of ['namespace','output','unsupported','armor','offhand','held','grid','nbt','components','other_fuel']){
  const f=fixture();if(mode==='namespace')f.ctx.args.item='mod:raw_iron';if(mode==='output')f.ctx.args.item='minecraft:iron_ingot';if(mode==='unsupported')f.ctx.args.item='minecraft:sand';
  if(mode==='armor')f.bot.inventory.slots[5]={type:1};if(mode==='offhand')f.bot.inventory.slots[45]={type:1};if(mode==='held')f.bot.heldItem={type:1};if(mode==='grid')f.bot.inventory.slots[1]={type:1};if(mode==='nbt')f.bot.inventory.slots[9].nbt={};if(mode==='components')f.bot.inventory.slots[9].components=[{}];if(mode==='other_fuel')f.bot.inventory.slots[11]={type:55};
  assert.equal((await f.run()).receipt.code,'unsupported',mode);assert.equal(f.calls,0,mode);
 }
});
test('strict args reject extra fields and invalid counts',async()=>{
 for(const args of [{item:'minecraft:raw_iron',count:0},{item:'minecraft:raw_iron',count:65},{item:'minecraft:raw_iron',count:1,target:{}},{count:1}]){const f=fixture();f.ctx.args=args;await assert.rejects(f.run(),e=>e.code==='invalid_request');assert.equal(f.calls,0);}
});
test('owned furnace requires empty actual input/fuel/output, native LOS and ordinary perception',async()=>{
 const f=fixture({occupied:true});await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0);assert.equal(f.kernel.fenced,true);
 for(const mode of ['custody','visible','raycast','reach']){const g=fixture();if(mode==='custody')g.ctx.mayBreak=()=>false;if(mode==='visible')g.ctx.inspect=()=>({visible:false});if(mode==='raycast')g.bot.world.raycast=()=>null;if(mode==='reach')g.target.position.x=12;await assert.rejects(g.run());assert.equal(g.writes.filter(p=>p.name==='block_place').length,0,mode);}
});
test('public and lexical hidden world effects, motion and equipment are denied before send',async()=>{
 for(const mode of ['dig','place','equip','attack','consume','craft','goto','control','packet','drop','creative','held']){
  const f=fixture({leg:({bot,client})=>{
   if(['dig','place','equip','attack','consume','craft'].includes(mode))bot[mode==='place'?'placeBlock':mode]({});
   if(mode==='goto')bot.pathfinder.goto({});if(mode==='control')bot.setControlState('forward',true);
   if(mode==='packet')client.write('block_dig',{status:0});if(mode==='drop')client.write('window_click',{windowId:0,slot:-999,mode:0,mouseButton:0});if(mode==='creative')client.write('set_creative_slot',{});if(mode==='held')client.write('held_item_slot',{});
  }});await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name!=='window_click'||p.slot>=0).length,0,mode);assert.equal(f.kernel.fenced,true);
 }
});
test('native transfer caps apply before any excess send, not only after inventory evidence',async()=>{
 for(const mode of ['fuel','input','repeat','destination']){
  const f=fixture();f.ctx.port.run=async()=>{const w=await f.bot.openFurnace(f.target);
   if(mode==='fuel'||mode==='input')await f.bot.transfer({window:w,itemType:mode==='fuel'?3:1,count:2,metadata:null,sourceStart:3,sourceEnd:39,destStart:mode==='fuel'?1:0,destEnd:mode==='fuel'?2:1});
   else if(mode==='destination'){f.click(4);f.click(0,1);}
   else {f.click(3);f.click(0,1);f.click(0,1);}
   return {status:'done',cleanup:'released'};};
  await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot===0).length,mode==='repeat'?1:0,mode);assert.equal(f.kernel.fenced,true);
 }
});
test('native cursor and player slot incremental updates are used at final lexical click',async()=>{
 for(const mode of ['cursor','player','slot']){const f=fixture();f.ctx.port.run=async()=>{await f.bot.openFurnace(f.target);
  if(mode==='cursor')f.client.emit('set_slot',{windowId:-1,slot:-1,item:stack(55,1)});
  if(mode==='player')f.client.emit('set_player_inventory',{slotId:9,contents:{...stack(1,3),components:[{}]}});
  if(mode==='slot')f.client.emit('set_slot',{windowId:4,slot:3,item:stack(55,1)});
  f.click(3);return {status:'done',cleanup:'released'};};await assert.rejects(f.run());assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0,mode);}
});
test('claim authorization covers actor footprint and is rechecked after native open awaits',async()=>{
 let permitted=true;const checked=[];const f=fixture({policy:p=>{checked.push({...p});return permitted;}}),open=f.bot.openFurnace;
 f.bot.openFurnace=async(...a)=>{const w=await open(...a);permitted=false;return w;};
 await assert.rejects(f.run());assert(checked.some(p=>p.y===63));assert(checked.some(p=>p.y===65));assert(checked.some(p=>p.x===2));assert.equal(f.writes.filter(p=>p.name==='window_click'&&p.slot>=0).length,0);
});
test('cancelled executor is awaited and an interrupted material-bearing furnace stays fenced',async()=>{
 const f=fixture();let unwind=false;f.ctx.port.run=async()=>{await f.bot.openFurnace(f.target);f.click(3);f.kernel.smeltExecution.cancel('stopped');await new Promise(r=>setTimeout(r,25));unwind=true;return {status:'cancelled',code:'stopped',cleanup:'released'};};
 await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert(unwind);assert.equal(f.kernel.fenced,true);assert.equal(f.bot.currentWindow,null);assert.throws(()=>f.client.write('window_click',{windowId:0,slot:9,mode:0,mouseButton:0}),e=>e.code==='cleanup_failed');
});
test('cursor capacity model refuses overflow without drops or synthetic inventory writes',()=>{
 const frame={items:Array.from({length:39},()=>stack(2,64)),carriedItem:stack(1,1)};assert.equal(canReturnSmeltCursor(frame,{items:{1:{stackSize:64}}}),false);frame.items[3]=null;assert.equal(canReturnSmeltCursor(frame,{items:{1:{stackSize:64}}}),true);
});

test('actual native inventory transfer awaits deferred server reconciliation and permits release-use only',async()=>{
 const bot=new EventEmitter(),client=new EventEmitter(),kernel={},writes=[];
 const registry=require('minecraft-data')('1.21.8'),Item=require('prismarine-item')(registry),windows=require('prismarine-windows')('1.21.8');
 const ore=registry.itemsByName.raw_iron.id,coal=registry.itemsByName.coal.id,ingot=registry.itemsByName.iron_ingot.id;
 const raw=(id,n)=>Item.toNotch(new Item(id,n));
 let player=Array.from({length:46},()=>Item.toNotch(null)),menu,cursor=Item.toNotch(null),stateId=0;
 player[9]=raw(ore,2);player[10]=raw(coal,2);
 const target={name:'furnace',position:new Vec3(2,64,0),getProperties:()=>({facing:'north'})};
 Object.assign(bot,{_client:client,registry,version:'1.21.8',QUICK_BAR_START:36,
  entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,
  supportFeature:n=>['stateIdUsed','teleportUsesOwnPacket','blockPlaceHasHandAndIntCursor'].includes(n),
  physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(){}};}},pathfinder:{goto(){},setGoal(){}},
  setControlState(){},clearControlStates(){},blockAt:()=>target,world:{raycast:()=>target},
  async openFurnace(b){client.write('block_place',{location:b.position,hand:0});menu=Array.from({length:39},()=>Item.toNotch(null));menu.splice(3,36,...player.slice(9,45));bot.currentWindow=windows.createWindow(4,'minecraft:furnace','Furnace');await sendFrame(4);return bot.currentWindow;}
 });
 const sendFrame=id=>new Promise(resolve=>setImmediate(()=>{client.emit('window_items',{windowId:id,stateId:++stateId,items:structuredClone(id===0?player:menu),carriedItem:structuredClone(cursor)});resolve();}));
 client.write=(name,p)=>{writes.push({name,...structuredClone(p)});
  if(name==='window_click'){
   if(p.slot>=0){for(const s of p.changedSlots)menu[s.location]=structuredClone(s.item);cursor=structuredClone(p.cursorItem);}
   void sendFrame(p.windowId);
  }
  if(name==='close_window'&&p.windowId===4){player.splice(9,36,...menu.slice(3,39));}
 };
 require('mineflayer/lib/plugins/inventory')(bot,{hideErrors:false});bot.quickBarSlot=0;
 await sendFrame(0);installSmeltFence(bot,kernel);
 const port={quarantined:false,async run(){const w=await bot.openFurnace(target);
  await bot.transfer({window:w,itemType:coal,metadata:null,count:1,sourceStart:3,sourceEnd:39,destStart:1,destEnd:2});
  await bot.transfer({window:w,itemType:ore,metadata:null,count:1,sourceStart:3,sourceEnd:39,destStart:0,destEnd:1});
  menu[0]=Item.toNotch(null);menu[1]=Item.toNotch(null);menu[2]=raw(ingot,1);await sendFrame(4);
  await bot.putAway(2);bot.closeWindow(w);bot.deactivateItem();return {status:'done',cleanup:'released'};
 }};
 const r=await runNativeSmelt({bot,kernel,port,id:'native-plugin',args:{item:'minecraft:raw_iron',count:1},options:{expiresAt:performance.now()+5000,validateEffect:()=>true},inspect:()=>({visible:true,block:'furnace',distance:2,eyeDistance:2}),mayBreak:()=>true});
 assert.deepEqual(r.evidence,{item:'minecraft:iron_ingot',count:1});assert(writes.some(p=>p.name==='block_dig'&&p.status===5));assert.equal(kernel.fenced,undefined);
});


test('smelt absent/missing profiles reject before observation; enabled profile requires actual output identity/count',async()=>{
 for(const mode of ['absent','missing','enabled','input-lie','count-lie']){let calls=0,reads=0,seq=0;
  const bridge={survivalOps:mode==='absent'?[]:['mc.smelt'],port:{quarantined:false},close:async()=>{},observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
  if(mode!=='missing')bridge.runSmelt=async(id,args,o)=>{calls++;assert(o.validateEffect({x:0,y:64,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{item:mode==='input-lie'?args.item:'minecraft:iron_ingot',count:mode==='count-lie'?2:1}};};
  const session=createWireSession({bridge,bodyId:'h_smelt',name:'[AI] Smelter',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
  const before=reads,r=await session.act({jsonrpc:'2.0',id:'smelt',method:'mc.smelt',params:{body:'h_smelt',deadline_s:10,args:{item:'minecraft:raw_iron',count:1}}});
  assert.equal(r.code,mode==='enabled'?'smelted':mode.endsWith('lie')?'interrupted':'unsupported');assert.equal(calls,['absent','missing'].includes(mode)?0:1);if(['absent','missing'].includes(mode))assert.equal(reads,before);
  await session.close();
 }
});

test('missing authoritative synchronization is bounded and fences the actor',async()=>{
 const f=fixture();f.bot._syncWindow=async()=>new Promise(()=>{});f.options.expiresAt=performance.now()+10;const start=performance.now();await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert(performance.now()-start<2000);assert.equal(f.kernel.fenced,true);assert.equal(f.calls,0);
});

const extraInputs={sand:'glass',cobblestone:'stone',stone:'smooth_stone',clay_ball:'brick',clay:'terracotta',beef:'cooked_beef',porkchop:'cooked_porkchop',chicken:'cooked_chicken',mutton:'cooked_mutton',rabbit:'cooked_rabbit',cod:'cooked_cod',salmon:'cooked_salmon',potato:'baked_potato'};
for(const [input,output] of Object.entries(extraInputs))test(`smelt-inputs-v2 ${input}: independent opt-in, native effects and exact output evidence`,async()=>{
 const narrow=fixture({input,output});assert.equal((await narrow.run()).receipt.code,'unsupported');assert.equal(narrow.calls,0);assert.equal(narrow.writes.length,0);
 const broad=fixture({input,output,survivalProfiles:['smelt-inputs-v2']});assert.deepEqual((await broad.run()).evidence,{item:`minecraft:${output}`,count:1});assert.equal(broad.calls,1);assert.equal(broad.kernel.fenced,undefined);
 const falseReceipt=fixture({input,output,survivalProfiles:['smelt-inputs-v2'],effect:false});await assert.rejects(falseReceipt.run(),e=>e.code==='cleanup_failed');assert.equal(falseReceipt.kernel.fenced,true);
});
test('profile validation is fail-closed, snapshots caller config and grants no operation by itself',()=>{
 for(const profiles of [null,{},'smelt-inputs-v2',['unknown'],['toString'],['__proto__']])assert.throws(()=>checkedSurvivalProfiles(profiles,['mc.smelt']));
 assert.throws(()=>checkedSurvivalProfiles(['smelt-inputs-v2'],[]));
 const config=['smelt-inputs-v2'],frozen=checkedSurvivalProfiles(config,['mc.smelt']);config.length=0;assert.deepEqual(frozen,['smelt-inputs-v2']);assert(Object.isFrozen(frozen));
 for(const item of ['sand','mod:sand','minecraft:__proto__','minecraft:toString','minecraft:diamond','minecraft:oak_log'])assert.equal(smeltOutput(item,frozen),undefined,item);
});
test('expanded smelt session rejects wrong output identity/count and unselected extra recipes',async()=>{
 for(const mode of ['selected','default','wrong-item','wrong-count']){
  const bridge={survivalOps:['mc.smelt'],survivalProfiles:mode==='default'?[]:['smelt-inputs-v2'],port:{quarantined:false},close:async()=>{},observe:()=>({connected:true,sessionId:'s',own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]}),runSmelt:async()=>({receipt:{status:'done',cleanup:'released'},evidence:{item:mode==='wrong-item'?'minecraft:brick':'minecraft:glass',count:mode==='wrong-count'?2:1}})};
  const session=createWireSession({bridge,bodyId:'h_smelt',name:'[AI] Smelter',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
  const r=await session.act({jsonrpc:'2.0',id:'extra',method:'mc.smelt',params:{body:'h_smelt',deadline_s:10,args:{item:'minecraft:sand',count:1}}});
  assert.equal(r.code,mode==='selected'?'smelted':'interrupted',mode);await session.close();
 }
});
