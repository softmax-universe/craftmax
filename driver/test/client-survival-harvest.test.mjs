import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Vec3} from 'vec3';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
import {installHarvestFence,runNativeHarvest} from '../../client-adapter/survival-harvest.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
function fixture({effect=true,age=7,visible=true,policy=()=>true,leg=()=>{},count=1,nativeDig=false,mayBreak=()=>true}={}) {
  let clock=0,calls=0,occluded=false;
  const sent=[],client=new EventEmitter(),kernel={};client.write=(name,packet)=>sent.push({name,packet});
  const p=new Vec3(2,64,0),crop={name:'wheat',stateId:1,position:p,getProperties:()=>({age})},floor={name:'farmland',stateId:2};
  let block=crop;
  const bot=Object.assign(new EventEmitter(),{_client:client,health:20,entity:{position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},
    supportFeature:()=>true,registry:{blocksByStateId:{0:{name:'air'}}},inventory:{slots:Array(46).fill(null),items:()=>bot.inventory.slots.filter(Boolean)},
    physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},pathfinder:{goto(){},setGoal(){}},
    equip:async()=>{},setControlState(){},clearControlStates(){},world:{raycast:()=>occluded?{position:new Vec3(1,65,0)}:null},
    blockAt:at=>at.y===63?floor:block,
    dig(b){client.write('block_dig',{location:b.position,status:0});}});
  if(nativeDig) {
    require('mineflayer/lib/plugins/digging.js')(bot);
    bot.digTime=()=>30;bot.lookAt=async()=>{};bot.swingArm=()=>{};
    bot._updateBlockState=(at,type)=>{block={name:'air',stateId:0,type:0};bot.emit(`blockUpdate:${at}`,crop,block);};
  }
  installHarvestFence(bot,kernel);
  const port={quarantined:false,async run(id,op,args){calls++;assert.equal(op,'mc.dig');assert(id.length<=128);assert.deepEqual(args,{x:2,y:64,z:0});await leg({bot,kernel,client,port,crop,floor});try {await bot.dig(crop);} catch {return {status:'failed',code:'interrupted',cleanup:'released'};}
    if(effect==='delayed')setTimeout(()=>{block={name:'air',stateId:0};client.emit('block_change',{location:p,type:0});},40);
    if(effect==='section'){block={name:'air',stateId:0};client.emit('multi_block_change',{chunkCoordinates:{x:0,y:4,z:0},records:[512]});}
    if(effect==='predicted')block={name:'air',stateId:0};
    if(effect===true){block={name:'air',stateId:0};client.emit('block_change',{location:p,type:0});}
    return {status:'done',cleanup:'released'};
  }};
  const inspect=()=>({visible,distance:2,eyeDistance:3});
  const options={deadline_s:10,expiresAt:10000,validateEffect:p=>policy(p,{bot,kernel,crop,floor})};
  const observe=()=>({connected:true,own:{pos:bot.entity.position},near:[{name:'wheat',dx:1.5,dy:0,dz:-.5}]});
  return {bot,kernel,port,client,sent,crop,floor,options,inspect,observe,mayBreak,get calls(){return calls;},occlude:()=>{occluded=true;},
    run:()=>runNativeHarvest({bot,kernel,port,args:{crop:'wheat',count},options,observe,inspect,mayBreak,now:()=>clock,poll:async()=>{clock+=100;}})};
}
test('harvest requires ripe visible farmland crop and actual inbound air, not a receipt',async()=>{
  const f=fixture();const r=await f.run();assert.equal(r.receipt.status,'done');assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.equal(f.calls,1);assert.equal(f.kernel.harvestExecution,null);assert.equal(f.client.listenerCount('block_change'),0);
  const nativeAge=fixture({age:'7'});assert.equal((await nativeAge.run()).receipt.status,'done');
  for(const options of [{effect:false},{age:6},{visible:false}]){const f=fixture(options),r=await f.run();assert.notEqual(r.receipt.status,'done');assert.equal(r.evidence.changed,0);}
  const predicted=fixture({effect:'predicted'});await assert.rejects(predicted.run(),/unconfirmed native harvest prediction/);assert.equal(predicted.kernel.fenced,true);
});
test('harvest checks target and soil authority before inspection and revalidates native state after policy',async()=>{
  const seen=[];const f=fixture({policy:p=>{seen.push(p.y);return p.y!==63;}});let inspected=0;f.inspect=()=>{inspected++;throw new Error('must not read');};
  const r=await runNativeHarvest({...f,args:{crop:'wheat',count:1},now:()=>0});assert.equal(r.receipt.code,'not_in_claim');assert.equal(inspected,0);assert(seen.includes(63));assert.equal(f.calls,0);
  const g=fixture({leg:({kernel,floor})=>{floor.stateId=3;assert.throws(()=>kernel.harvestExecution.send({location:g.crop.position,status:0}),/soil changed/);}});assert.notEqual((await g.run()).receipt.status,'done');assert.equal(g.sent.length,0);
});
test('harvest false policy after deadline or Stop preserves terminal cause',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    let f,armed=false;
    f=fixture({policy:()=>{
      if(!armed)return true;
      if(mode==='deadline')f.options.expiresAt=0;
      if(mode==='stop')f.bot.interrupt_code='stopped';
      return false;
    },leg:()=>{armed=true;}});
    assert.equal((await f.run()).receipt.code,({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.sent.length,0);
  }
});
test('harvest final send catches late revocation and crop replacement',async()=>{
  let allowed=true;const f=fixture({policy:()=>allowed,leg:()=>{allowed=false;}});assert.equal((await f.run()).receipt.code,'not_in_claim');assert.equal(f.sent.length,0);
  const g=fixture({leg:({crop})=>{crop.getProperties=()=>({age:0});}});assert.equal((await g.run()).receipt.code,'target_changed');assert.equal(g.sent.length,0);
});
test('harvest refuses inventory/equipment, mounted and occluded actors',async()=>{
  const f=fixture();f.bot.inventory.slots[9]={name:'wheat_seeds'};assert.equal((await f.run()).receipt.code,'unsupported');assert.equal(f.calls,0);
  const g=fixture();g.bot.vehicle={};assert.equal((await g.run()).receipt.code,'out_of_reach');assert.equal(g.calls,0);
  const h=fixture();h.occlude();assert.equal((await h.run()).receipt.code,'out_of_reach');assert.equal(h.calls,0);
});
test('harvest denies native movement, hidden inventory/place/pickup effects, and mutated packets',async()=>{
  const f=fixture({leg:({bot,client,kernel,crop})=>{
    assert.throws(()=>bot.pathfinder.goto({}),/cannot navigate/);assert.throws(()=>bot.setControlState('forward',true),/cannot move/);
    for(const name of ['window_click','block_place','use_item','use_entity','held_item_slot','set_creative_slot'])assert.throws(()=>client.write(name,{}),/no placement/);
    assert.throws(()=>kernel.harvestExecution.send({location:crop.position.offset(1,0,0),status:0}),/unexpected harvest/);
    const state=bot.physics.simulatePlayer();state.pos.x+=1;state.apply(bot);assert.equal(bot.entity.position.x,.5);
  }});assert.equal((await f.run()).receipt.code,'out_of_reach');assert.equal(f.sent.length,0);
});
test('harvest blocks late sends permanently after uncertain cleanup',async()=>{
  const f=fixture({leg:({port})=>{port.quarantined=true;}});await assert.rejects(f.run(),/unreconciled harvest executor/);assert.equal(f.kernel.fenced,true);const n=f.sent.length;assert.throws(()=>f.client.write('block_dig',{location:f.crop.position,status:0}),/unreconciled/);assert.equal(f.sent.length,n);
  assert.doesNotThrow(()=>f.client.write('block_dig',{location:f.crop.position,status:1}));assert.doesNotThrow(()=>f.client.write('block_dig',{status:5}));
});
test('harvest retains confirmed progress when final policy revokes',async()=>{
  const f=fixture({policy:(p,{kernel})=>kernel.harvestExecution && f.sent.length>0?false:true});const r=await f.run();assert.equal(r.receipt.code,'not_in_claim');assert.equal(r.evidence.changed,1);
});
test('installed digging timer denial never throws out of the timer and prediction waits for inbound confirmation',async()=>{
  const f=fixture({nativeDig:true,effect:'delayed'});
  const r=await runNativeHarvest({...f,args:{crop:'wheat',count:1}});assert.equal(r.receipt.status,'done');assert.equal(r.evidence.changed,1);
  let allowed=true;
  const g=fixture({nativeDig:true,effect:false,policy:()=>allowed,leg:()=>{setTimeout(()=>{allowed=false;},10);}});
  const denied=await runNativeHarvest({...g,args:{crop:'wheat',count:1}});
  assert.equal(denied.receipt.code,'not_in_claim');assert.equal(denied.evidence.changed,0);assert.deepEqual(g.sent.map(x=>x.packet.status),[0,1]);assert.equal(g.bot.blockAt(g.crop.position).name,'wheat');
});
test('harvest accepts actual native section block updates without accepting local prediction',async()=>{
  const f=fixture({effect:'section'});assert.equal((await f.run()).evidence.changed,1);
  assert.equal(f.client.listenerCount('multi_block_change'),0);
});
test('harvest wire capability requires independent opt-in and executable bridge, with replay and progress',async()=>{
  for(const mode of ['absent','missing','enabled']) {
    let seq=0,calls=0,reads=0;
    const bridge={survivalOps:mode==='absent'?[]:['mc.harvest'],port:{quarantined:false},close:async()=>{},observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
    if(mode!=='missing')bridge.runHarvest=async(id,args,options)=>{calls++;assert(options.validateEffect({x:2,y:64,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{changed:1,replanted:0}};};
    const s=createWireSession({bridge,bodyId:'h_farm',name:'[AI] Farmer',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
    const req={jsonrpc:'2.0',id:'harvest',method:'mc.harvest',params:{body:'h_farm',deadline_s:2,args:{crop:'wheat',count:1}}};
    const r=await s.act(req);assert.equal(r.code,mode==='enabled'?'harvested':'unsupported');assert.equal(calls,mode==='enabled'?1:0);if(mode!=='enabled')assert.equal(reads,0);
    if(mode==='enabled')assert.deepEqual(await s.act(req),r);
    const events=[];s.announce((m,p)=>events.push(p));assert.equal(events[0].data.capabilities.ops.includes('mc.harvest'),mode==='enabled');await s.close();
  }
});
test('harvest shared guard recognizes section confirmation and replacement updates',async()=>{
  const {attachGuard}=await import('../../client-adapter/guard.mjs');
  const f=fixture(),refusals=[];
  const guard=attachGuard(f.bot,r=>refusals.push(r),{kind:'dig',x:2,y:64,z:0});
  assert.equal(guard.confirmed(),false);
  f.client.emit('multi_block_change',{chunkCoordinates:{x:0,y:4,z:0},records:[512]});assert.equal(guard.confirmed(),true);
  f.bot.registry.blocksByStateId[3]={name:'chest'};
  f.client.emit('multi_block_change',{chunkCoordinates:{x:0,y:4,z:0},records:[3*4096+512]});assert.deepEqual(refusals,['target_changed']);assert.equal(guard.confirmed(),false);
  guard.close();assert.equal(f.client.listenerCount('multi_block_change'),0);
});
test('harvest final native gate revalidates no-grief custody after the installed look await',async()=>{
  let owned=true;
  const f=fixture({nativeDig:true,effect:false,mayBreak:()=>owned});
  f.bot.lookAt=async()=>{owned=false;};
  const r=await runNativeHarvest({...f,args:{crop:'wheat',count:1}});
  assert.equal(r.receipt.code,'target_changed');assert.equal(r.evidence.changed,0);assert.equal(f.sent.length,0);
});
test('harvest native packet fields cannot be mutated by final policy callbacks',async()=>{
  let packet;
  const f=fixture({policy:()=>{if(packet)packet.location.x=3;return true;},leg:({kernel,crop})=>{
    packet={location:crop.position.clone(),status:0};assert.throws(()=>kernel.harvestExecution.send(packet),/unexpected harvest/);packet=null;
  }});assert.equal((await f.run()).receipt.status,'done');
});
test('harvest bridge close waits through the whole composite before native actor reuse',async()=>{
  const {createBodyBridge}=await import('../../client-adapter/body-bridge.mjs');
  const f=fixture(),bot=f.bot,body={running:false,unwound:true};
  const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>body,observe:f.observe,placementSupport:()=>null,mayBreak:()=>true};
  const bridge=await createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.harvest']});
  let release,entered=false;
  bridge.port.run=async()=>{entered=true;await new Promise(r=>release=r);return {status:'done',cleanup:'released'};};
  const pending=bridge.runHarvest('composite',{crop:'wheat',count:1},{expiresAt:performance.now()+10000,deadline_s:10,validateEffect:()=>true});
  while(!entered)await new Promise(r=>setTimeout(r,1));
  let closed=false;const closing=bridge.close().finally(()=>closed=true);
  await new Promise(r=>setTimeout(r,5));assert.equal(closed,false);
  await assert.rejects(createBodyBridge(bot,upstream,{events:{}}),/owned or fenced/);
  release();assert.notEqual((await pending).receipt.status,'done');await closing;
  const next=await createBodyBridge(bot,upstream,{events:{}});await next.close();
});
test('harvest wire capability absence has no observation/policy/executor side effects',async()=>{
  const bridge={survivalOps:[],close:async()=>{},observe(){throw new Error('no read');},port:{},runHarvest(){throw new Error('no act');}};
  const s=createWireSession({bridge,bodyId:'h_farm',name:'[AI] Farmer',owner:{player:'p_owner',data_class:'adult'},authorize(){throw new Error('no policy');}});
  assert.equal((await s.act({jsonrpc:'2.0',id:'missing',method:'mc.harvest',params:{body:'h_farm',deadline_s:10,args:{crop:'wheat',count:1}}})).code,'unsupported');await s.close();
});
function replantFixture({crop=true,seed=true,throws=false,beforeSend=()=>{},afterSend=()=>{}}={}) {
  const f=fixture();let clock=0,planted=false;
  const originalBlockAt=f.bot.blockAt;
  f.bot.blockAt=p=>p.y===64&&planted?{name:'wheat',stateId:3,getProperties:()=>({age:0})}:originalBlockAt(p);
  f.bot.registry.blocksByStateId[3]={name:'wheat'};f.bot.registry.items={4:{name:'wheat_seeds'}};
  f.bot.quickBarSlot=0;f.bot.inventory.slots[37]={name:'wheat_seeds',slot:37,count:3};
  Object.defineProperty(f.bot,'heldItem',{get:()=>f.bot.inventory.slots[36+f.bot.quickBarSlot]});
  f.bot.setQuickBarSlot=slot=>{f.client.write('held_item_slot',{slotId:slot});f.bot.quickBarSlot=slot;};
  f.bot.placeBlock=async()=>{
    await beforeSend(f);
    f.client.write('block_place',{location:f.crop.position.offset(0,-1,0),direction:1,hand:0});
    if(crop){planted=true;f.client.emit('block_change',{location:f.crop.position,type:3});}
    if(seed){f.bot.inventory.slots[37].count=2;f.client.emit('set_slot',{windowId:0,slot:37,item:{itemId:4,itemCount:2}});}
    await afterSend(f);
    if(throws)throw new Error('native placement timeout');
  };
  f.run=()=>runNativeHarvest({...f,args:{crop:'wheat',count:4,replant:true},survivalProfiles:['harvest-replant-v2'],nearOthers:()=>false,now:()=>clock,poll:async()=>{clock+=100;}});
  return f;
}
test('sent replant requires both native crop and seed reconciliation before actor reuse',async()=>{
  for(const crop of [false,true])for(const seed of [false,true])for(const throws of [false,true]) {
    const f=replantFixture({crop,seed,throws});
    if(crop&&seed){
      const r=await f.run();assert.equal(r.evidence.changed,1);assert.equal(r.evidence.replanted,1);
      assert.equal(r.receipt.status,throws?'failed':'done');assert.equal(f.kernel.harvestExecution,null);assert.notEqual(f.kernel.fenced,true);
    }else{
      await assert.rejects(f.run(),e=>e.code==='cleanup_failed'&&/unconfirmed native replant outcome/.test(e.message));
      assert.equal(f.kernel.fenced,true);const n=f.sent.length;
      for(const [name,packet] of [['block_place',{}],['held_item_slot',{slotId:0}],['block_dig',{location:f.crop.position,status:0}]])assert.throws(()=>f.client.write(name,packet));
      assert.equal(f.sent.length,n);await assert.rejects(f.run(),e=>e.code==='busy');
    }
    for(const name of ['block_change','multi_block_change','set_slot','window_items','set_player_inventory'])assert.equal(f.client.listenerCount(name),0);
  }
});
test('sent unresolved replant stays fenced on Stop, deadline and policy loss',async()=>{
  for(const mode of ['stop','deadline','policy']) {
    const f=replantFixture({crop:false,seed:false,afterSend:f=>{
      if(mode==='stop')f.bot.interrupt_code='stopped';
      if(mode==='deadline')f.options.expiresAt=0;
      if(mode==='policy')f.options.validateEffect=()=>false;
    }});
    await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);
  }
});
test('pre-send planting denial preserves confirmed harvest and safely releases actor',async()=>{
  for(const mode of ['stop','deadline','policy']) {
    const f=replantFixture({beforeSend:f=>{
      if(mode==='stop')f.bot.interrupt_code='stopped';
      if(mode==='deadline')f.options.expiresAt=0;
      if(mode==='policy')f.options.validateEffect=()=>false;
    }});
    const r=await f.run();assert.deepEqual(r.evidence,{changed:1,replanted:0});assert.notEqual(r.receipt.status,'done');
    assert.equal(f.kernel.harvestExecution,null);assert.notEqual(f.kernel.fenced,true);assert.equal(f.sent.filter(x=>x.name==='block_place').length,0);
  }
});
test('installed native placement timeout without server replies permanently fences replant',async()=>{
  const f=replantFixture({crop:false,seed:false});
  f.floor.position=f.crop.position.offset(0,-1,0);
  f.bot._genericPlace=async block=>f.client.write('block_place',{location:block.position,direction:1,hand:0});
  require('mineflayer/lib/plugins/place_block.js')(f.bot);
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed'&&/unconfirmed native replant outcome/.test(e.message));
  assert.equal(f.kernel.fenced,true);assert.equal(f.sent.filter(x=>x.name==='block_place').length,1);
  assert.equal(f.bot.listenerCount(`blockUpdate:${f.crop.position}`),0);
  assert.equal(f.bot.listenerCount(`blockUpdate:${f.floor.position}`),0);
  assert.throws(()=>f.client.write('block_place',{location:f.floor.position,direction:1,hand:0}),/unreconciled/);
});
test('whole native placement promise remains owned until settled',async()=>{
  let resolve,entered=false;
  const f=replantFixture({afterSend:()=>{entered=true;return new Promise(r=>resolve=r);}});
  let settled=false;const pending=f.run().finally(()=>settled=true);
  while(!entered)await new Promise(r=>setTimeout(r,1));
  assert.equal(settled,false);assert(f.kernel.harvestExecution);await assert.rejects(f.run(),e=>e.code==='busy');
  resolve();const r=await pending;assert.equal(r.evidence.replanted,1);assert.equal(f.kernel.harvestExecution,null);
});
