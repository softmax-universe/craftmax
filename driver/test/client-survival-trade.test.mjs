import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {merchantOffers,tradeDelta,offerDelta,installTradeFence,runNativeTrade} from '../../client-adapter/survival-trade.mjs';
import {validateMessage,validateResult} from '../src/schema.mjs';
const offer={index:0,give:[{item:'minecraft:emerald',count:2}],get:{item:'minecraft:bread',count:3},remaining:10};
const args={mode:'buy',index:0,times:1,expected:offer};
const request=args=>({jsonrpc:'2.0',id:'trade',method:'mc.trade',params:{body:'h_test',deadline_s:10,args}});
test('strict list/buy schemas reject malformed terms, hidden knobs, repeated trades before dispatch',()=>{
 for(const a of [{mode:'list'},args])assert.equal(validateMessage('to_adapter',request(a)).ok,true);
 for(const a of [{},{mode:'bad'},{mode:'list',index:0},{...args,times:2},{...args,index:-1},{...args,expected:{}},{...args,hidden:true}])assert.equal(validateMessage('to_adapter',request(a)).ok,false,JSON.stringify(a));
 assert.equal(validateResult('mc.trade',{status:'done',code:'traded',note:'',evidence:{mode:'buy',offers:[offer],delta:offerDelta(offer)}}).ok,true);
});
test('native effective price and second input are disclosed, components refused; exact whole inventory delta',()=>{
 const trade={inputItem1:{name:'emerald',count:4},realPrice:2,hasItem2:true,inputItem2:{name:'book',count:1},outputItem:{name:'bread',count:3},maximumNbTradeUses:10,nbTradeUses:0};
 assert.deepEqual(merchantOffers({trades:[trade]})[0].give,[{item:'minecraft:emerald',count:2},{item:'minecraft:book',count:1}]);
 trade.outputItem.components=[{type:'custom_name'}];assert.throws(()=>merchantOffers({trades:[trade]}));
 assert.deepEqual(tradeDelta([{name:'emerald',count:8}],[{name:'emerald',count:6},{name:'bread',count:3}]),offerDelta(offer));
});
function fixture({effect=true,leg=()=>{},policy=()=>true}={}){
 const bot=new EventEmitter(),client=new EventEmitter(),kernel={},writes=[];
 const target={id:4,name:'villager',position:new Vec3(2.5,64,.5)};
 let raw=Array(46).fill(null);raw[9]={itemId:1,itemCount:8};
 const w={id:2,type:'minecraft:merchant',inventoryStart:3,inventoryEnd:39,slots:Array(39).fill(null),selectedItem:null,trades:[{inputItem1:{name:'emerald',count:2},realPrice:2,hasItem2:false,outputItem:{name:'bread',count:3},maximumNbTradeUses:10,nbTradeUses:0}]};
 Object.assign(bot,{_client:client,health:20,entity:{position:new Vec3(.5,64,.5),onGround:true},entities:{4:target},inventory:{id:0,slots:Array(46).fill(null),selectedItem:null},registry:{items:{1:{name:'emerald'},2:{name:'bread'}},itemsByName:{emerald:{id:1},bread:{id:2}}},heldItem:null,world:{raycast:()=>null},blockAt:()=>({}),supportFeature:()=>true,activateEntity:async()=>{},openVillager:async()=>{bot.currentWindow=w;client.emit('window_items',{windowId:2,items:Array(39).fill(null),carriedItem:null});return w;},trade(){},_syncWindow:async()=>client.emit('window_items',{windowId:0,items:structuredClone(raw),carriedItem:null})});
 bot.inventory.slots[9]={name:'emerald',count:8};client.write=(name,p)=>writes.push({name,...p});installTradeFence(bot,kernel);
 const ctx={bot,kernel,id:'test',args,options:{deadline_s:10,expiresAt:performance.now()+10000,validateEffect:policy},nearOthers:()=>false,port:{quarantined:false,async run(){await bot.openVillager(target);bot.trade(w,0,1);await leg({bot,client,w,raw,kernel});client.emit('set_slot',{windowId:2,slot:2,item:{itemId:2,itemCount:3}});client.write('window_click',{windowId:2,slot:2,mode:0,mouseButton:0});bot.currentWindow=null;if(effect){raw[9].itemCount-=2;raw[10]={itemId:2,itemCount:3};}return {status:'done',cleanup:'released'};}}};
 return {...ctx,ctx,w,writes,run:()=>runNativeTrade(ctx)};
}
test('trade requires authoritative exact delta, never only native receipt/prediction',async()=>{
 const f=fixture();assert.deepEqual((await f.run()).evidence.delta,offerDelta(offer));assert.equal(f.kernel.tradeExecution,null);
 for(const f of [fixture({effect:false}),fixture({leg:({raw})=>raw[20]={itemId:2,itemCount:1}})]){await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);}
});
test('changed offer, revocation, nested world effects, SHIFT/drop and duplicate result clicks fence continuation',async()=>{
 for(const mode of ['price','policy','world','shift','drop','repeat','unrelated']){
  let permitted=true;
  const f=fixture({policy:()=>permitted,leg:({client,w})=>{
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
test('initial unsupported/visibility/policy refusals submit no native purchase',async()=>{
 for(const mode of ['complex','offhand','full','hidden','far','policy']){
  const f=fixture();if(mode==='complex')f.bot.inventory.slots[9].components=[{}];if(mode==='offhand')f.bot.inventory.slots[45]={name:'shield',count:1};if(mode==='full')f.bot.inventory.slots.fill({name:'stone',count:64},9,45);
  if(mode==='hidden')f.bot.world.raycast=()=>({});if(mode==='far')f.bot.entities[4].position.x=20;if(mode==='policy')f.ctx.options.validateEffect=()=>false;
  try{const r=await f.run();assert.equal(r.receipt.status,'rejected');}catch(e){assert(['out_of_reach','not_in_claim'].includes(e.code),e.message);}assert.equal(f.writes.length,0,mode);
 }
});
