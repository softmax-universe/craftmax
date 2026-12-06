// Bounded stationary harvest composes pinned dig acts, not the wider farm outing.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { PortError } from './task-port.mjs';
import { watchNativeBlocks } from './native-block-changes.mjs';
const ripe = { wheat: 7, carrots: 7, potatoes: 7, beetroots: 3 };
const air = name => ['air','cave_air','void_air'].includes(name);
const same = (a,b) => a && b && ['x','y','z'].every(k=>a[k]===b[k]);
const distance = (a,b) => Math.hypot(...['x','y','z'].map(k=>a[k]-b[k]));
const movement = new Set(['position','position_look','look','flying']);
const mutations = new Set(['block_place','use_item','use_entity','window_click','craft_recipe_request','set_creative_slot']);
const pause = () => new Promise(r=>setTimeout(r,20));

export function installHarvestFence(bot,kernel) {
  if(kernel.harvestFence) return;
  if(typeof bot.physics?.simulatePlayer!=='function') throw new PortError('unsupported','native physics gate required');
  kernel.harvestFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args) {
    const state=simulate.apply(this,args),apply=state.apply;
    state.apply=function(target) {
      const gate=kernel.harvestExecution;
      if(target===bot && gate) {
        try {gate.motion(state.pos);} catch(e) {gate.fail(e);bot.entity.velocity?.set(0,0,0);return;}
      }
      return apply.call(this,target);
    };
    return state;
  };
  for(const key of ['goto','setGoal']) {
    const original=bot.pathfinder[key];
    bot.pathfinder[key]=function(...args) {
      if(kernel.harvestExecution && args[0]!=null) throw new PortError('unsupported','harvest cannot navigate');
      return original.apply(this,args);
    };
  }
  const control=bot.setControlState;
  bot.setControlState=function(key,value) {
    if(kernel.harvestExecution && value) throw new PortError('unsupported','harvest cannot move');
    return control.call(this,key,value);
  };
  const equip=bot.equip;
  bot.equip=function(item,destination) {
    if(kernel.harvestExecution) return Promise.reject(new PortError('unsupported','harvest cannot transfer equipment'));
    return equip.call(this,item,destination);
  };
  const dig=bot.dig;
  bot.dig=function(block,...args) {kernel.harvestExecution?.dig(block);return dig.call(this,block,...args);};
  const predict=bot._updateBlockState;
  if(typeof predict==='function') bot._updateBlockState=function(...args) {
    // Inbound blocks use the native plugin's lexical updater. This exported seam
    // is the dig timer's prediction only: never apply a denied finish locally.
    if(kernel.harvestExecution && !kernel.harvestExecution.prediction()) return;
    return predict.apply(this,args);
  };
  const write=bot._client.write;
  bot._client.write=function(name,packet) {
    const gate=kernel.harvestExecution;
    if(!gate || (name==='block_dig' && [1,5].includes(packet.status))) return write.call(this,name,packet);
    if(movement.has(name)) {
      try {gate.motion(['position','position_look'].includes(name)?packet:bot.entity.position);}
      catch(e) {gate.fail(e);return;}
    } else if(name==='block_dig') {
      // The installed digging plugin finishes from an unguarded timer callback.
      // Deny the send and surface failure through the owned executor, never throw
      // into that timer (which would terminate Node rather than reject bot.dig).
      try {gate.send(packet);} catch(e) {gate.fail(e);if(packet.status===0) throw e;bot.stopDigging?.();return;}
    }
    else if(mutations.has(name) || name==='held_item_slot') throw new PortError('unsupported','harvest has no placement/inventory authority');
    return write.call(this,name,packet);
  };
}

