import test from 'node:test';
import assert from 'node:assert/strict';
import {room,bareDrop,exactDelta} from '../../client-adapter/items.mjs';
import {EventEmitter} from 'node:events';
import {installCancellableOpen} from '../../client-adapter/container-open.mjs';
import {attachGuard} from '../../client-adapter/guard.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
const dirt='minecraft:dirt',p={x:2,y:64,z:0};
const req=(method,args={},id='a')=>({jsonrpc:'2.0',id,method,params:{body:'h_lab',deadline_s:2,args}});
function fixture(authorize=()=>true) {
 const o={sessionId:'s',sequence:1,connected:true,own:{pos:{x:.5,y:64,z:.5},hp:20,dead:false},gui:{type:'player_inventory'},inventory:[],held:null,near:[{name:'dirt',dx:1.5,dy:0,dz:-.5}],entities:[]};
 const calls=[];
 const bridge={port:{quarantined:false,stop:async()=>{}},observe:()=>{o.sequence++;return structuredClone(o);},close:async()=>{},
 inspectBlock:()=>({pos:p,block:'chest',sessionId:'s',sequence:++o.sequence,visible:true,distance:1.6,grounded:true,single:true}),
 runContainer:async(id,op,args)=>{calls.push([op,args]);o.sequence++;return {receipt:{status:'done',cleanup:'released'},size:27,items:[{slot:0,item:dirt,count:5}]};},
 inspectDrops:()=>[{id:1,name:'dirt',count:5,visible:true,pos:{x:5,y:64,z:0}}],runPickup:async()=>{calls.push('pickup');o.inventory=[{slot:9,name:'dirt',count:5}];return {receipt:{status:'done',cleanup:'released'},collected:[{id:1,item:dirt,count:5}]};}};
 return {o,bridge,calls,s:createWireSession({bridge,bodyId:'h_lab',name:'[AI] Lab',owner:{player:'p_owner',data_class:'minor'},authorize})};
}
test('non-block actions cannot be held until deadline by unrelated target block updates',()=>{
 const bot=new EventEmitter();bot._client=new EventEmitter();bot.registry={blocksByStateId:{1:{name:'chest'}}};
 const guard=attachGuard(bot,()=>{}, {kind:'view_container',...p});
 bot._client.emit('block_change',{location:p,type:1});assert.equal(guard.confirmed(),true);guard.close();
});
test('cancel native denied-open waiters without fabricated window events; later windows cannot resume old work',async()=>{
 const bot=new EventEmitter(),kernel={};let continued=0,observer=0;
 bot.on('windowOpen',()=>observer++);
 bot.openBlock=async()=>{const w=await new Promise(resolve=>{const listener=w=>{bot.off('windowOpen',listener);resolve(w);};bot.on('windowOpen',listener);});continued++;return w;};
 installCancellableOpen(bot,kernel);
 const pending=bot.openBlock();assert.equal(bot.listenerCount('windowOpen'),2);kernel.cancelOpen();
 await assert.rejects(pending,/cancelled/);assert.equal(bot.listenerCount('windowOpen'),1);assert.equal(observer,0);
 const next=bot.openBlock();const w={id:2};bot.emit('windowOpen',w);assert.equal(await next,w);assert.equal(continued,1);assert.equal(observer,1);assert.equal(kernel.cancelOpen,null);
});
test('capacity includes all36 storage slots, partial nonselected stacks, excludes armor and component stacks',()=>{
 const o={inventory:Array.from({length:36},(_,i)=>({slot:i+9,name:'stone',count:64})),gui:{type:'player_inventory'}};
 assert.equal(room(o,dirt),0);o.inventory[20]={slot:29,name:'dirt',count:63};assert.equal(room(o,dirt),1);
 o.inventory[20].complex=true;assert.equal(room(o,dirt),0);o.inventory.pop();assert.equal(room(o,dirt),64);
 o.inventory.push({slot:45,name:'dirt',count:1});assert.equal(room(o,dirt),64);
 assert.equal(bareDrop('minecraft:stone',o),null);assert.equal(bareDrop(dirt,o),dirt);assert.equal(bareDrop('minecraft:diamond_ore',o),undefined);
 o.inventory.push({slot:44,name:'iron_pickaxe',count:1});assert.equal(bareDrop(dirt,o),undefined);
 assert.equal(exactDelta([{item:dirt,count:3}],[{item:dirt,count:4},{item:'minecraft:stone',count:1}],dirt,1),false);
});
test('dig fullness is enforced across all36 slots before submission',async()=>{
 const f=fixture();f.o.inventory=Array.from({length:36},(_,i)=>({slot:i+9,name:'stone',count:64}));
 f.bridge.inspectBlock=()=>({pos:p,block:'dirt',sessionId:'s',sequence:++f.o.sequence,visible:true,distance:1.6,eyeDistance:2});
 f.bridge.port.run=async()=>{throw new Error('must not mutate');};
 assert.equal((await f.s.act(req('mc.dig',{...p,expectedBlock:dirt}))).code,'inventory_full');
});
test('full inventory pickup refuses before invoking body; only collection packets plus exact inventory delta prove success',async()=>{
 const f=fixture(); f.o.inventory=Array.from({length:36},(_,i)=>({slot:i+9,name:'stone',count:64}));
 assert.equal((await f.s.act(req('mc.pickup'))).code,'inventory_full');assert.equal(f.calls.length,0);
 f.o.inventory=[];assert.equal((await f.s.act(req('mc.pickup'))).code,'picked_up');
 const g=fixture();g.bridge.runPickup=async()=>({receipt:{status:'done',cleanup:'released'},collected:[{id:1,item:dirt,count:5}]});assert.equal((await g.s.act(req('mc.pickup'))).code,'interrupted');
});
test('foreign drops are opaque no_item before visibility/fullness checks, never dispatched',async()=>{
 for(const visible of [true,false,undefined]) {
  const f=fixture(request=>request.params.args.x===undefined?true:'not_in_claim');
  f.o.inventory=Array.from({length:36},(_,i)=>({slot:i+9,name:'stone',count:64}));
  f.bridge.inspectDrops=()=>[{id:1,name:'dirt',count:5,visible,pos:{x:5,y:64,z:0}}];
  assert.deepEqual(await f.s.act(req('mc.pickup')),{status:'rejected',code:'no_item',note:'',evidence:{}});
  assert.deepEqual(f.calls,[]);
 }
});
test('a different policy refusal is preserved, not hidden as absent pickup',async()=>{
 const f=fixture(request=>request.params.args.x===undefined?true:'unsupported');
 assert.equal((await f.s.act(req('mc.pickup'))).code,'unsupported');assert.deepEqual(f.calls,[]);
});
test('container preflight refuses double chest without opening; view uses real window snapshot',async()=>{
 const f=fixture();f.bridge.inspectBlock=()=>({pos:p,block:'chest',sessionId:'s',sequence:++f.o.sequence,visible:true,distance:1,grounded:true,single:false});
 assert.equal((await f.s.act(req('mc.view_container',p))).code,'unsupported');assert.equal(f.calls.length,0);
 const g=fixture();assert.deepEqual((await g.s.act(req('mc.view_container',p))).evidence.items,[{slot:0,item:dirt,count:5}]);
});
test('occluded or unverified drops refuse without dispatch or movement',async()=>{
 for(const visible of [false,undefined]) {
  const f=fixture();f.bridge.inspectDrops=()=>[{id:1,name:'dirt',count:5,visible,pos:{x:5,y:64,z:0}}];
  assert.equal((await f.s.act(req('mc.pickup'))).code,'out_of_reach');assert.deepEqual(f.calls,[]);
 }
});
test('actual transfer window gate rejects double/component/stop/target transition before first native click',async()=>{
 for(const change of ['double','components','nbt','stop','target','valid']) for(const op of ['mc.take','mc.store']) {
  const f=fixture();f.o.inventory=[{slot:9,name:'dirt',count:3}];let clicks=0;
  const bot=new EventEmitter(),kernel={};bot.closeWindow=()=>{bot.currentWindow=null;};
  bot.openBlock=async()=>{const w={inventoryStart:change==='double'?54:27,slots:[{name:'dirt',count:5,...(change==='components'?{components:[{}]}:change==='nbt'?{nbt:{}}:{})}]};bot.currentWindow=w;return w;};
  installCancellableOpen(bot,kernel);
  const view=f.bridge.runContainer;
  f.bridge.runContainer=async(id,kind,args,options)=>{
   if(kind==='mc.view_container') return view(id,kind,args);
   kernel.validateWindow=options.validateWindow;
   if(change==='target') f.bridge.inspectBlock=()=>({pos:p,block:'chest',visible:true,distance:1,grounded:true,single:false});
   if(change==='stop') void f.s.act(req('mc.stop',{},'stop'));
   try {
    await bot.openBlock({position:p});clicks++; // upstream's first withdraw/deposit
    return {receipt:{status:'failed',cleanup:'released'},size:27,items:[]};
   } catch { return {receipt:{status:'failed',cleanup:'released'},size:27,items:[]}; }
   finally {kernel.validateWindow=null;}
  };
  await f.s.act(req(op,{...p,item:dirt,count:1}));
  assert.equal(clicks,change==='valid'?1:0,`${op} ${change}`);
  if(change!=='valid') assert.equal(bot.currentWindow,null);
 }
});
test('take clamps capacity and requires equal opposite container and player deltas',async()=>{
 for(const lie of [false,true]) {
 const f=fixture();f.o.inventory=Array.from({length:36},(_,i)=>({slot:i+9,name:'stone',count:64}));f.o.inventory[22]={slot:31,name:'dirt',count:63};
 f.bridge.runContainer=async(id,op,args)=>{f.calls.push([op,args]);f.o.sequence++;if(op==='mc.take') {assert.equal(args.count,1);if(!lie)f.o.inventory[22].count++;}return {receipt:{status:'done',cleanup:'released'},size:27,items:[{slot:0,item:dirt,count:f.calls.some(([kind])=>kind==='mc.take')?4:5}]};};
 assert.equal((await f.s.act(req('mc.take',{...p,item:dirt,count:100}))).code,lie?'interrupted':'taken');
 }
});
test('double containers authorize both halves before opening or disclosing slots',async()=>{
 const f=fixture(request=>request.params.args.x===3?'not_in_claim':true);
 f.bridge.inspectBlock=()=>({pos:p,block:'chest',sessionId:'s',sequence:++f.o.sequence,visible:true,distance:1,grounded:true,single:false,halves:[p,{...p,x:3}]});
 assert.deepEqual(await f.s.act(req('mc.view_container',p)),{status:'rejected',code:'not_in_claim',note:'',evidence:{}});
 assert.deepEqual(f.calls,[]);
 const g=fixture();g.bridge.inspectBlock=()=>({pos:p,block:'chest',sessionId:'s',sequence:++g.o.sequence,visible:true,distance:1,grounded:true,single:false,halves:[p,{...p,x:3}]});
 g.bridge.runContainer=async()=>({receipt:{status:'done',cleanup:'released'},size:54,items:[{slot:27,item:dirt,count:5}]});
 assert.deepEqual((await g.s.act(req('mc.view_container',p))).evidence.items,[{slot:27,item:dirt,count:5}]);
});
test('covered container refuses before opening',async()=>{
 const f=fixture(),inspect=f.bridge.inspectBlock;f.bridge.inspectBlock=()=>({...inspect(),covered:true});
 assert.equal((await f.s.act(req('mc.view_container',p))).code,'out_of_reach');assert.deepEqual(f.calls,[]);
});
test('locked-open signal requires an actual vanilla server system denial during a container act',()=>{
 const bot=new EventEmitter();bot._client=new EventEmitter();const refused=[];
 const guard=attachGuard(bot,reason=>refused.push(reason),{kind:'view_container'});
 bot.emit('messagestr','locked','chat',{json:{translate:'container.isLocked'}},null);
 bot.emit('messagestr','locked','system',{json:{translate:'container.isLocked'}},'player');
 assert.deepEqual(refused,[]);
 bot.emit('messagestr','locked','system',{json:{translate:'container.isLocked'}},null);
 assert.deepEqual(refused,['container_locked']);
 bot.emit('messagestr','blocked: human-container detail','game_info',{},null);
 bot.emit('messagestr','locked','game_info',{json:{translate:'container.isLocked'}},'player');
 assert.deepEqual(refused,['container_locked']);
 bot.emit('messagestr','locked','game_info',{json:{translate:'container.isLocked'}},null);
 assert.deepEqual(refused,['container_locked','container_locked']);
 bot._client.emit('action_bar',{text:{type:'string',value:'container.isLocked'}});
 assert.equal(refused.length,2);
 bot._client.emit('action_bar',{text:{type:'compound',value:{translate:{type:'string',value:'container.isLocked'}}}});
 assert.equal(refused.length,3);guard.close();
 assert.equal(bot._client.listenerCount('action_bar'),0);
});
test('merge-space withdrawal uses real lower-level transfer only when empty slots are absent',async()=>{
 const bot=new EventEmitter(),kernel={},calls=[];
 const w={inventoryStart:27,inventoryEnd:63,withdraw:async(...args)=>calls.push(['withdraw',args])};
 bot.openBlock=async()=>w;let empty=0;bot.inventory={emptySlotCount:()=>empty};bot.transfer=async options=>calls.push(['transfer',options]);
 installCancellableOpen(bot,kernel);await bot.openBlock();
 await w.withdraw(1,null,1);assert.equal(calls[0][0],'transfer');assert.equal(calls[0][1].count,1);assert.equal(calls[0][1].window,w);
 empty=1;await w.withdraw(1,null,1);assert.equal(calls[1][0],'withdraw');
});
test('server denial is opaque and does not submit transfer; stop between view and transfer prevents mutation',async()=>{
 const f=fixture();f.bridge.runContainer=async()=>({receipt:{status:'failed',code:'protection_refused'}});assert.deepEqual(await f.s.act(req('mc.take',{...p,item:dirt,count:1})),{status:'failed',code:'interrupted',note:'',evidence:{}});
 const g=fixture();
 // Avoid awaiting a reentrant stop (which itself awaits the active task).
 g.bridge.runContainer=async()=>{void g.s.act(req('mc.stop',{},'stop'));return {receipt:{status:'done',cleanup:'released'},size:27,items:[{slot:0,item:dirt,count:5}]};};
 assert.equal((await g.s.act(req('mc.take',{...p,item:dirt,count:1}))).code,'stopped');
});
