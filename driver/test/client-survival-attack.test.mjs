import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
import { Vec3 } from 'vec3';
import { installAttackFence,runNativeAttack } from '../../client-adapter/survival-attack.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';
import { installExploreFence } from '../../client-adapter/survival-explore.mjs';
import { checkedSurvivalProfiles } from '../../client-adapter/survival-profiles.mjs';
function fixture({effect='damage',policy=()=>true,leg=()=>{},observe,mobile=false,navigate=()=>{}}={}) {
  let clock=0,calls=0,occluded=false;
  const sent=[],client=new EventEmitter(),kernel={};client.write=(name,packet)=>sent.push({name,packet});
  const zombie={id:2,name:'zombie',type:'hostile',width:.6,height:1.95,metadata:[],position:new Vec3(2.5,64,.5)};
  const bot=Object.assign(new EventEmitter(),{_client:client,health:20,entity:{id:1,position:new Vec3(.5,64,.5),onGround:true,velocity:{set(){}}},entities:{2:zombie},
    registry:{entitiesByName:{zombie:{type:'hostile',metadataKeys:['shared_flags','air','custom_name']}}},
    inventory:{slots:Array(46).fill(null),items:()=>bot.inventory.slots.filter(Boolean)},
    physics:{simulatePlayer(){return {pos:bot.entity.position.clone(),apply(target){target.entity.position=this.pos;}};}},
    pathfinder:{goto(){},setGoal(){}},pvp:{attack(){}},equip:async()=>{},setControlState(){},clearControlStates(){},
    blockAt:()=>({name:'air'}),world:{raycast:()=>occluded?{}:null},
    attack(e){client.write('use_entity',{target:e.id,mouse:1});}});
  if(mobile)installExploreFence(bot,kernel);
  installAttackFence(bot,kernel);
  const port={quarantined:false,async run(id,op,args){calls++;assert(id.length<=128);
    if(op==='mc.goto') {
      await navigate({bot,kernel,client,port,zombie,args});
      while(bot.entity.position.distanceTo(zombie.position)>2.5) {
        kernel.exploreExecution.check();
        const state=bot.physics.simulatePlayer();state.pos.x+=Math.min(1,zombie.position.x-bot.entity.position.x-2.5);state.apply(bot);
        client.write('position',{...bot.entity.position});kernel.exploreExecution.check();
      }
      return {status:'done',cleanup:'released'};
    }
    assert.equal(op,'mc.attack');assert.equal(args.kill,false);
    await leg({bot,kernel,client,port,zombie});bot.attack(zombie);
    if(effect==='damage'||effect==='kill')client.emit('damage_event',{entityId:2,sourceCauseId:2,sourceDirectId:2});
    if(effect==='foreign')client.emit('damage_event',{entityId:2,sourceCauseId:999,sourceDirectId:999});
    if(effect==='kill')client.emit('entity_status',{entityId:2,entityStatus:3});
    if(effect==='disappear')delete bot.entities[2];
    return {status:'done',cleanup:'released'};
  }};
  const options={deadline_s:10,expiresAt:10000,validateEffect:p=>policy(p,{bot,kernel,zombie}),validateMovement:cells=>cells.every(p=>policy(p,{bot,kernel,zombie}))};
  const seen=()=>({connected:true,own:{},entities:[{id:2,name:'zombie',visible:true,loaded:true}]});
  const run=(args={mob:'minecraft:zombie',kill:false})=>runNativeAttack({bot,kernel,port,args,options,survivalProfiles:mobile?['attack-mobile-v2']:[],observe:observe??seen,isHostileTarget:e=>e.type==='hostile'&&!e.username&&!e.metadata?.[2],now:()=>clock,poll:async()=>{clock+=100;}});
  return {bot,kernel,zombie,client,port,options,run,sent,set occluded(v){occluded=v;},get calls(){return calls;}};
}
test('mobile profile requires independent operation opt-in and keeps stationary default',async()=>{
  assert.throws(()=>checkedSurvivalProfiles(['attack-mobile-v2'],[]));
  assert.deepEqual(checkedSurvivalProfiles(['attack-mobile-v2'],['mc.attack']),['attack-mobile-v2']);
  const f=fixture();f.zombie.position.x=7.5;assert.equal((await f.run()).receipt.code,'none_found');assert.equal(f.calls,0);
  const g=fixture({mobile:true});delete g.options.validateMovement;assert.equal((await g.run()).receipt.code,'unsupported');
});
test('mobile combat walks under native swept fence then single-hits the same hostile',async()=>{
  const f=fixture({mobile:true});f.zombie.position.x=7.5;
  const r=await f.run();assert.deepEqual(r.evidence,{mob:'minecraft:zombie',killed:false});assert.equal(f.calls,2);
  assert(f.bot.entity.position.x>1);assert.equal(f.sent.filter(p=>p.name==='use_entity').length,1);
  assert.equal(f.kernel.exploreExecution,null);assert.equal(f.kernel.attackExecution,null);
});
test('mobile navigation denies identity/name/pet/LOS/radius drift, policy, Stop and deadline before attack',async()=>{
  for(const mode of ['replace','name','pet','wall','radius','policy','stop','deadline']) {
    const f=fixture({mobile:true,navigate:({bot,zombie})=>{
      if(mode==='replace')bot.entities[2]={...zombie};
      if(mode==='name')zombie.metadata[2]='named';
      if(mode==='pet')zombie.leashHolder=3;
      if(mode==='wall')f.occluded=true;
      if(mode==='radius')zombie.position.x=30;
      if(mode==='policy')f.options.validateEffect=()=>false;
      if(mode==='stop')bot.interrupt_code='stopped';
      if(mode==='deadline')f.options.expiresAt=0;
    }});f.zombie.position.x=7.5;
    await assert.rejects(f.run(),undefined,mode);assert.equal(f.sent.filter(p=>p.name==='use_entity').length,0,mode);
  }
});
test('mobile movement denies foreign claim support cells and cannot send block effects',async()=>{
  const f=fixture({mobile:true});f.zombie.position.x=7.5;
  f.options.validateMovement=cells=>!cells.some(p=>p.x===1&&p.y===63);
  await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.sent.length,0);
  const g=fixture({mobile:true,navigate:({client,kernel})=>{client.write('block_place',{});kernel.exploreExecution.check();}});g.zombie.position.x=7.5;
  await assert.rejects(g.run(),e=>e.code==='unsupported');assert.equal(g.sent.length,0);
});
test('mobile target cannot be substituted in pinned single-hit after navigation',async()=>{
  const f=fixture({mobile:true,leg:({bot,zombie})=>{bot.attack({...zombie,id:3});}});f.zombie.position.x=7.5;
  await assert.rejects(f.run(),e=>e.code==='target_changed');assert.equal(f.sent.filter(p=>p.name==='use_entity').length,0);
});
test('mobile native death retains own-damage attribution',async()=>{
  const f=fixture({mobile:true,effect:'kill'});f.zombie.position.x=7.5;
  assert.deepEqual((await f.run({mob:'minecraft:zombie'})).evidence,{mob:'minecraft:zombie',killed:true});
});
test('mobile kill re-approaches knockback, waits cooldown and requires fresh own damage',async()=>{
  const f=fixture({mobile:true});f.zombie.position.x=7.5;let hits=0,legs=0;
  const run=f.port.run;
  f.port.run=async(id,op,...rest)=>{const r=await run(id,op,...rest);if(op==='mc.goto')legs++;
    else if(++hits===3)f.client.emit('entity_status',{entityId:2,entityStatus:3});else f.zombie.position.x+=3;
    return r;};
  const r=await f.run({mob:'minecraft:zombie'});assert.equal(r.evidence.killed,true);assert.equal(hits,3);assert.equal(legs,3);
});
test('mobile no-death combat has a hard 32-hit bound in addition to outer deadline',async()=>{
  const f=fixture({mobile:true});f.options.expiresAt=100000;
  assert.equal((await f.run({mob:'minecraft:zombie'})).receipt.code,'interrupted');assert.equal(f.calls,32);
  assert.equal(f.sent.filter(p=>p.name==='use_entity').length,32);
});
test('mobile session authorizes swept goto without advertising explore',async()=>{
  for(const enabled of [true,false]) {
    let seq=0,moves=0;
    const bridge={survivalOps:['mc.attack'],survivalProfiles:enabled?['attack-mobile-v2']:[],port:{quarantined:false},close:async()=>{},
      observe:()=>({connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]}),
      runAttack:async(id,args,options)=>{const yes=options.validateMovement([{x:1,y:63,z:0},{x:1,y:64,z:0}]);assert.equal(yes,enabled);return {receipt:{status:'done',cleanup:'released'},evidence:{mob:args.mob,killed:false}};}};
    const s=createWireSession({bridge,bodyId:'h_mobile',name:'[AI] Walker',owner:{player:'p_owner',data_class:'adult'},authorize:req=>{if(req.method==='mc.goto')moves++;return true;}});
    const events=[];s.announce((m,p)=>events.push(p));assert(!events[0].data.capabilities.ops.includes('mc.explore'));
    const r=await s.act({jsonrpc:'2.0',id:'mobile',method:'mc.attack',params:{body:'h_mobile',deadline_s:2,args:{mob:'minecraft:zombie',kill:false}}});assert.equal(r.code,'attacked');assert.equal(moves,enabled?2:0);await s.close();
  }
});
test('mobile arrived stationary phase fences swept support/corner and rolls back denied unsent prediction',async()=>{
 for(const mode of ['support','corner','revoked']) {
  let armed=false;const f=fixture({mobile:true,policy:p=>!armed||!(p.x===5&&p.y===63&&(mode!=='corner'||p.z===1)),leg:({bot,kernel,client})=>{
    const before=bot.entity.position.clone(),state=bot.physics.simulatePlayer();
    if(mode!=='revoked')armed=true;
    state.pos.x+=.03;if(mode==='corner')state.pos.z+=.03;state.apply(bot);
    if(mode==='revoked'){armed=true;client.write('position',{...bot.entity.position});}
    assert(bot.entity.position.distanceTo(before)<1e-8);kernel.attackExecution.check();
  }});f.bot.entity.position.z=.69;f.zombie.position=new Vec3(7.19,64,.69);
  await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.sent.filter(p=>p.name==='use_entity').length,0);
 }
});
test('combat requires own native damage, and kill requires explicit native death',async()=>{
  for(const [effect,kill] of [['damage',false],['kill',true]]) {
    const f=fixture({effect});const r=await f.run({mob:'minecraft:zombie',kill});
    assert.deepEqual(r.evidence,{mob:'minecraft:zombie',killed:effect==='kill'});assert.equal(f.calls,1);assert.equal(f.kernel.attackExecution,null);
    assert.equal(f.client.listenerCount('damage_event'),0);assert.equal(f.client.listenerCount('entity_status'),0);
  }
  for(const effect of ['none','foreign']) {const f=fixture({effect});assert.equal((await f.run()).receipt.code,'interrupted');}
  const missing=fixture({effect:'disappear'});await assert.rejects(missing.run(),e=>e.code==='out_of_reach');
});
test('combat never infers death from a disappearing damaged target',async()=>{
  const f=fixture({effect:'damage'});const base=f.port.run;
  f.port.run=async(...a)=>{const r=await base(...a);delete f.bot.entities[2];return r;};
  await assert.rejects(f.run({mob:'minecraft:zombie'}),e=>e.code==='out_of_reach');
});
test('combat cannot target a player, passive, named, leashed or replaced hostile',async()=>{
  for(const mode of ['player','passive','named','leashed','native-leash','replaced']) {
    const f=fixture({leg:({bot,zombie})=>{if(mode==='replaced')bot.entities[2]={...zombie};}});
    if(mode==='player')f.zombie.username='owner';
    if(mode==='passive')f.zombie.type='animal';
    if(mode==='named')f.zombie.metadata[2]={present:true};
    if(mode==='leashed')f.zombie.leashHolder=3;
    if(mode==='native-leash')f.zombie.vehicle={id:3};
    if(mode==='replaced')await assert.rejects(f.run(),e=>e.code==='out_of_reach');
    else assert.equal((await f.run()).receipt.code,'none_found');
    assert.equal(f.sent.length,0,mode);
  }
});
test('combat rejects unsafe hand/equipment and never performs main inventory transfers',async()=>{
  for(const slot of [9,36,45]) {
    const f=fixture();f.bot.inventory.slots[slot]={name:'iron_sword',slot,count:1};
    assert.equal((await f.run()).receipt.code,'unsupported');assert.equal(f.calls,0);
  }
  const f=fixture();f.bot.heldItem={name:'dirt'};assert.equal((await f.run()).receipt.code,'unsupported');
});
test('combat uses fresh native LOS even when upstream calls close occluded entities visible',async()=>{
  const f=fixture();f.occluded=true;
  await assert.rejects(f.run(),e=>e.code==='out_of_reach');assert.equal(f.sent.length,0);
  const g=fixture({leg:()=>{g.occluded=true;}});
  await assert.rejects(g.run(),e=>e.code==='out_of_reach');assert.equal(g.sent.length,0);
});
test('combat revalidates identity/reach/name/position AFTER the last policy callback',async()=>{
  for(const mode of ['far','replaced','named','claim-swap','stop','deadline']) {
    let f,armed=false;
    f=fixture({policy:(p,{bot,zombie})=>{
      if(armed && p.x===0 && p.y===65 && p.z===0) {
        armed=false;
        if(mode==='far')zombie.position.x=100;
        if(mode==='replaced')bot.entities[2]={...zombie};
        if(mode==='named')zombie.metadata[2]={present:true};
        if(mode==='claim-swap')zombie.position.z+=.2;
        if(mode==='stop')bot.interrupt_code='stopped';
        if(mode==='deadline')f.options.expiresAt=0;
      }
      return true;
    },leg:()=>{armed=true;}});
    await assert.rejects(f.run(),e=>['out_of_reach','target_changed','body_gone','deadline'].includes(e.code),mode);assert.equal(f.sent.length,0,mode);
  }
});
test('combat classifies deadline or Stop that occurs inside a false policy callback before claim loss',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    let f,armed=false;
    f=fixture({policy:()=>{
      if(!armed) return true;
      if(mode==='deadline') f.options.expiresAt=0;
      if(mode==='stop') f.bot.interrupt_code='stopped';
      return false;
    },leg:()=>{armed=true;}});
    await assert.rejects(f.run(),e=>e.code===({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.sent.length,0);
  }
});
test('combat final-send policy revocation denies effect',async()=>{
  let allowed=true;
  const f=fixture({policy:()=>allowed,leg:()=>{allowed=false;}});
  await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.sent.length,0);
});
test('combat fences hidden pursuit, item/block effects, and speculative motion',async()=>{
  for(const effect of ['equip','pvp','goal','control','place','click','prediction','packet']) {
    const f=fixture({leg:async({bot,client,kernel})=>{
      if(effect==='equip')await bot.equip({},'hand');
      if(effect==='pvp')bot.pvp.attack(f.zombie);
      if(effect==='goal')bot.pathfinder.setGoal({});
      if(effect==='control')bot.setControlState('forward',true);
      if(effect==='place')client.write('block_place',{});
      if(effect==='click')client.write('window_click',{});
      if(effect==='prediction') {const s=bot.physics.simulatePlayer();s.pos.x+=1;s.apply(bot);assert.equal(bot.entity.position.x,.5);kernel.attackExecution.check();}
      if(effect==='packet'){client.write('position',{x:1.5,y:64,z:.5});kernel.attackExecution.check();}
    }});
    await assert.rejects(f.run());assert.equal(f.sent.length,0,effect);
  }
});
test('combat uncertainty retains native deny fence after task quarantine',async()=>{
  const f=fixture({leg:({port})=>{port.quarantined=true;throw new Error('unwind lost');}});
  await assert.rejects(f.run());assert.equal(f.kernel.fenced,true);
  assert.throws(()=>f.bot.attack(f.zombie),e=>e.code==='cleanup_failed');
  f.client.write('position',{x:1.5,y:64,z:.5});assert.equal(f.sent.length,0);
  f.client.write('block_dig',{status:5});assert.equal(f.sent.length,1,'ordinary release use remains possible');
});
test('combat uses installed native attach_entity projection to exclude attached hostiles',async()=>{
  const f=fixture(),bot=f.bot,entity=bot.entity;
  bot.version='1.21.8';bot.registry=require('minecraft-data')(bot.version);bot.supportFeature=()=>false;
  require('mineflayer/lib/plugins/entities.js')(bot);
  bot.entity=entity;bot.entities={1:entity,2:f.zombie,3:{id:3,type:'player',name:'player',passengers:[]}};
  bot._client.emit('attach_entity',{entityId:2,vehicleId:3});
  assert.equal(f.zombie.vehicle.id,3);assert.equal(f.zombie.leashHolder,undefined);
  assert.equal((await f.run()).receipt.code,'none_found');assert.equal(f.sent.length,0);
});
test('combat motion policy receives a copy and cannot mutate the sent native packet/projection',async()=>{
  let armed=false;
  const f=fixture({policy:p=>{if(armed)p.x=100;return true;},leg:({client,bot})=>{
    armed=true;
    const packet={x:.5,y:64,z:.5};client.write('position',packet);assert.equal(packet.x,.5);
    const state=bot.physics.simulatePlayer();state.apply(bot);assert.equal(bot.entity.position.x,.5);
    armed=false;
  }});
  assert.equal((await f.run()).receipt.status,'done');assert.equal(f.sent[0].packet.x,.5);
});
test('combat does not attribute a foreign last damage/death or reused entity ID to its own hit',async()=>{
  for(const mode of ['foreign','replacement']) {
    const f=fixture(),base=f.port.run;
    f.port.run=async(...a)=>{const r=await base(...a);
      if(mode==='foreign')f.client.emit('damage_event',{entityId:2,sourceCauseId:999,sourceDirectId:999});
      else f.bot.entities[2]={...f.zombie};
      f.client.emit('entity_status',{entityId:2,entityStatus:3});delete f.bot.entities[2];return r;
    };
    await assert.rejects(f.run({mob:'minecraft:zombie'}),e=>e.code==='out_of_reach');
  }
});
test('combat bridge close awaits the entire composite before native actor reuse',async()=>{
  const {createBodyBridge}=await import('../../client-adapter/body-bridge.mjs');
  const f=fixture(),bot=f.bot,body={running:false,unwound:true};
  const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>body,isHostileTarget:e=>e.type==='hostile',
    observe:()=>({connected:true,own:{dead:false,pos:bot.entity.position},near:[],view:[],entities:[{id:2,name:'zombie',visible:true}]})};
  const bridge=await createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.attack']});
  let release,entered=false;
  bridge.port.run=async()=>{entered=true;await new Promise(r=>release=r);return {status:'done',cleanup:'released'};};
  const pending=bridge.runAttack('composite',{mob:'minecraft:zombie'},{expiresAt:performance.now()+10000,deadline_s:10,validateEffect:()=>true});pending.catch(()=>{});
  while(!entered)await new Promise(r=>setTimeout(r,1));
  let closed=false;const closing=bridge.close().finally(()=>closed=true);closing.catch(()=>{});
  await new Promise(r=>setTimeout(r,5));assert.equal(closed,false);
  await assert.rejects(createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.attack']}),/owned or fenced/);
  release();await assert.rejects(pending,e=>e.code==='out_of_reach');await assert.rejects(closing,e=>e.code==='out_of_reach');
});
test('combat capability needs independent opt-in and executable bridge; absent paths do not observe',async()=>{
  for(const mode of ['absent','missing','enabled']) {
    let seq=0,calls=0,reads=0;
    const bridge={survivalOps:mode==='absent'?[]:['mc.attack'],port:{quarantined:false},close:async()=>{},observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
    if(mode!=='missing')bridge.runAttack=async(id,args,options)=>{calls++;assert(options.validateEffect({x:2,y:64,z:0}));return {receipt:{status:'done',cleanup:'released'},evidence:{mob:args.mob,killed:true}};};
    const s=createWireSession({bridge,bodyId:'h_attack',name:'[AI] Fighter',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
    const req={jsonrpc:'2.0',id:'attack',method:'mc.attack',params:{body:'h_attack',deadline_s:2,args:{mob:'minecraft:zombie'}}};
    const r=await s.act(req);assert.equal(r.code,mode==='enabled'?'attacked':'unsupported');assert.equal(calls,mode==='enabled'?1:0);if(mode!=='enabled')assert.equal(reads,0);
    if(mode==='enabled')assert.deepEqual(await s.act(req),r);
    const events=[];s.announce((m,p)=>events.push(p));assert.equal(events[0].data.capabilities.ops.includes('mc.attack'),mode==='enabled');await s.close();
  }
});