export async function runNativeHarvest({bot,kernel,port,args,options,observe,inspect,mayBreak,
  now=()=>performance.now(),poll=pause}) {
  if(typeof mayBreak!=='function' || typeof options.validateEffect!=='function' || !Number.isFinite(options.expiresAt)) throw new PortError('unsupported','finite policy required');
  if(kernel.harvestExecution) throw new PortError('busy','harvest owns actor');
  const origin=bot.entity.position.clone();
  let error,target,stateId,floorId,nativeAir=false,submitted=false,released=true,changed=0;
  const evidence=()=>({changed,replanted:0});
  const live=()=>{
    if(error) throw error;
    if(now()>=options.expiresAt) throw new PortError('deadline','harvest deadline expired');
    if(bot.health<=0 || bot.interrupt_code || bot.currentWindow) throw new PortError('body_gone','harvest actor unavailable');
    if(bot.vehicle || bot.entity.elytraFlying || bot.usingHeldItem || !['x','y','z'].every(k=>Number.isFinite(bot.entity.position[k])) || distance(origin,bot.entity.position)>.05) throw new PortError('out_of_reach','harvest requires stationary grounded actor');
  };
  const allowed=p=>{live();const permitted=options.validateEffect({...p});live();if(permitted!==true) throw new PortError('not_in_claim','harvest policy revoked');};
  const native=()=>{
    const p=new origin.constructor(target.x,target.y,target.z),b=bot.blockAt(p),floor=bot.blockAt(p.offset(0,-1,0));
    if(floor?.stateId!==floorId || floor?.name!=='farmland') throw new PortError('target_changed','harvest soil changed');
    if(submitted && air(b?.name)) return; // prediction is pending, never evidence
    if(nativeAir) throw new PortError('target_changed','harvest cell replaced');
    if(b?.stateId!==stateId || b?.name!==args.crop || Number(b.getProperties().age)!==ripe[args.crop]) throw new PortError('target_changed','crop no longer ripe');
    if(mayBreak(bot,b)!==true) throw new PortError('target_changed','crop no-grief custody changed');
    const eye=bot.entity.position.offset(0,1.62,0),delta=p.offset(.5,.5,.5).minus(eye),d=delta.norm();
    const hit=d>0?bot.world.raycast(eye,delta.scaled(1/d),d):null;
    if(distance(bot.entity.position,p)>4 || d>4.5 || (hit && !same(hit.position,p))) throw new PortError('out_of_reach','harvest target occluded or distant');
  };
  const check=()=>{
    allowed(target);allowed({...target,y:target.y-1});
    const seen=inspect(target);live();
    if(!seen?.visible || seen.distance>4 || seen.eyeDistance>4.5) throw new PortError('out_of_reach','harvest requires ordinary visible crop');
    allowed(target);allowed({...target,y:target.y-1});native();live();
  };
  const gate={check,fail:e=>{error??=e;},prediction:()=>!error,
    motion(p){live();const at={x:p.x,y:p.y,z:p.z};if(!['x','y','z'].every(k=>Number.isFinite(at[k])) || distance(at,origin)>.05) throw new PortError('out_of_reach','harvest cannot move');allowed(at);if(!same(at,p)) throw new PortError('target_changed','motion changed during policy');live();},
    dig(b){check();if(!same(b?.position,target) || b.stateId!==stateId) throw new PortError('target_changed','unexpected harvest dig');},
    send(p){const at={...p.location},status=p.status;check();if(bot.heldItem || bot.inventory.slots[45] || bot.usingHeldItem) throw new PortError('unsupported','harvest requires empty hand');if(!same(at,target) || !same(p.location,at) || p.status!==status || ![0,2].includes(status) || (submitted && status===0) || (nativeAir && status===0)) throw new PortError('unsupported','unexpected harvest packet');submitted=true;}
  };
  const onBlock=p=>{
    if(submitted && !nativeAir && same(p.location,target) && air(bot.registry.blocksByStateId[p.type]?.name)) {nativeAir=true;changed++;}
  };
  // No transfer authority: vanilla crop drops are allowed to enter inventory, but
  // equipping from another slot or emptying the hand is never silently delegated.
  if(!bot.entity.onGround) return {receipt:{status:'rejected',code:'out_of_reach',cleanup:'released'},evidence:evidence()};
  if(bot.currentWindow || bot.inventory.slots.slice(0,5).some(Boolean) || bot.inventory.slots[45] || bot.heldItem || bot.inventory.items().length) return {receipt:{status:'rejected',code:'unsupported',cleanup:'released'},evidence:evidence()};
  kernel.harvestExecution=gate;const unwatch=watchNativeBlocks(bot,onBlock);
  try {
    live();
    const observed=observe();live();
    const candidates=new Map();
    for(const b of [...(observed.near??[]),...(observed.view??[])].slice(0,8192)) {
      if(b.name!==args.crop) continue;
      const p=Object.fromEntries(['x','y','z'].map(k=>[k,Math.round(observed.own.pos[k]+b[`d${k}`])]));
      if(['x','y','z'].every(k=>Number.isFinite(p[k])) && distance(origin,p)<=4) candidates.set(JSON.stringify(p),p);
    }
    const positions=[...candidates.values()].sort((a,b)=>distance(origin,a)-distance(origin,b)).slice(0,64);
    for(const p of positions) {
      if(changed>=args.count) break;
      target=p;submitted=false;nativeAir=false;
      allowed(p);allowed({...p,y:p.y-1});
      const seen=inspect(p);live();
      allowed(p);allowed({...p,y:p.y-1});
      const block=bot.blockAt(new origin.constructor(p.x,p.y,p.z));
      const floor=bot.blockAt(new origin.constructor(p.x,p.y-1,p.z));
      if(!seen?.visible || seen.distance>4 || seen.eyeDistance>4.5 || block?.name!==args.crop || Number(block.getProperties().age)!==ripe[args.crop] || floor?.name!=='farmland') continue;
      stateId=block.stateId;floorId=floor.stateId;check();
      // Passive drops may occupy the hand. Do not empty or re-equip it to obtain
      // another break; leave the remaining crop for a newly authorized operation.
      if(bot.heldItem || bot.inventory.items().length) break;
      released=false;
      const receipt=await port.run(randomUUID(),'mc.dig',p,options);released=receipt.cleanup==='released';
      if(!released || port.quarantined) throw new PortError('cleanup_failed','harvest executor not released');
      if(error) throw error;
      check();
      if(receipt.status!=='done') return {receipt,evidence:evidence()};
      const until=Math.min(options.expiresAt,now()+750);
      while(!nativeAir && now()<until) {check();await poll();}
      if(!nativeAir) return {receipt:{status:'failed',code:'interrupted',cleanup:'released'},evidence:evidence()};
      check();
    }
    return {receipt:{status:changed?'done':'failed',code:changed?'harvested':'none_found',cleanup:'released'},evidence:evidence()};
  } catch(e) {
    if(e.code==='cleanup_failed') throw e;
    return {receipt:{status:e.code==='deadline'?'timed_out':['not_in_claim','unsupported','target_changed','out_of_reach'].includes(e.code)?'rejected':'failed',code:e.code??'interrupted',cleanup:'released'},evidence:evidence()};
  } finally {
    unwatch();bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
    const uncertainPrediction=submitted && !nativeAir && target && air(bot.blockAt(new origin.constructor(target.x,target.y,target.z))?.name);
    if(!released || port.quarantined || uncertainPrediction) {
      kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled harvest executor');};
      kernel.harvestExecution={check:deny,motion:deny,dig:deny,send:deny,prediction:()=>false,fail:()=>{}};
      throw new PortError('cleanup_failed',uncertainPrediction?'unconfirmed native harvest prediction':'unreconciled harvest executor');
    } else kernel.harvestExecution=null;
  }
}
