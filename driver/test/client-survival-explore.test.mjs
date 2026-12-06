import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {installExploreFence,runNativeExplore} from '../../client-adapter/survival-explore.mjs';
import {createWireSession} from '../../client-adapter/session.mjs';
class Position {
  constructor(x=.5,y=64,z=.5){Object.assign(this,{x,y,z});}
  clone(){return new Position(this.x,this.y,this.z);}
  offset(x,y,z){return new Position(this.x+x,this.y+y,this.z+z);}
  minus(p){return new Position(this.x-p.x,this.y-p.y,this.z-p.z);}
  norm(){return Math.hypot(this.x,this.y,this.z);}
  scaled(n){return new Position(this.x*n,this.y*n,this.z*n);}
}
function fixture({observed=()=>({near:[],view:[],entities:[]}),leg=()=>{},policy=()=>true}={}) {
  let clock=0,calls=0,sends=0;
  const client=new EventEmitter(),kernel={};client.write=()=>sends++;
  const bot={_client:client,entity:{position:new Position(),velocity:{set(){}}},health:20,physics:{simulatePlayer(state){return {pos:state.pos,apply(target){target.entity.position=this.pos;}};}}};
  installExploreFence(bot,kernel);
  const port={quarantined:false,async run(id,op,args,options){
    calls++;assert.equal(op,'mc.goto');assert.equal(args.r,1);
    const extra=await leg({bot,kernel,client,port,args,options,setClock:v=>clock=v});
    if(extra)return extra;
    bot.entity.position=new Position(args.x+.5,args.y,args.z+.5);kernel.exploreExecution.sent('position');
    clock+=100;
    return {status:'done',cleanup:'released'};
  }};
  const options={deadline_s:10,expiresAt:10000,validateEffect:policy};
  const run=(args={dir:'east',distance:16,seconds:5})=>runNativeExplore({bot,kernel,port,id:'proof',args,options,observe:()=>({connected:true,own:{},...observed()}),now:()=>clock,poll:async()=>{}});
  return {bot,kernel,client,port,options,run,get calls(){return calls;},get sends(){return sends;}};
}
test('explore composes four bounded gentle goto legs, retains actual position and releases fence',async()=>{
  const f=fixture();const r=await f.run();assert.equal(r.receipt.status,'done');assert.equal(r.evidence.found,false);assert.equal(r.evidence.pos.x,16.5);assert.equal(f.calls,4);assert.equal(f.kernel.exploreExecution,null);
});
test('explore requested target absent at bounded exhaustion is none_found',async()=>{
  const f=fixture();assert.equal((await f.run({dir:'east',distance:16,seconds:5,block:'minecraft:diamond_ore'})).receipt.code,'none_found');
});
test('explore only ordinary perceived target is an early found witness',async()=>{
  const f=fixture({observed:()=>({near:[{name:'oak_log'}]})});
  assert.equal((await f.run({seconds:5,block:'minecraft:oak_log'})).evidence.found,true);assert.equal(f.calls,0);
  const g=fixture({observed:()=>({entities:[{name:'cow',visible:false}]})});
  assert.equal((await g.run({seconds:5,distance:16,entity:'minecraft:cow'})).receipt.code,'none_found');
});
test('explore close entity visibility still requires native identity, loaded cells and unobstructed LOS',async()=>{
  for(const mode of ['wall','unloaded','replaced','malformed','clear']) {
    const f=fixture({observed:()=>({entities:[{id:2,name:'zombie',visible:true}]})});
    f.bot.entities={2:{id:2,name:mode==='replaced'?'cow':'zombie',height:mode==='malformed'?NaN:1.8,position:new Position(2.5,64,.5)}};
    f.bot.blockAt=()=>mode==='unloaded'?null:{name:'air'};
    let casts=0;f.bot.world={raycast:()=>{casts++;return mode==='wall'?{name:'stone'}:null;}};
    const result=await f.run({seconds:5,distance:16,entity:'minecraft:zombie'});
    if(mode==='clear'){assert.equal(result.evidence.found,true);assert.equal(f.calls,0);}
    else assert.equal(result.receipt.code,'none_found',mode);
    if(mode==='wall')assert(casts>0,'nearby observer-visible entities need a native occlusion test');
  }
});
test('explore receipt without actual leg progress is stuck, never explored',async()=>{
  const f=fixture({leg:()=>({status:'done',cleanup:'released'})});assert.equal((await f.run()).receipt.code,'stuck');
});
test('explore native sends refuse claim gaps, interactions and radius escape without throwing into timer',async()=>{
  for(const mode of ['claim','radius','mutation','nan']) {
    const f=fixture({policy:cells=>mode!=='claim'||cells.every(p=>p.x<2),leg:({client,kernel})=>{
      if(mode==='mutation')client.write('block_place',{location:{x:1,y:63,z:0}});
      else client.write('position',{x:mode==='nan'?NaN:mode==='radius'?100:2.5,y:64,z:.5});
      assert(kernel.exploreExecution);return {status:'cancelled',cleanup:'released'};
    }});
    if(mode==='claim') {await assert.rejects(f.run(),e=>e.code==='not_in_claim');}
    else if(mode==='nan') await assert.rejects(f.run(),e=>e.code==='out_of_reach');
    else await assert.rejects(f.run(),e=>['unsupported','out_of_reach'].includes(e.code));
    assert.equal(f.sends,0,mode);
  }
});
test('explore uncertain cleanup retains permanent native deny fence',async()=>{
  const f=fixture({leg:({port})=>{port.quarantined=true;throw new Error('lost executor');}});
  await assert.rejects(f.run());assert.equal(f.kernel.fenced,true);
  f.client.write('position',{x:1,y:64,z:.5});f.client.write('block_place',{});assert.equal(f.sends,0);
});
test('explore policy callback reentrancy cannot become a fresh leg submission',async()=>{
  let f;
  f=fixture({policy:()=>{f.bot.interrupt_code='stop';return true;}});
  await assert.rejects(f.run(),e=>e.code==='body_gone');assert.equal(f.calls,0);
});
test('explore retains inner exhaustion when task-port validation sees it before native physics',async()=>{
 const f=fixture({leg:({kernel,setClock})=>{
  setClock(5000);
  // The real task port catches a validation error and reports target_gone.
  assert.throws(()=>kernel.exploreExecution.check(),e=>e.code==='outing_elapsed');
  return {status:'cancelled',code:'target_gone',cleanup:'released'};
 }});
 assert.equal((await f.run({seconds:5,block:'minecraft:diamond_ore'})).receipt.code,'none_found');
});
test('explore port-first inner cancellation cannot turn its native interrupt into body loss',async()=>{
 for(const nativeCheck of [false,true]){
  const f=fixture({leg:({bot,kernel,setClock})=>{
   setClock(5000);kernel.exploreExecution.cancel('deadline');bot.interrupt_code=true;
   if(nativeCheck)assert.throws(()=>kernel.exploreExecution.check(),e=>e.code==='outing_elapsed');
   return {status:'timed_out',code:'deadline',cleanup:'released'};
  }});
  assert.equal((await f.run({seconds:5,block:'minecraft:diamond_ore'})).receipt.code,'none_found');
 }
});
test('explore port-first expiry retains body death, outer expiry and explicit protection refusal',async()=>{
 for(const mode of ['death','outer','protection']){
  const f=fixture({leg:({bot,kernel,setClock})=>{
   setClock(mode==='outer'?10000:5000);kernel.exploreExecution.cancel('deadline');bot.interrupt_code=true;
   if(mode==='death')bot.health=0;
   if(mode==='protection')return {status:'failed',code:'protection_refused',cleanup:'released'};
   kernel.exploreExecution.check();
  }});
  if(mode==='protection')assert.equal((await f.run()).receipt.code,'protection_refused');
  else await assert.rejects(f.run(),e=>e.code===(mode==='death'?'body_gone':'deadline'));
 }
});
test('explore false policy at inner exhaustion never becomes successful progress',async()=>{
  for(const where of ['footprint','waypoint']) {
    let f,setClock;
    f=fixture({leg:ctx=>{setClock=ctx.setClock;},policy:cells=>{
      if(f.calls===1 && (where==='footprint' || cells.length===1)) {setClock(5000);return false;}
      return true;
    }});
    await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.calls,1);
  }
});
test('explore false policy after outer deadline or Stop retains terminal cause',async()=>{
  for(const mode of ['deadline','stop','revoked']) {
    let f;
    f=fixture({policy:()=>{
      if(mode==='deadline')f.options.expiresAt=0;
      if(mode==='stop')f.bot.interrupt_code='stopped';
      return false;
    }});
    await assert.rejects(f.run(),e=>e.code===({deadline:'deadline',stop:'body_gone',revoked:'not_in_claim'}[mode]));
    assert.equal(f.calls,0);
  }
});
test('explore AABB policy includes support, head and corner cells',async()=>{
  const checked=[];
  const f=fixture({policy:cells=>{checked.push(...cells);return true;}});
  await f.run();assert(checked.some(p=>p.y===63));assert(checked.some(p=>p.y===65));
});
test('explore capability requires opt-in and executable bridge; absent request performs no observation',async()=>{
  for(const mode of ['absent','missing','enabled']) {
    let seq=0,calls=0,reads=0;
    const bridge={survivalOps:mode==='absent'?[]:['mc.explore'],port:{quarantined:false},close:async()=>{},
      observe:()=>{reads++;return {connected:true,sessionId:'s',sequence:++seq,own:{pos:{x:0,y:64,z:0},hp:20},inventory:[],near:[],view:[],entities:[]};}};
    if(mode!=='missing')bridge.runExplore=async(id,args,options)=>{calls++;assert(options.validateEffect([{x:0,y:64,z:0}]));return {receipt:{status:'done',cleanup:'released'},evidence:{pos:{x:0,y:64,z:0},found:true}};};
    const s=createWireSession({bridge,bodyId:'h_explore',name:'[AI] Explorer',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
    const req={jsonrpc:'2.0',id:'one',method:'mc.explore',params:{body:'h_explore',deadline_s:2,args:{seconds:1,block:'minecraft:oak_log'}}};
    const result=await s.act(req);assert.equal(result.code,mode==='enabled'?'explored':'unsupported');assert.equal(calls,mode==='enabled'?1:0);if(mode!=='enabled')assert.equal(reads,0);
    const events=[];s.announce((m,p)=>events.push(p));assert.equal(events[0].data.capabilities.ops.includes('mc.explore'),mode==='enabled');await s.close();
  }
});
test('explore maximum-length wire IDs use bounded fresh internal task identifiers',async()=>{
  const f=fixture({leg:({args})=>{assert(args);}});
  // Same implementation path as the wire, whose ID limit is 128.
  const r=await runNativeExplore({bot:f.bot,kernel:f.kernel,port:{async run(id,op,args){assert(id.length<=128);f.bot.entity.position=new Position(args.x+.5,args.y,args.z+.5);f.kernel.exploreExecution.sent('position');return {status:'done',cleanup:'released'};}},id:'x'.repeat(128),args:{seconds:5,distance:16},options:f.options,observe:()=>({connected:true,own:{}}),now:()=>0,poll:async()=>{}});
  assert.equal(r.receipt.status,'done');assert.notEqual(f.kernel.fenced,true);
});
test('explore explicit protection refusal wins over target revealed while unwinding',async()=>{
  let reveal=false;
  const f=fixture({observed:()=>({near:reveal?[{name:'oak_log'}]:[]}),leg:()=>{reveal=true;return {status:'failed',code:'protection_refused',cleanup:'released'};}});
  const r=await f.run({seconds:5,block:'minecraft:oak_log'});assert.equal(r.receipt.code,'protection_refused');assert.equal(r.evidence,undefined);
});
test('explore inner duration exhaustion is deterministic despite a boundary physics packet',async()=>{
  for(const native of [false,true]) {
    const f=fixture({leg:({client,setClock})=>{setClock(5000);if(native)client.write('flying',{});return {status:'timed_out',code:'deadline',cleanup:'released'};}});
    assert.equal((await f.run({seconds:5,block:'minecraft:diamond_ore'})).receipt.code,'none_found');
  }
});
test('explore rejects native physics projection before apply, with no delayed unauthorized packet',async()=>{
  const f=fixture({leg:({bot,client})=>{
    bot.physics.simulatePlayer({pos:new Position(100,64,.5)}).apply(bot);
    assert.equal(bot.entity.position.x,.5);
    client.write('position',{...bot.entity.position});
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  await assert.rejects(f.run(),e=>e.code==='out_of_reach');
  assert.equal(f.kernel.exploreExecution,null);
  f.client.write('position',{...f.bot.entity.position});
  assert.equal(f.bot.entity.position.x,.5);assert.equal(f.sends,1);
});
test('explore final packet revocation discards only unsent local prediction before cleanup',async()=>{
  let permitted=true;
  const f=fixture({policy:()=>permitted,leg:({bot,client})=>{
    bot.physics.simulatePlayer({pos:new Position(1,64,.5)}).apply(bot);
    assert.equal(bot.entity.position.x,1);permitted=false;
    client.write('position',{...bot.entity.position});
    assert.equal(bot.entity.position.x,.5);
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  await assert.rejects(f.run(),e=>e.code==='not_in_claim');assert.equal(f.kernel.exploreExecution,null);
  f.client.write('position',{...f.bot.entity.position});assert.equal(f.bot.entity.position.x,.5);
});
test('explore swept AABB refuses an intermediate diagonal claim corner',async()=>{
  let f;
  f=fixture({policy:cells=>cells.every(p=>p.x!==1||p.z!==1),leg:({bot})=>{
    bot.physics.simulatePlayer({pos:new Position(.8,64,.65)}).apply(bot);
    assert.equal(bot.entity.position.x,.65);
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  f.bot.entity.position=new Position(.65,64,.8);
  // Initial waypoint must not share the corner column.
  await assert.rejects(f.run({seconds:5,distance:16,dir:'west'}),e=>e.code==='cleanup_failed'||e.code==='not_in_claim');
});
test('explore cleanup clears deferred native jump even if projection never applies',async()=>{
  const f=fixture({leg:({bot})=>{
    bot.jumpQueued=true;bot.jumpTicks=9;
    bot.physics.simulatePlayer({pos:new Position(100,64,.5)}).apply(bot);
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }});
  await assert.rejects(f.run());assert.equal(f.bot.jumpQueued,false);assert.equal(f.bot.jumpTicks,0);
});
test('installed native physics: denied queued jump and swept diagonal cannot escape cleanup',async()=>{
  const {createRequire}=await import('node:module'),require=createRequire(import.meta.url);
  const registry=require('prismarine-registry')('1.21.8'),{Vec3}=require('vec3');
  const Block=require('prismarine-block')(registry),{PlayerState}=require('prismarine-physics');
  const bot=new EventEmitter();bot._client=new EventEmitter();bot._client.write=()=>{};
  Object.assign(bot,{registry,version:'1.21.8',supportFeature:n=>registry.supportFeature(n),inventory:{slots:Array(46).fill(null)},health:20,game:{gameMode:'survival'},
    entity:{id:1,position:new Vec3(.5,64,.5),velocity:new Vec3(0,0,0),onGround:true,yaw:0,pitch:0,effects:{},attributes:{}},
    blockAt:p=>{const b=Block.fromStateId(p.y<64?registry.blocksByName.stone.defaultState:registry.blocksByName.air.defaultState,0);b.position=p.floored();return b;}});
  require('mineflayer/lib/plugins/physics.js')(bot,{});
  const kernel={};installExploreFence(bot,kernel);let policy=true;
  const port={async run(){
    bot.setControlState('jump',true);policy=false;
    bot.physics.simulatePlayer(new PlayerState(bot,bot.controlState),{getBlock:p=>bot.blockAt(p)}).apply(bot);
    assert.equal(bot.entity.position.y,64);bot.clearControlStates();
    assert.equal(bot.jumpQueued,true,'native clearControlStates alone leaves queued input');
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }};
  await assert.rejects(runNativeExplore({bot,kernel,port,id:'jump',args:{seconds:5},options:{expiresAt:10000,deadline_s:10,validateEffect:()=>policy},observe:()=>({connected:true,own:{}}),now:()=>0}),e=>e.code==='not_in_claim');
  assert.equal(kernel.exploreExecution,null);assert.equal(bot.jumpQueued,false);
  bot.physics.simulatePlayer(new PlayerState(bot,bot.controlState),{getBlock:p=>bot.blockAt(p)}).apply(bot);
  assert.equal(bot.entity.position.y,64);assert.equal(bot.entity.velocity.y<=0,true);
  bot.entity.position=new Vec3(.65,64,.8);bot.entity.velocity=new Vec3(.15,0,-.15);bot.entity.onGround=true;
  const cornerPort={async run(){
    const proposed=bot.physics.simulatePlayer(new PlayerState(bot,bot.controlState),{getBlock:p=>bot.blockAt(p)});
    assert(Math.abs(proposed.pos.x-.8)<1e-8);assert(Math.abs(proposed.pos.z-.65)<1e-8);
    proposed.apply(bot);assert.equal(bot.entity.position.x,.65);
    return {status:'cancelled',code:'target_gone',cleanup:'released'};
  }};
  await assert.rejects(runNativeExplore({bot,kernel,port:cornerPort,id:'corner',args:{seconds:5,dir:'west'},options:{expiresAt:10000,deadline_s:10,validateEffect:cells=>cells.every(p=>p.x!==1||p.z!==1)},observe:()=>({connected:true,own:{}}),now:()=>0}),e=>e.code==='not_in_claim');
  assert.equal(bot.entity.position.x,.65);assert.equal(kernel.exploreExecution,null);
});
test('explore bridge close awaits the composite between native legs before actor reuse',async()=>{
  const {createBodyBridge}=await import('../../client-adapter/body-bridge.mjs');
  const bot=new EventEmitter();Object.assign(bot,{entity:{position:new Position(),velocity:{set(){}},onGround:true},health:20,inventory:{slots:Array(46).fill(null)},_client:new EventEmitter(),physics:{simulatePlayer:s=>s}});bot._client.write=()=>{};
  const body={running:false,unwound:true};
  const upstream={attachToolkit:async()=>({pf:{}}),createBody:()=>body,observe:()=>({connected:true,own:{dead:false,pos:bot.entity.position},near:[],view:[],entities:[]})};
  const bridge=await createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.explore']});
  let release,entered=false;
  bridge.port.run=async()=>{entered=true;await new Promise(r=>release=r);return {status:'done',cleanup:'released'};};
  const pending=bridge.runExplore('composite',{seconds:5},{expiresAt:performance.now()+10000,deadline_s:10,validateEffect:()=>true});pending.catch(()=>{});
  while(!entered)await new Promise(r=>setTimeout(r,1));
  let closed=false;const closing=bridge.close().finally(()=>closed=true);closing.catch(()=>{});
  await new Promise(r=>setTimeout(r,5));assert.equal(closed,false);
  await assert.rejects(createBodyBridge(bot,upstream,{events:{}},{survivalOps:['mc.explore']}),/owned or fenced/);
  release();await assert.rejects(pending,e=>e.code==='body_gone');await assert.rejects(closing,e=>e.code==='body_gone');
});
test('explore refuses mounted, gliding or already-using actors before executor admission',async()=>{
  for(const mode of ['mount','glide','use']) {
    const f=fixture();if(mode==='mount')f.bot.vehicle={};if(mode==='glide')f.bot.entity.elytraFlying=true;if(mode==='use')f.bot.usingHeldItem=true;
    await assert.rejects(f.run(),e=>e.code==='unsupported');assert.equal(f.calls,0);
  }
});
test('explore permanent mutation fence still permits native release-use cleanup',async()=>{
  const f=fixture({leg:({port})=>{port.quarantined=true;throw new Error('lost executor');}});
  await assert.rejects(f.run());f.client.write('block_dig',{status:5});assert.equal(f.sends,1);
});
