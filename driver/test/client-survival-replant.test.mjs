import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {createRequire} from 'node:module';
import {installHarvestFence,runNativeHarvest} from '../../client-adapter/survival-harvest.mjs';
const require=createRequire(import.meta.url);
const seedNames={wheat:'wheat_seeds',carrots:'carrot',potatoes:'potato',beetroots:'beetroot_seeds'};
function fixture({crop='wheat',profiles=['harvest-replant-v2'],replant=true,cropEffect=true,seedEffect=true,nativePlace=false,look=()=>{},afterDig=()=>{},afterPlace=()=>{}}={}) {
  let clock=0,permitted=true,foreign=false,custody=true,calls=0;
  const client=new EventEmitter(),kernel={},sent=[];
  const soil={name:'farmland',stateId:2,position:new Vec3(2,63,0),type:2};
  let top={name:crop,stateId:1,type:1,position:new Vec3(2,64,0),getProperties:()=>({age:crop==='beetroots'?3:7})};
  const bot=Object.assign(new EventEmitter(),{_client:client,health:20,quickBarSlot:0,
    entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},
    registry:{items:{1:{name:seedNames[crop]}},blocksByStateId:{0:{name:'air'},1:{name:crop},2:{name:'farmland'},3:{name:crop}}},
    inventory:{slots:Array(46).fill(null),items(){return this.slots.filter(Boolean);}},
    physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},
    pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},equip:async()=>assert.fail('no equipment transfer'),
    blockAt:p=>p.y===63?soil:top,world:{raycast:()=>null},supportFeature:()=>true,
    async lookAt(){await look(f);},swingArm(){},
    setQuickBarSlot(slot){client.write('held_item_slot',{slotId:slot});bot.quickBarSlot=slot;},
    async dig(b){assert.equal(bot.heldItem,null);client.write('block_dig',{location:b.position,status:0});},
    async placeBlock(b){await bot.lookAt();client.write('block_place',{location:b.position,direction:1,hand:0});}
  });
  Object.defineProperty(bot,'heldItem',{get:()=>bot.inventory.slots[36+bot.quickBarSlot]});
  bot.inventory.slots[37]={name:seedNames[crop],slot:37,count:3};
  const nativeCrop=()=>{
    const old=top;top={name:crop,stateId:3,type:3,position:new Vec3(2,64,0),getProperties:()=>({age:0})};
    client.emit('block_change',{location:top.position,type:3});bot.emit(`blockUpdate:${top.position}`,old,top);
  };
  const nativeSeed=(count=2)=>{bot.inventory.slots[37]={...bot.inventory.slots[37],count};client.emit('set_slot',{windowId:0,slot:37,item:{itemId:1,itemCount:count}});};
  const effects=()=>{client.emit('block_change',{location:soil.position,type:2});bot.emit(`blockUpdate:${soil.position}`,soil,soil);if(cropEffect)nativeCrop();if(seedEffect)nativeSeed();afterPlace(f);};
  client.write=(name,packet)=>{sent.push({name,packet});if(name==='block_place'){if(nativePlace)setImmediate(effects);else effects();}};
  if(nativePlace){
    const data=require('minecraft-data')('1.21.8');bot.registry=data;
    soil.stateId=data.blocksByName.farmland.minStateId;soil.type=data.blocksByName.farmland.id;
    // Keep deterministic raw IDs while using the installed native generic-place.
    bot.registry={...data,items:{...data.items,1:{name:seedNames[crop]}},blocksByStateId:{...data.blocksByStateId,0:{name:'air'},1:{name:crop},2:{name:'farmland'},3:{name:crop}}};soil.stateId=2;
    bot.supportFeature=name=>name==='blockPlaceHasInsideBlock';
    bot.updateHeldItem=()=>{};
    require('mineflayer/lib/plugins/simple_inventory.js')(bot);
    require('mineflayer/lib/plugins/generic_place.js')(bot);
    require('mineflayer/lib/plugins/place_block.js')(bot);
  }
  installHarvestFence(bot,kernel);
  const options={expiresAt:10000,deadline_s:10,validateEffect:()=>permitted};
  const port={quarantined:false,async run(id,op){calls++;assert.equal(op,'mc.dig');await bot.dig(top);top={name:'air',type:0,stateId:0,position:new Vec3(2,64,0)};client.emit('block_change',{location:top.position,type:0});await afterDig(f);return {status:'done',cleanup:'released'};}};
  const ctx={bot,kernel,port,args:{crop,count:64,...(replant===undefined?{}:{replant})},options,survivalProfiles:profiles,
    observe:()=>({own:{pos:bot.entity.position},near:[{name:crop,dx:1.5,dy:0,dz:-.5}]}),
    inspect:()=>({visible:true,distance:2,eyeDistance:3,overlaps:false}),nearOthers:()=>foreign,mayBreak:()=>custody,
    now:()=>clock,poll:async()=>{clock+=100;}};
  const f={ctx,bot,kernel,client,port,sent,soil,nativeCrop,nativeSeed,get top(){return top;},get calls(){return calls;},
    deny:()=>{permitted=false;},foreign:()=>{foreign=true;},loseCustody:()=>{custody=false;},
    run:()=>runNativeHarvest(ctx)};
  return f;
}
test('replant stationary phase fences support/corner claims and rolls back revoked unsent prediction',async()=>{
 for(const mode of ['support','corner','revoked']) {
  let armed=false;const f=fixture({look:f=>{
    const before=f.bot.entity.position.clone(),state=f.bot.physics.simulatePlayer();
    if(mode!=='revoked')armed=true;
    state.pos.x+=.03;if(mode==='corner')state.pos.z+=.03;state.apply(f.bot);
    if(mode==='revoked'){armed=true;f.client.write('position',{...f.bot.entity.position});}
    assert(f.bot.entity.position.distanceTo(before)<1e-8);f.kernel.harvestExecution.check();
  }});f.bot.entity.position.x=.69;f.bot.entity.position.z=.69;
  const policy=p=>!armed||!(p.x===1&&p.y===63&&(mode!=='corner'||p.z===1));f.ctx.options.validateEffect=policy;f.ctx.options.validatePlant=policy;
  const r=await f.run();assert.equal(r.receipt.code,'not_in_claim');assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.equal(f.sent.some(p=>p.name==='block_place'),false);
 }
});
test('replant requires both trusted profile and explicit true; default inventory profile remains narrow',async()=>{
  const absent=fixture({profiles:[]});assert.equal((await absent.run()).receipt.code,'unsupported');assert.equal(absent.calls,0);
  for(const replant of [false,undefined]) {
    const f=fixture({replant});f.ctx.args={crop:'wheat',count:1,...(replant===false?{replant:false}:{})};
    f.bot.inventory.slots[37]=null;
    const r=await f.run();assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.equal(f.sent.some(s=>s.name==='block_place'),false);
  }
});
test('all four crops use safe carried hotbar seed, barehand dig and independent native replant evidence',async()=>{
  for(const crop of Object.keys(seedNames)) {
    const f=fixture({crop}),r=await f.run();assert.equal(r.receipt.status,'done',crop);assert.deepEqual(r.evidence,{changed:1,replanted:1});
    assert.deepEqual(f.sent.map(s=>s.name),['block_dig','held_item_slot','block_place','held_item_slot']);assert.equal(f.bot.quickBarSlot,0);
    assert.equal(f.calls,1,'count remains upper bound; no onward harvesting');assert.equal(f.kernel.harvestExecution,null);
    for(const event of ['block_change','multi_block_change','set_slot','window_items','set_player_inventory'])assert.equal(f.client.listenerCount(event),0,event);
  }
});
test('installed native generic/place plugins own the actual placement and awaited block witness',async()=>{
  const f=fixture({nativePlace:true}),r=await f.run();assert.equal(r.receipt.status,'done');assert.deepEqual(r.evidence,{changed:1,replanted:1});
  const packet=f.sent.find(s=>s.name==='block_place').packet;assert.equal(packet.direction,1);assert.equal(packet.hand,0);assert.equal(packet.insideBlock,false);
});
test('replant never substitutes receipt, local crop prediction or a seed-only update for both native witnesses',async()=>{
  for(const [cropEffect,seedEffect] of [[false,false],[true,false],[false,true]]) {
    const f=fixture({cropEffect,seedEffect});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);
  }
  const f=fixture({seedEffect:false,afterPlace:f=>{f.nativeSeed(1);}});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true,'two seeds lost is not one reconciled plant');
});
test('replant refuses hidden inventory, decorated seeds, occupied selected slot, offhand and crafting grid before digging',async()=>{
  for(const mode of ['main','components','selected','offhand','grid','noSeed']) {
    const f=fixture(),s=f.bot.inventory.slots[37];
    if(mode==='main'){f.bot.inventory.slots[9]={...s,slot:9};f.bot.inventory.slots[37]=null;}
    if(mode==='components')s.components=[{type:'enchantments',data:{}}];
    if(mode==='selected')f.bot.quickBarSlot=1;
    if(mode==='offhand')f.bot.inventory.slots[45]=s;
    if(mode==='grid')f.bot.inventory.slots[1]=s;
    if(mode==='noSeed')f.bot.inventory.slots[37]=null;
    assert.equal((await f.run()).receipt.code,'unsupported',mode);assert.equal(f.calls,0,mode);
  }
});
test('replant final native look/send fences policy, Stop, deadline, soil identity and foreign build revocation',async()=>{
  for(const mode of ['policy','stop','deadline','soil','foreign']) {
    const f=fixture({nativePlace:true,look:f=>{
      if(mode==='policy')f.deny();if(mode==='stop')f.bot.interrupt_code='stop';if(mode==='deadline')f.ctx.options.expiresAt=0;
      if(mode==='soil')f.soil.stateId=99;if(mode==='foreign')f.foreign();
    }}),r=await f.run();
    assert.equal(r.receipt.code,({policy:'not_in_claim',stop:'body_gone',deadline:'deadline',soil:'target_changed',foreign:'not_in_claim'}[mode]));
    assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.equal(f.sent.some(s=>s.name==='block_place'),false);
  }
});
test('confirmed harvest and replant progress survives final Stop/deadline/policy loss independently',async()=>{
  for(const mode of ['stop','deadline','policy'])for(const seedEffect of [false,true]) {
    const f=fixture({seedEffect,afterPlace:f=>{if(mode==='stop')f.bot.interrupt_code='stop';if(mode==='deadline')f.ctx.options.expiresAt=0;if(mode==='policy')f.deny();}});
    if(!seedEffect) {await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);}
    else {const r=await f.run();assert.notEqual(r.receipt.status,'done');assert.deepEqual(r.evidence,{changed:1,replanted:1});assert.equal(f.kernel.harvestExecution,null);}
  }
});
test('late harvest custody loss, identical replacement and passively filled hand prevent planting',async()=>{
  for(const mode of ['custody','replacement','hand']) {
    const f=fixture({afterDig:f=>{
      if(mode==='custody') {f.loseCustody();f.client.emit('block_change',{location:f.top.position,type:1});}
      if(mode==='replacement')f.client.emit('block_change',{location:f.soil.position,type:2});
      if(mode==='hand')f.bot.inventory.slots[36]={name:'wheat',slot:36,count:1};
    }}),r=await f.run();assert.notEqual(r.receipt.status,'done');assert.equal(r.evidence.changed,1);assert.equal(r.evidence.replanted,0);assert.equal(f.sent.some(s=>s.name==='block_place'),false);
  }
});
test('replant denies hidden mutation/equipment/navigation and duplicate/wrong placement packets',async()=>{
  const f=fixture({look:async f=>{
    for(const name of ['window_click','use_item','use_entity','set_creative_slot'])assert.throws(()=>f.client.write(name,{}));
    assert.throws(()=>f.bot.pathfinder.goto({}));assert.throws(()=>f.bot.setControlState('forward',true));
    await assert.rejects(f.bot.equip(f.bot.inventory.slots[37],'hand'));
    assert.throws(()=>f.client.write('block_place',{location:new Vec3(9,63,0),direction:1,hand:0}));
    assert.throws(()=>f.client.write('held_item_slot',{slotId:2}));
  },afterPlace:f=>{assert.throws(()=>f.client.write('block_place',{location:f.soil.position,direction:1,hand:0}));}});
  assert.equal((await f.run()).receipt.status,'done');assert.equal(f.sent.filter(s=>s.name==='block_place').length,1);
});
test('native placement is fully owned across an awaited look and observes cancellation before sending',async()=>{
  let entered,release;const ready=new Promise(r=>entered=r),held=new Promise(r=>release=r);
  const f=fixture({nativePlace:true,look:async()=>{entered();await held;}});
  let settled=false;const pending=f.run().finally(()=>settled=true);await ready;
  f.bot.interrupt_code='stop';await Promise.resolve();assert.equal(settled,false);assert(f.kernel.harvestExecution);
  release();const r=await pending;assert.equal(r.receipt.code,'body_gone');assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.equal(f.sent.some(s=>s.name==='block_place'),false);
});
test('native full-frame and hotbar inventory packet shapes both establish selected seed decrement',async()=>{
  for(const shape of ['window_items','set_player_inventory']) {
    const f=fixture(),emit=f.client.emit;
    f.client.emit=function(name,p){
      if(name==='set_slot')return emit.call(this,shape,shape==='window_items'?{windowId:0,items:Array.from({length:46},(_,i)=>i===37?p.item:null)}:{slotId:1,contents:p.item});
      return emit.call(this,name,p);
    };
    assert.deepEqual((await f.run()).evidence,{changed:1,replanted:1});
  }
});
test('local predicted crop and raw ripe replacement cannot establish a new planting witness',async()=>{
  for(const mode of ['local','ripe']) {
    const f=fixture({cropEffect:false,afterPlace:f=>{
      Object.assign(f.top,{name:'wheat',stateId:3,getProperties:()=>({age:mode==='ripe'?7:0})});
      if(mode==='ripe')f.client.emit('block_change',{location:f.top.position,type:3});
    }});await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);
  }
});
test('denied native hotbar prediction restores only its unsent selected-slot projection',async()=>{
  const f=fixture({nativePlace:true});
  let armed=false;
  f.ctx.options.validateEffect=()=>{
    if(armed && f.bot.quickBarSlot===1) return false;
    return true;
  };
  const run=f.port.run;f.port.run=async(...args)=>{const r=await run(...args);armed=true;return r;};
  const r=await f.run();assert.equal(r.receipt.code,'not_in_claim');assert.deepEqual(r.evidence,{changed:1,replanted:0});
  assert.equal(f.bot.quickBarSlot,0);assert.equal(f.sent.some(s=>s.name==='held_item_slot'),false);assert.equal(f.kernel.harvestExecution,null);
});
