import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {merchantOffers,tradeDelta,offerDelta,installTradeFence,runNativeTrade} from '../../client-adapter/survival-trade.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
import {validateMessage,validateResult} from '../src/schema.mjs';
const offer={index:0,give:[{item:'minecraft:emerald',count:2}],get:{item:'minecraft:bread',count:3},remaining:10};
const args={mode:'buy',index:0,times:1,expected:offer};
const request=args=>({jsonrpc:'2.0',id:'trade',method:'mc.trade',params:{body:'h_test',deadline_s:10,args}});
test('strict list/buy schemas reject malformed terms, hidden knobs, repeated trades before dispatch',()=>{
 for(const a of [{mode:'list'},args])assert.equal(validateMessage('to_adapter',request(a)).ok,true);
 for(const a of [{},{mode:'bad'},{mode:'list',index:0},{...args,times:2},{...args,index:-1},{...args,expected:{}},{...args,hidden:true}])assert.equal(validateMessage('to_adapter',request(a)).ok,false,JSON.stringify(a));
 assert.equal(validateResult('mc.trade',{status:'done',code:'traded',note:'',evidence:{mode:'buy',offers:[offer],delta:offerDelta(offer)}}).ok,true);
});
test('trade capability requires opt-in AND native method; session rejects mismatched evidence',async()=>{
 for(const mode of ['absent','missing','enabled','delta']){
  let reads=0,calls=0;
  const bridge={survivalOps:mode==='absent'?[]:['mc.trade'],port:{quarantined:false},close:async()=>{},observe:()=>({connected:true,sessionId:'s',sequence:++reads,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]})};
  if(mode!=='missing')bridge.runTrade=async(id,a,o)=>{calls++;assert(o.validateEffect({x:0,y:64,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{mode:'buy',offers:[offer],delta:mode==='delta'?[]:offerDelta(offer)}};};
  const s=createWireSession({bridge,bodyId:'h_test',name:'[AI] Merchant',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
  const before=reads,r=await s.act(request(args));assert.equal(r.code,['absent','missing'].includes(mode)?'unsupported':mode==='delta'?'interrupted':'traded');
  assert.equal(calls,['absent','missing'].includes(mode)?0:1);if(['absent','missing'].includes(mode))assert.equal(reads,before);
  await s.close();
 }
});
test('native effective price and second input are disclosed, components refused; exact whole inventory delta',()=>{
 const trade={inputItem1:{name:'emerald',count:4},realPrice:2,hasItem2:true,inputItem2:{name:'book',count:1},outputItem:{name:'bread',count:3},maximumNbTradeUses:10,nbTradeUses:0};
 assert.deepEqual(merchantOffers({trades:[trade]})[0].give,[{item:'minecraft:emerald',count:2},{item:'minecraft:book',count:1}]);
 trade.outputItem.components=[{type:'custom_name'}];assert.throws(()=>merchantOffers({trades:[trade]}));
 assert.deepEqual(tradeDelta([{name:'emerald',count:8}],[{name:'emerald',count:6},{name:'bread',count:3}]),offerDelta(offer));
});
function fixture({effect=true,leg=()=>{},policy=()=>true,basePrice=2,carried=8}={}){
 const bot=new EventEmitter(),client=new EventEmitter(),kernel={},writes=[];
 const target={id:4,name:'villager',position:new Vec3(2.5,64,.5)};
 let raw=Array(46).fill(null);raw[9]={itemId:1,itemCount:carried};
 const w={id:2,type:'minecraft:merchant',inventoryStart:3,inventoryEnd:39,slots:Array(39).fill(null),selectedItem:null,trades:[{inputItem1:{name:'emerald',count:2},realPrice:2,hasItem2:false,outputItem:{name:'bread',count:3},maximumNbTradeUses:10,nbTradeUses:0}]};
 Object.assign(bot,{_client:client,health:20,entity:{position:new Vec3(.5,64,.5),onGround:true},entities:{4:target},inventory:{id:0,slots:Array(46).fill(null),selectedItem:null},registry:{items:{1:{name:'emerald'},2:{name:'bread'}},itemsByName:{emerald:{id:1},bread:{id:2}}},heldItem:null,world:{raycast:()=>null},blockAt:()=>({}),supportFeature:()=>true,activateEntity:async()=>{},openVillager:async()=>{bot.currentWindow=w;client.emit('window_items',{windowId:2,items:Array(39).fill(null),carriedItem:null});return w;},trade(){},_syncWindow:async()=>client.emit('window_items',{windowId:0,items:structuredClone(raw),carriedItem:null})});
 Object.assign(bot,{physics:{simulatePlayer:()=>({pos:bot.entity.position.offset(.02,0,0),apply(b){b.entity.position=this.pos.clone();}})},pathfinder:{goto(){},setGoal(){}},setControlState(){}});
 w.trades[0].inputItem1.count=basePrice;
 bot.inventory.slots[9]={name:'emerald',count:carried};client.write=(name,p)=>writes.push({name,...p});installTradeFence(bot,kernel);
 const ctx={bot,kernel,id:'test',args,options:{deadline_s:10,expiresAt:performance.now()+10000,validateEffect:policy},nearOthers:()=>false,port:{quarantined:false,async run(){const view=await bot.openVillager(target);assert(view.trades[0].inputItem1.count<=carried,'pinned task material precheck');bot.trade(view,0,1);assert.equal(w.trades[0].inputItem1.count,basePrice,'native base price unchanged');await leg({bot,client,w,raw,kernel});client.emit('set_slot',{windowId:2,slot:2,item:{itemId:2,itemCount:3}});client.write('window_click',{windowId:2,slot:2,mode:0,mouseButton:0});bot.currentWindow=null;if(effect){raw[9].itemCount-=2;if(!raw[9].itemCount)raw[9]=null;raw[10]={itemId:2,itemCount:3};}return {status:'done',cleanup:'released'};}}};
 return {...ctx,ctx,w,writes,run:()=>runNativeTrade(ctx)};
}
test('trade requires authoritative exact delta, never only native receipt/prediction',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence.delta,offerDelta(offer));assert.equal(f.kernel.tradeExecution,null);
 for(const f of [fixture({effect:false}),fixture({leg:({raw})=>raw[20]={itemId:2,itemCount:1}})]){await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);}
});
test('task precheck uses effective price with exact funds and preserves native base price',async()=>{
 for(const basePrice of [1,4]){
  const f=fixture({basePrice,carried:2});
  assert.deepEqual((await f.run()).evidence.delta,offerDelta(offer));
  assert.equal(f.kernel.fenced,undefined);
 }
});
test('changed offer, revocation, nested world effects, SHIFT/drop and duplicate result clicks fence continuation',async()=>{
 for(const mode of ['price','policy','world','shift','drop','repeat','unrelated','window']){
  let permitted=true;
   const f=fixture({policy:()=>permitted,leg:({bot,client,w})=>{
   if(mode==='window')bot.currentWindow={...w};
   if(mode==='price')w.trades[0].realPrice=4;if(mode==='policy')permitted=false;
   if(mode==='world')client.write('block_place',{});
   if(mode==='shift')client.write('window_click',{windowId:2,slot:2,mode:1,mouseButton:0});
   if(mode==='drop')client.write('window_click',{windowId:2,slot:-999,mode:0,mouseButton:0});
   if(mode==='unrelated')client.emit('set_slot',{windowId:2,slot:5,item:{itemId:99,itemCount:1,components:[{}]}});
   if(mode==='repeat'){client.emit('set_slot',{windowId:2,slot:2,item:{itemId:2,itemCount:3}});client.write('window_click',{windowId:2,slot:2,mode:0,mouseButton:0});}
  }});
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed',mode);assert.equal(f.kernel.fenced,true,mode);
  assert(f.writes.length<2,mode);assert.throws(()=>f.bot._client.write('select_trade',{slot:0}),mode);
 }
});
test('native player-slot updates preserve merchant mapping and reject new components/equipment before click',async()=>{
 for(const slotId of [0,9,35,36,40]){
  const f=fixture({leg:({client})=>client.emit('set_player_inventory',{slotId,contents:{itemId:1,itemCount:1,components:[{type:'custom_name'}]}})});
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.writes.length,0,String(slotId));
 }
});
test('motion is checked at physics and packet boundaries and remains denied after retirement',async()=>{
 for(const mode of ['policy','stop','deadline','control','path','prediction']){
  let allowed=true;
  const f=fixture({policy:()=>allowed,leg:({bot,client})=>{
   assert.throws(()=>bot.setControlState('forward',true));
   assert.throws(()=>bot.pathfinder.goto({x:1}));
   assert.throws(()=>bot.pathfinder.setGoal({x:1}));
   if(mode==='prediction')bot.physics.simulatePlayer().apply(bot);
   if(mode==='policy'||mode==='prediction')allowed=false;
   if(mode==='stop')bot.interrupt_code='stop';
   if(mode==='deadline')f.ctx.options.expiresAt=performance.now()-1;
   if(['control','path'].includes(mode))throw new Error('retire');
   client.write('position',{x:.52,y:64,z:.5});
   if(mode==='prediction')assert.equal(bot.entity.position.x,.5,'unsent prediction rolled back');
  }});
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed',mode);
  const count=f.writes.length;
  for(const name of ['position','position_look','look','flying'])f.bot._client.write(name,{x:.52,y:64,z:.5});
  f.bot.physics.simulatePlayer().apply(f.bot);
  assert.equal(f.writes.length,count,mode);
  assert.equal(f.writes.some(p=>p.name==='position'),false,mode);
 }
});
test('synchronous policy cannot change merchant custody, visibility, actor or packet before final effect',async()=>{
 for(const mode of ['target','hidden','actor','packet']){
  let armed=false,mutated=false,packet;
  const f=fixture({policy:()=>{if(armed&&!mutated){mutated=true;if(mode==='target')f.bot.entities[4].position.x=3.1;if(mode==='hidden')f.bot.world.raycast=()=>({});if(mode==='actor')f.bot.entity.position.x+=.01;if(mode==='packet')packet.slot=1;}return true;},leg:({client})=>{
   armed=true;packet={windowId:2,slot:0,mode:0,mouseButton:0};client.write('window_click',packet);
  }});
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed',mode);
  assert.equal(f.writes.length,0,mode);
 }
});
test('initial unsupported/visibility/policy refusals submit no native purchase',async()=>{
 for(const mode of ['complex','offhand','full','hidden','far','policy']){
  const f=fixture();if(mode==='complex')f.bot.inventory.slots[9].components=[{}];if(mode==='offhand')f.bot.inventory.slots[45]={name:'shield',count:1};if(mode==='full')f.bot.inventory.slots.fill({name:'stone',count:64},9,45);
  if(mode==='hidden')f.bot.world.raycast=()=>({});if(mode==='far')f.bot.entities[4].position.x=20;if(mode==='policy')f.ctx.options.validateEffect=()=>false;
  try{const r=await f.run();assert.equal(r.receipt.status,'rejected');}catch(e){assert(['out_of_reach','not_in_claim'].includes(e.code),e.message);}assert.equal(f.writes.length,0,mode);
 }
});
