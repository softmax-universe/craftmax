import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {installTillSowFence,runNativeTillSow,safeFarmingItem} from '../../client-adapter/survival-till-sow.mjs';
import {createRequire} from 'node:module';
import {createWireSession} from '../../client-adapter/session.mjs';
function fixture({effect=true,leg=()=>{},policy=()=>true,farmland=false}={}) {
 let time=0,sends=0,calls=0;
 const client=new EventEmitter(),kernel={},soil={name:farmland?'farmland':'dirt',stateId:farmland?2:1,position:new Vec3(2,63,0)},top={name:'air',stateId:0,position:new Vec3(2,64,0)};
 const bot={_client:client,entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},health:20,
  inventory:{slots:Array(46).fill(null),items(){return this.slots.filter(Boolean);}},registry:{items:{1:{name:'wheat_seeds'}},blocksByStateId:{0:{name:'air'},2:{name:'farmland'},3:{name:'wheat'}}},
  physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},
  blockAt:p=>p.y===63?soil:top,world:{raycast:()=>null},
  async equip(item){bot.heldItem=item;client.write('held_item_slot',{slotId:item.slot-36});},
  async activateBlock(b){await leg({bot,soil,top});client.write('block_place',{location:b.position,direction:1,hand:0});},
  async placeBlock(b){await leg({bot,soil,top});client.write('block_place',{location:b.position,direction:1,hand:0});}};
 bot.inventory.slots[36]={name:'wooden_hoe',count:1,slot:36};bot.inventory.slots[37]={name:'wheat_seeds',count:3,slot:37};
 client.write=(name,p)=>{if(name!=='block_place')return;sends++;
  if(effect){if(bot.heldItem.name==='wooden_hoe'){soil.name='farmland';soil.stateId=2;client.emit('block_change',{location:soil.position,type:2});}
  else{top.name='wheat';top.stateId=3;client.emit('block_change',{location:top.position,type:3});client.emit('set_slot',{windowId:0,slot:37,item:{itemId:1,itemCount:2}});}}};
 installTillSowFence(bot,kernel);
 const options={expiresAt:1000,deadline_s:10,validateEffect:p=>policy(p)};
 const port={quarantined:false,async run(id,op,args){calls++;assert.equal(op,'mc.till_sow');assert.equal(args.seed,'wheat_seeds');
  if(soil.name!=='farmland'){await bot.equip(bot.inventory.slots[36],'hand');await bot.activateBlock(soil);}
  await bot.equip(bot.inventory.slots[37],'hand');await bot.placeBlock(soil,new Vec3(0,1,0));return {status:'done',cleanup:'released'};}};
 const ctx={bot,kernel,port,id:'farm',args:{x:2,y:63,z:0,seed:'minecraft:wheat_seeds'},options,nearOthers:()=>false,inspect:()=>({visible:true,distance:2,eyeDistance:3,overlaps:false}),now:()=>time,poll:async()=>{time+=100;}};
 return {...ctx,run:()=>runNativeTillSow(ctx),ctx,soil,top,client,get sends(){return sends;},get calls(){return calls;}};
}
test('farming admits native vanilla hoe Damage NBT but not effect-bearing components or extra NBT',()=>{
 const require=createRequire(import.meta.url),data=require('minecraft-data')('1.21.8'),Item=require('prismarine-item')('1.21.8');
 const hoe=new Item(data.itemsByName.wooden_hoe.id,1);assert(hoe.nbt);assert.equal(safeFarmingItem(hoe),true);
 assert.equal(safeFarmingItem({...hoe,components:[{type:'damage',data:1}]}),true);
 for(const type of ['enchantments','attribute_modifiers','consumable','tool'])assert.equal(safeFarmingItem({...hoe,components:[{type,data:{}}]}),false);
 assert.equal(safeFarmingItem({...hoe,removedComponents:['tool']}),false);
 assert.equal(safeFarmingItem({...hoe,nbt:{...hoe.nbt,value:{...hoe.nbt.value,Enchantments:{type:'list',value:[]}}}}),false);
});
test('till/sow composes pinned act and requires native crop plus selected seed loss',async()=>{
 for(const farmland of [false,true]){const f=fixture({farmland});assert.deepEqual((await f.run()).evidence,{pos:{x:2,y:63,z:0},seed:'minecraft:wheat_seeds'});assert.equal(f.sends,farmland?1:2);assert.equal(f.kernel.tillSowExecution,null);}
 const f=fixture({effect:false});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);assert.equal(f.sends,1,'no sow before real farmland');
});
test('till/sow retires after sent sow with neither, crop-only, seed-only or wrong seed count',async()=>{
 for(const mode of ['neither','crop','seed','wrong']) {
  const f=fixture({farmland:true,effect:false}),write=f.client.write;
  // Keep the real final-send wrapper, suppress only selected inbound replies.
  const emit=f.client.emit;
  f.client.emit=function(name,p){if(name==='block_change'&&mode==='seed')return false;if(name==='set_slot'&&mode==='crop')return false;if(name==='set_slot'&&mode==='wrong')p={...p,item:{...p.item,itemCount:1}};return emit.call(this,name,p);};
  if(mode!=='neither')f.port.run=async()=>{await f.bot.equip(f.bot.inventory.slots[37],'hand');await f.bot.placeBlock(f.soil,new Vec3(0,1,0));f.top.name='wheat';f.top.stateId=3;f.client.emit('block_change',{location:f.top.position,type:3});f.client.emit('set_slot',{windowId:0,slot:37,item:{itemId:1,itemCount:2}});return {status:'done',cleanup:'released'};};
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed',mode);assert.equal(f.kernel.fenced,true,mode);assert.throws(()=>f.client.write('block_place',{}),e=>e.code==='cleanup_failed');
  emit.call(f.client,'block_change',{location:f.top.position,type:3});assert.equal(f.kernel.fenced,true,'late correction cannot release retired actor');
 }
});
test('till/sow denies final-look policy revocation and occupied/replaced cells',async()=>{
 for(const reason of ['policy','soil','top','stop','deadline']){let permitted=true,f;
  f=fixture({policy:()=>permitted,leg:()=>{if(reason==='policy')permitted=false;if(reason==='soil')f.soil.stateId=99;if(reason==='top')f.top.name='chest';if(reason==='stop')f.bot.interrupt_code='stop';if(reason==='deadline')f.options.expiresAt=0;}});
  await assert.rejects(f.run());assert.equal(f.sends,0,reason);
 }
});
test('till/sow authorizes soil and planting cell before reads; no hidden transfers',async()=>{
 const f=fixture({policy:p=>p.y!==64});f.ctx.inspect=()=>assert.fail('no inspection after denial');await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.calls,0);
 const g=fixture();g.bot.inventory.slots[9]={...g.bot.inventory.slots[37],slot:9};g.bot.inventory.slots[37]=null;assert.equal((await g.run()).receipt.code,'unsupported');assert.equal(g.calls,0);
 const h=fixture();h.ctx.nearOthers=()=>true;await assert.rejects(h.run(),e=>e.code==='not_in_claim');assert.equal(h.calls,0);
});
test('till/sow blocks movement, extra interactions and late writes after uncertain cleanup',async()=>{
 for(const what of ['move','click','dig','extra','equip']){const f=fixture({leg:async({bot})=>{
  if(what==='move')bot.setControlState('forward',true);
  if(what==='click')bot._client.write('window_click',{});
  if(what==='dig')bot._client.write('block_dig',{status:0});
  if(what==='extra')bot._client.write('block_place',{location:new Vec3(9,63,0),direction:1,hand:0});
  if(what==='equip')await bot.equip({name:'chest',slot:9},'hand');
 }});await assert.rejects(f.run());assert.equal(f.sends,0);assert.equal(f.kernel.fenced,true);assert.throws(()=>f.client.write('block_place',{}),e=>e.code==='cleanup_failed');}
});
test('till/sow rolls back only tracked unsent predictions and fences unreconciled native movement',async()=>{
 for(const mode of ['prediction','inbound']){
  let f,permitted=true;
  f=fixture({policy:()=>permitted,leg:({bot})=>{
   if(mode==='prediction'){const state=bot.physics.simulatePlayer();state.pos.x+=.04;state.apply(bot);}
   else bot.entity.position.x+=.04; // Untracked native position cannot be rewritten.
   permitted=false;bot._client.write('position',{x:.54,y:64,z:.5});
  }});
  await assert.rejects(f.run());
  assert.equal(f.bot.entity.position.x,mode==='prediction'?.5:.54);
  if(mode==='inbound')assert.equal(f.kernel.fenced,true);
 }
});
test('till/sow stationary tolerance cannot cross an unauthorized actor support/corner cell',async()=>{
 let armed=false;
 const f=fixture({policy:p=>!armed || !(p.x===1 && p.y===63),leg:({bot})=>{
  armed=true;const state=bot.physics.simulatePlayer();state.pos.x+=.04;state.apply(bot);
  assert.equal(bot.entity.position.x,.69);f.kernel.tillSowExecution.check();
 }});
 // Put the right actor edge within the numerical tolerance of a cell boundary.
 f.bot.entity.position.x=.69;
 await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.sends,0);
});
test('till/sow consumes real set_player_inventory slotId shape, never receipt-only evidence',async()=>{
 const f=fixture({farmland:true}),emit=f.client.emit;
 f.client.emit=function(name,p){if(name==='set_slot')return emit.call(this,'set_player_inventory',{slotId:1,contents:p.item});return emit.call(this,name,p);};
 assert.equal((await f.run()).evidence.seed,'minecraft:wheat_seeds');
});
test('till/sow bridge close retains ownership until the complete native operation unwinds',async()=>{
 const {createBodyBridge}=await import('../../client-adapter/body-bridge.mjs');
 const f=fixture(),bot=f.bot,body={running:false,unwound:true};
 Object.setPrototypeOf(bot,EventEmitter.prototype);EventEmitter.call(bot);
 const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>body,nearOthers:()=>false,placementSupport:()=>null,
  observe:()=>({connected:true,own:{dead:false,pos:bot.entity.position},near:[],view:[],entities:[]})};
 const bridge=await createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.till_sow']});
 let entered=false,release;
 bridge.inspectBlock=()=>({visible:true,distance:2,eyeDistance:3,overlaps:false});
 bridge.port.run=async()=>{entered=true;await new Promise(r=>release=r);return {status:'failed',code:'interrupted',cleanup:'released'};};
 const pending=bridge.runTillSow('composite',f.args,{expiresAt:performance.now()+10000,deadline_s:10,validateEffect:()=>true});pending.catch(()=>{});
 while(!entered)await new Promise(r=>setTimeout(r,1));
 let closed=false;const closing=bridge.close().finally(()=>closed=true);closing.catch(()=>{});
 await new Promise(r=>setTimeout(r,5));assert.equal(closed,false);
 await assert.rejects(createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.till_sow']}),/owned or fenced/);
 release();await pending;await closing;assert.equal(closed,true);
});
test('till/sow absent, missing and enabled capability profiles gate before observation',async()=>{
 for(const mode of ['absent','missing','enabled']){let calls=0,reads=0,seq=0;
 const bridge={survivalOps:mode==='absent'?[]:['mc.till_sow'],port:{quarantined:false},close:async()=>{},observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
 if(mode!=='missing')bridge.runTillSow=async(id,args,options)=>{calls++;assert(options.validateEffect({x:2,y:63,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{pos:{x:2,y:63,z:0},seed:args.seed}};};
 const s=createWireSession({bridge,bodyId:'h_farm',name:'[AI] Farmer',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
 const req={jsonrpc:'2.0',id:'sow',method:'mc.till_sow',params:{body:'h_farm',deadline_s:2,args:{x:2,y:63,z:0,seed:'minecraft:wheat_seeds'}}};
 const r=await s.act(req);assert.equal(r.code,mode==='enabled'?'sown':'unsupported');assert.equal(calls,mode==='enabled'?1:0);if(mode!=='enabled')assert.equal(reads,0);if(mode==='enabled')assert.deepEqual(await s.act(req),r);
 const events=[];s.announce((m,p)=>events.push(p));assert.equal(events[0].data.capabilities.ops.includes('mc.till_sow'),mode==='enabled');await s.close();}
});
