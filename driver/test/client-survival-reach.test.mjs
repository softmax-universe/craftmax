import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {runWithTargetReach} from '../../client-adapter/survival-reach.mjs';
import {installExploreFence} from '../../client-adapter/survival-explore.mjs';
import {checkedSurvivalProfiles} from '../../client-adapter/survival-profiles.mjs';
class Position {
  constructor(x=.5,y=64,z=.5){Object.assign(this,{x,y,z});}
  clone(){return new Position(this.x,this.y,this.z);}
  offset(x,y,z){return new Position(this.x+x,this.y+y,this.z+z);}
  minus(p){return new Position(this.x-p.x,this.y-p.y,this.z-p.z);}
  norm(){return Math.hypot(this.x,this.y,this.z);}
  distanceTo(p){return this.minus(p).norm();}
  equals(p){return this.x===p.x&&this.y===p.y&&this.z===p.z;}
  scaled(n){return new Position(this.x*n,this.y*n,this.z*n);}
}
function farmingLoadout(bot) {
  bot.inventory.items=()=>bot.inventory.slots.filter(Boolean);
  bot.inventory.slots[36]={name:'wooden_hoe',slot:36,count:1};
  bot.inventory.slots[37]={name:'wheat_seeds',slot:37,count:4};
}
function fixture({op='mc.harvest',leg,policy=()=>true}={}) {
  let clock=0,calls=0,stationary=0,sends=0,state=10,custody=true,visible=true,foreign=false;
  const target={x:10,y:64,z:0},kernel={};
  const bot={entity:{position:new Position(),onGround:true,velocity:{set(){}}},health:20,
    inventory:{slots:Array(46).fill(null),items:()=>bot.inventory.slots.filter(Boolean)},
    physics:{simulatePlayer(state){return {pos:state.pos,apply(b){b.entity.position=this.pos;}};}},
    _client:Object.assign(new EventEmitter(),{write(){sends++;}}),world:{raycast:()=>null},
    blockAt(p){return {name:op==='mc.harvest'?(p.y===64?'wheat':'farmland'):(p.y===64?'dirt':'air'),stateId:p.y===64?state:20,getProperties:()=>({age:7})};}};
  if(op==='mc.till_sow')farmingLoadout(bot);
  installExploreFence(bot,kernel);
  const observe=()=>({connected:true,own:{pos:bot.entity.position.clone()},near:[target,{x:11,y:64,z:0}].map(p=>({name:op==='mc.harvest'?'wheat':'dirt',dx:p.x-bot.entity.position.x,dy:p.y-bot.entity.position.y,dz:p.z-bot.entity.position.z}))});
  const inspect=p=>({visible,grounded:bot.entity.onGround,distance:Math.hypot(...['x','y','z'].map(k=>p[k]-bot.entity.position[k])),eyeDistance:Math.hypot(...['x','y','z'].map(k=>p[k]-bot.entity.position[k]))});
  const port={quarantined:false,async run(id,method,args,options){
    calls++;assert.equal(method,'mc.goto');assert.equal(args.r,2);assert.equal(args.x,10);
    if(leg)return leg(f,args,options);
    f.arrive();return {status:'done',cleanup:'released'};
  }};
  const f={bot,kernel,port,target,observe,inspect,
    arrive(){for(let x=1.5;x<=8.5;x++){bot.entity.position=new Position(x);kernel.exploreExecution.sent('position');}},
    setState(v){state=v;},setCustody(v){custody=v;},setVisible(v){visible=v;},setForeign(v){foreign=v;},setClock(v){clock=v;},
    get calls(){return calls;},get stationary(){return stationary;},get sends(){return sends;},
    run(extra={}){return runWithTargetReach({op,survivalProfiles:[op==='mc.harvest'?'harvest-reach-v2':'till-sow-reach-v2'],bot,kernel,port,args:op==='mc.harvest'?{crop:'wheat',count:8}:{...target,seed:'minecraft:wheat_seeds'},options:{expiresAt:10000,deadline_s:10,validateEffect:()=>true,validateMovement:policy},observe,inspect,mayBreak:()=>custody,nearOthers:()=>foreign,now:()=>clock,poll:async()=>{clock+=100;},run:({observe})=>{stationary++;assert.equal(kernel.exploreExecution,null);const o=observe();if(op==='mc.harvest')assert.equal(o.near.length,1);return {receipt:{status:'done',cleanup:'released'},evidence:{stationary:true}};},...extra});}
  };
  return f;
}
test('reach profiles require their own operation; unrelated profile cannot grant authority',()=>{
  for(const [profile,op] of [['harvest-reach-v2','mc.harvest'],['till-sow-reach-v2','mc.till_sow']]) {
    assert.throws(()=>checkedSurvivalProfiles([profile],[]));
    assert.throws(()=>checkedSurvivalProfiles([profile],['mc.explore']));
    assert.deepEqual(checkedSurvivalProfiles([profile],[op]),[profile]);
  }
});
test('default and unrelated profile remain reached-only without target reads or movement',async()=>{
  const f=fixture();let runs=0;
  for(const profiles of [[],['craft-table-v2'],['till-sow-reach-v2']]) {
    await f.run({survivalProfiles:profiles,observe:()=>{throw Error('must not inspect');},run:()=>{runs++;return {};}});
  }
  assert.equal(runs,3);assert.equal(f.calls,0);
});
for(const op of ['mc.harvest','mc.till_sow'])test(`${op} reaches one ordinarily perceived bounded target then runs stationary operation`,async()=>{
  const f=fixture({op});const result=await f.run();assert.equal(result.evidence.stationary,true);assert.equal(f.calls,1);assert.equal(f.stationary,1);
});
test('reached target skips goto but still revalidates identity and custody',async()=>{
  const f=fixture();f.bot.entity.position=new Position(8.5);await f.run();assert.equal(f.calls,0);assert.equal(f.stationary,1);
});
test('settled native goto without real grounded arrival cannot execute harvest',async()=>{
  for(const airborne of [false,true]) {
    const f=fixture({leg:f=>{if(airborne){f.arrive();f.bot.entity.onGround=false;}return {status:'done',cleanup:'released'};}});
    await assert.rejects(f.run(),e=>e.code==='out_of_reach');assert.equal(f.stationary,0);
  }
});
test('no target outside ordinary near/view or beyond sixteen blocks can be selected',async()=>{
  for(const mode of ['absent','distant','hidden']) {
    const f=fixture();if(mode==='hidden')f.setVisible(false);
    const r=await f.run(mode==='hidden'?{}:{observe:()=>({own:{pos:new Position()},near:mode==='absent'?[]:[{name:'wheat',dx:20,dy:0,dz:0}]})});
    assert.equal(r.receipt.code,'none_found');assert.equal(f.calls,0);assert.equal(f.stationary,0);
  }
});
test('movement-time target replacement and no-grief revocation prevent stationary effects',async()=>{
  for(const mode of ['state','custody','visibility','foreign']) {
    const f=fixture({op:mode==='foreign'?'mc.till_sow':'mc.harvest',leg:f=>{f.arrive();if(mode==='state')f.setState(11);if(mode==='custody')f.setCustody(false);if(mode==='visibility')f.setVisible(false);if(mode==='foreign')f.setForeign(true);return {status:'done',cleanup:'released'};}});
    await assert.rejects(f.run(),e=>['target_changed','out_of_reach','not_in_claim'].includes(e.code));assert.equal(f.stationary,0);
  }
});
test('identical raw inbound crop/soil replacement during transit invalidates selected identity',async()=>{
  for(const op of ['mc.harvest','mc.till_sow']) {
    const f=fixture({op,leg:f=>{f.arrive();f.bot._client.emit('block_change',{location:{...f.target},type:10});return {status:'done',cleanup:'released'};}});
    await assert.rejects(f.run(),e=>e.code==='target_changed');assert.equal(f.stationary,0);
    assert.equal(f.bot._client.listenerCount('block_change'),0);assert.equal(f.bot._client.listenerCount('multi_block_change'),0);
  }
});
test('reach native LOS rechecks after policy callbacks rather than trusting stale inspection',async()=>{
  const f=fixture();f.bot.world.raycast=()=>({position:{x:5,y:64,z:0}});
  await assert.rejects(f.run(),e=>e.code==='out_of_reach');assert.equal(f.calls,0);assert.equal(f.stationary,0);
});
test('native protection and Stop receipts take precedence over an actual arrival',async()=>{
  for(const [status,code] of [['failed','protection_refused'],['cancelled','stopped']]) {
    const f=fixture({leg:f=>{f.arrive();f.bot.interrupt_code=true;return {status,code,cleanup:'released'};}});
    assert.equal((await f.run()).receipt.code,code);assert.equal(f.stationary,0);
  }
});
test('outer deadline after arrival cannot become stationary success',async()=>{
  const f=fixture({leg:f=>{f.arrive();f.setClock(10000);return {status:'done',cleanup:'released'};}});
  await assert.rejects(f.run(),e=>e.code==='deadline');assert.equal(f.stationary,0);
});
test('reach physics/packet gate covers swept support/corner cells and rejects inventory/world effects',async()=>{
  for(const mode of ['claim','dig','place','click','radius']) {
    const f=fixture({policy:cells=>mode!=='claim'||cells.every(p=>p.x!==1),leg:f=>{
      const packet=mode==='claim'?['position',{x:1.2,y:64,z:.5}]:mode==='radius'?['position',{x:20,y:64,z:.5}]:mode==='dig'?['block_dig',{status:0}]:mode==='place'?['block_place',{}]:['window_click',{}];
      f.bot._client.write(...packet);return {status:'done',cleanup:'released'};
    }});
    await assert.rejects(f.run(),e=>['not_in_claim','out_of_reach','unsupported'].includes(e.code));assert.equal(f.sends,0);assert.equal(f.stationary,0);
  }
});
test('movement gate denial retains its cause behind task-port target_gone',async()=>{
  const f=fixture({policy:cells=>cells.every(p=>p.x!==1),leg:f=>{
    f.bot._client.write('position',{x:1.2,y:64,z:.5});
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.stationary,0);
});
test('final movement packet is not mutable by policy callbacks',async()=>{
  let packet;
  const f=fixture({policy:()=>{if(packet)packet.x=100;return true;},leg:f=>{
    packet={x:1,y:64,z:.5};f.bot._client.write('position',packet);
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  await assert.rejects(f.run(),e=>e.code==='target_changed');assert.equal(f.sends,0);
});
test('wire movement policy is selected-profile-only and authorizes each swept cell as goto',async()=>{
  const {createWireSession}=await import('../../client-adapter/session.mjs');
  for(const op of ['mc.harvest','mc.till_sow'])for(const enabled of [false,true]) {
    let sequence=0;const seen=[];
    const bridge={survivalOps:[op],survivalProfiles:enabled?[op==='mc.harvest'?'harvest-reach-v2':'till-sow-reach-v2']:[],port:{quarantined:false},close:async()=>{},
      observe:()=>({connected:true,sessionId:'s',sequence:++sequence,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]})};
    bridge[op==='mc.harvest'?'runHarvest':'runTillSow']=async(id,args,options)=>{
      const swept=[{x:1,y:63,z:1},{x:2,y:65,z:2}];
      assert.equal(options.validateMovement(swept),enabled);
      assert.equal(options.validateEffect({x:10,y:64,z:0}),true);
      return {receipt:{status:'failed',code:'none_found',cleanup:'released'},evidence:{changed:0,replanted:0}};
    };
    const s=createWireSession({bridge,bodyId:'h_farm',name:'[AI] Farmer',owner:{player:'p_owner',data_class:'adult'},authorize:r=>{seen.push(r);return true;}});
    await s.act({jsonrpc:'2.0',id:'reach',method:op,params:{body:'h_farm',deadline_s:10,args:op==='mc.harvest'?{crop:'wheat',count:1}:{x:10,y:64,z:0,seed:'minecraft:wheat_seeds'}}});
    const moves=seen.filter(r=>r.method==='mc.goto');assert.equal(moves.length,enabled?2:0);
    if(enabled)assert.deepEqual(moves.map(r=>r.params.args),[{x:1,y:63,z:1,r:1},{x:2,y:65,z:2,r:1}]);
    assert(seen.some(r=>r.method===(op==='mc.harvest'?'mc.dig':'mc.place')));
    await s.close();
  }
});
test('reach bridge close owns navigation and never advertises explore implicitly',async()=>{
  const {createBodyBridge}=await import('../../client-adapter/body-bridge.mjs');
  for(const op of ['mc.harvest','mc.till_sow']) {
    const bot=new EventEmitter();bot._client=new EventEmitter();bot._client.write=()=>{};
    Object.assign(bot,{entity:{position:new Position(),velocity:{set(){}},onGround:true},health:20,entities:{},inventory:{slots:Array(46).fill(null),items:()=>[]},
      pathfinder:{goto(){},setGoal(){}},setControlState(){},clearControlStates(){},equip(){},dig(){},activateBlock(){},placeBlock(){},
      world:{raycast:()=>null},physics:{simulatePlayer:s=>s},
      blockAt:p=>({name:op==='mc.harvest'?(p.y===64?'wheat':'farmland'):(p.y===64?'dirt':'air'),stateId:p.y===64?10:20,getProperties:()=>({age:7})})});
    if(op==='mc.till_sow')farmingLoadout(bot);
    const body={running:false,unwound:true};
    const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>body,placementSupport:()=>null,mayBreak:()=>true,nearOthers:()=>false,
      observe:()=>({connected:true,own:{dead:false,pos:bot.entity.position},near:[{name:op==='mc.harvest'?'wheat':'dirt',dx:9.5,dy:0,dz:-.5}],view:[],entities:[]})};
    const settings={survivalOps:[op],survivalProfiles:[op==='mc.harvest'?'harvest-reach-v2':'till-sow-reach-v2']};
    const bridge=await createBodyBridge(bot,upstream,{events:{}},settings);
    assert(!bridge.survivalOps.includes('mc.explore'));
    let entered=false,release;
    bridge.port.run=async()=>{entered=true;await new Promise(r=>release=r);return {status:'done',cleanup:'released'};};
    const args=op==='mc.harvest'?{crop:'wheat',count:1}:{x:10,y:64,z:0,seed:'minecraft:wheat_seeds'};
    const pending=bridge[op==='mc.harvest'?'runHarvest':'runTillSow']('composite',args,{expiresAt:performance.now()+10000,deadline_s:10,validateEffect:()=>true,validateMovement:()=>true});pending.catch(()=>{});
    while(!entered)await new Promise(r=>setTimeout(r,1));
    let closed=false;const closing=bridge.close().finally(()=>closed=true);closing.catch(()=>{});
    await new Promise(r=>setTimeout(r,5));assert.equal(closed,false);
    await assert.rejects(createBodyBridge(bot,upstream,{events:{}},settings),/owned or fenced/);
    release();await assert.rejects(pending,e=>['body_gone','out_of_reach'].includes(e.code));await assert.rejects(closing);
  }
});
test('uncertain goto cleanup retains permanent deny fence and never runs stationary operation',async()=>{
  const f=fixture({leg:()=>({status:'done',cleanup:'unknown'})});
  await assert.rejects(f.run(),e=>e.code==='cleanup_failed');assert.equal(f.kernel.fenced,true);
  f.bot._client.write('position',{x:1,y:64,z:.5});assert.equal(f.sends,0);assert.equal(f.stationary,0);
});
test('harvest rejects unsupported loadout before observations or navigation',async()=>{
  for(const mode of ['inventory','hand','offhand','grid','replant-disabled','replant-seedless']) {
    const f=fixture();
    if(mode==='inventory')f.bot.inventory.slots[9]={name:'dirt',count:1};
    if(mode==='hand')f.bot.heldItem={name:'wheat_seeds',count:1};
    if(mode==='offhand')f.bot.inventory.slots[45]={name:'shield'};
    if(mode==='grid')f.bot.inventory.slots[1]={name:'dirt'};
    await assert.rejects(f.run({observe:()=>{assert.fail('must not observe invalid loadout');},
      ...(mode.startsWith('replant')?{args:{crop:'wheat',count:1,replant:true},survivalProfiles:['harvest-reach-v2',...(mode==='replant-seedless'?['harvest-replant-v2']:[])]}:{})}),e=>e.code==='unsupported');
    assert.equal(f.calls,0);assert.equal(f.stationary,0);assert.equal(f.sends,0);
  }
});
test('till sow requires safe carried hotbar hoe and exact seed before navigation',async()=>{
  for(const mode of ['hoe-missing','seed-missing','main-hoe','main-seed','unsafe-hoe','unsafe-seed','offhand','grid','unsupported-seed']) {
    const f=fixture({op:'mc.till_sow'}),slots=f.bot.inventory.slots;
    if(mode==='hoe-missing')slots[36]=null;
    if(mode==='seed-missing')slots[37]=null;
    if(mode==='main-hoe'){slots[9]={...slots[36],slot:9};slots[36]=null;}
    if(mode==='main-seed'){slots[10]={...slots[37],slot:10};slots[37]=null;}
    if(mode==='unsafe-hoe')slots[36].components=[{type:'enchantments',data:{}}];
    if(mode==='unsafe-seed')slots[37].nbt={};
    if(mode==='offhand')slots[45]={name:'shield'};
    if(mode==='grid')slots[1]={name:'dirt'};
    await assert.rejects(f.run({observe:()=>{assert.fail('must not observe invalid loadout');},
      ...(mode==='unsupported-seed'?{args:{...f.target,seed:'minecraft:torch'}}:{})}),e=>e.code==='unsupported');
    assert.equal(f.calls,0);assert.equal(f.stationary,0);assert.equal(f.sends,0);
  }
});
test('farming loadout is rechecked after movement policy callbacks at native send',async()=>{
  for(const op of ['mc.harvest','mc.till_sow']) {
    let armed=false,f;
    f=fixture({op,policy:()=>{if(armed){if(op==='mc.harvest')f.bot.inventory.slots[9]={name:'dirt'};else f.bot.inventory.slots[37]=null;}return true;},leg:f=>{
      armed=true;f.bot._client.write('position',{x:1,y:64,z:.5});return {status:'done',cleanup:'released'};
    }});
    await assert.rejects(f.run(),e=>e.code==='unsupported');assert.equal(f.sends,0);assert.equal(f.stationary,0);
  }
});
test('combined replant reach admits safe seed with an empty selected slot',async()=>{
  const f=fixture();f.bot.quickBarSlot=0;f.bot.placeBlock=()=>{};f.bot.setQuickBarSlot=()=>{};
  f.bot.inventory.slots[37]={name:'wheat_seeds',slot:37,count:3};
  const options={args:{crop:'wheat',count:1,replant:true},survivalProfiles:['harvest-reach-v2','harvest-replant-v2']};
  await f.run(options);assert.equal(f.calls,1);assert.equal(f.stationary,1);
  const g=fixture();Object.assign(g.bot,{quickBarSlot:0,placeBlock(){},setQuickBarSlot(){}});
  g.bot.inventory.slots[37]={name:'wheat_seeds',slot:37,count:3,nbt:{}};
  await assert.rejects(g.run(options),e=>e.code==='unsupported');assert.equal(g.calls,0);
});
