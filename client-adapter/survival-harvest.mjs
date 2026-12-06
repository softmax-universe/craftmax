// Bounded stationary harvest composes pinned dig acts, not the wider farm outing.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { PortError } from './task-port.mjs';
import { watchNativeBlocks } from './native-block-changes.mjs';
import { supportedComponents } from './components.mjs';
const seeds = { wheat:'wheat_seeds', carrots:'carrot', potatoes:'potato', beetroots:'beetroot_seeds' };
const ripe = { wheat: 7, carrots: 7, potatoes: 7, beetroots: 3 };
const air = name => ['air','cave_air','void_air'].includes(name);
const same = (a,b) => a && b && ['x','y','z'].every(k=>a[k]===b[k]);
const distance = (a,b) => Math.hypot(...['x','y','z'].map(k=>a[k]-b[k]));
const movement = new Set(['position','position_look','look','flying']);
const mutations = new Set(['block_place','use_item','use_entity','window_click','craft_recipe_request','set_creative_slot']);
const pause = () => new Promise(r=>setTimeout(r,20));

// Reach must reject the same unsupported loadout before it grants movement.
export function harvestLoadoutAllowed(bot,args,survivalProfiles=[]) {
  const replant=args.replant===true;
  const safeSeed=s=>s?.name===seeds[args.crop] && Number.isSafeInteger(s.count) && s.count>0 && s.slot>=36 && s.slot<45 && bot.inventory.slots[s.slot]===s && supportedComponents(s);
  if(bot.currentWindow || bot.inventory.slots.slice(0,5).some(Boolean) || bot.inventory.slots[45] || bot.heldItem || bot.inventory.items().some(s=>!replant || !safeSeed(s))) return false;
  return !replant || (survivalProfiles.includes('harvest-replant-v2') && typeof bot.placeBlock==='function' && typeof bot.setQuickBarSlot==='function' && Number.isInteger(bot.quickBarSlot) && bot.quickBarSlot>=0 && bot.quickBarSlot<=8 && !bot.inventory.slots[36+bot.quickBarSlot] && bot.inventory.slots.slice(36,45).some(safeSeed));
}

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
        try {gate.motion(state.pos);gate.project?.(bot.entity.position,state.pos);} catch(e) {gate.fail(e);gate.rollback?.();bot.entity.velocity?.set(0,0,0);return;}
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
  const equipForBlock=bot.tool?.equipForBlock;
  if(typeof equipForBlock==='function')bot.tool.equipForBlock=function(block,...args){
    const gate=kernel.harvestExecution;
    if(gate?.barehandEquip){gate.barehandEquip(block);return Promise.resolve();}
    return equipForBlock.call(this,block,...args);
  };
  bot.equip=function(item,destination) {
    if(kernel.harvestExecution) return Promise.reject(new PortError('unsupported','harvest cannot transfer equipment'));
    return equip.call(this,item,destination);
  };
  const quickbar=bot.setQuickBarSlot;
  if(typeof quickbar==='function') bot.setQuickBarSlot=function(slot) {
    const gate=kernel.harvestExecution;
    if(!gate) return quickbar.call(this,slot);
    if(!gate.select) throw new PortError('unsupported','harvest has no selection authority');
    gate.select(slot);
    const previous=bot.quickBarSlot,writes=gate.selectionWrites;
    try {return quickbar.call(this,slot);} catch(e) {
      // The pinned setter predicts quickBarSlot before writing, but updates the
      // held projection only after that write. Restore only this denied, unsent
      // selection; never rewrite native inbound inventory or a sent selection.
      if(gate.selectionWrites===writes) bot.quickBarSlot=previous;
      else gate.fail(new PortError('cleanup_failed','unreconciled hotbar selection'));
      throw e;
    }
  };
  const dig=bot.dig;
  bot.dig=function(block,...args) {kernel.harvestExecution?.dig(block);return dig.call(this,block,...args);};
  const place=bot.placeBlock;
  bot.placeBlock=function(block,face,...args) {
    const gate=kernel.harvestExecution;
    if(gate) {if(!gate.place) throw new PortError('unsupported','harvest has no placement authority');gate.place(block,face);}
    return place.call(this,block,face,...args);
  };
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
      catch(e) {gate.fail(e);gate.rollback?.();return;}
    } else if(name==='block_dig') {
      // The installed digging plugin finishes from an unguarded timer callback.
      // Deny the send and surface failure through the owned executor, never throw
      // into that timer (which would terminate Node rather than reject bot.dig).
      try {gate.send(packet);} catch(e) {gate.fail(e);if(packet.status===0) throw e;bot.stopDigging?.();return;}
    }
    else if(name==='block_place' && gate.sendPlace) gate.sendPlace(packet);
    else if(name==='held_item_slot' && gate.select) {
      const slot=packet.slotId;gate.select(slot);
      if(packet.slotId!==slot) throw new PortError('target_changed','replant selection packet changed during policy');
    }
    else if(mutations.has(name) || name==='held_item_slot') throw new PortError('unsupported','harvest has no placement/inventory authority');
    const result=write.call(this,name,packet);
    gate.sent?.(name,packet);
    if(name==='held_item_slot' && gate.select) gate.selectionWrites++;
    return result;
  };
}

export async function runNativeHarvest({bot,kernel,port,args,options,observe,inspect,mayBreak,
  survivalProfiles=[],nearOthers,now=()=>performance.now(),poll=pause}) {
  if(typeof mayBreak!=='function' || typeof options.validateEffect!=='function' || !Number.isFinite(options.expiresAt)) throw new PortError('unsupported','finite policy required');
  if(kernel.harvestExecution) throw new PortError('busy','harvest owns actor');
  const origin=bot.entity.position.clone();
  let projection,unreconciled=false,lastSent=origin.clone();
  const replant=args.replant===true && survivalProfiles.includes('harvest-replant-v2');
  const rejected=code=>({receipt:{status:'rejected',code,cleanup:'released'},evidence:{changed:0,replanted:0}});
  if(args.replant===true && !replant) return rejected('unsupported');
  if(replant && (typeof nearOthers!=='function' || typeof bot.placeBlock!=='function' || typeof bot.setQuickBarSlot!=='function')) return rejected('unsupported');
  const seed=seeds[args.crop];
  const safeSeed=s=>s?.name===seed && Number.isSafeInteger(s.count) && s.count>0 && s.slot>=36 && s.slot<45 && bot.inventory.slots[s.slot]===s && supportedComponents(s);
  const seedStack=replant?bot.inventory.slots.slice(36,45).find(safeSeed):null;
  const emptySlot=bot.quickBarSlot;
  if(replant && (!seedStack || !Number.isInteger(emptySlot) || emptySlot<0 || emptySlot>8 || bot.inventory.slots[36+emptySlot])) return rejected('unsupported');
  let error,target,stateId,floorId,nativeAir=false,submitted=false,released=true,changed=0;
  let planting=false,sowSent=false,cropWitness=false,seedWitness=false,seedSlot,seedCount,replanted=0;
  const progress=()=>{if(cropWitness && seedWitness) replanted=1;};
  const evidence=()=>({changed,replanted});
  const live=()=>{
    if(error) throw error;
    if(now()>=options.expiresAt) throw new PortError('deadline','harvest deadline expired');
    if(bot.health<=0 || bot.interrupt_code || bot.currentWindow) throw new PortError('body_gone','harvest actor unavailable');
    if(replant && (bot.inventory.slots.slice(0,5).some(Boolean) || bot.inventory.slots[45])) throw new PortError('unsupported','replant grid/offhand changed');
    if(bot.vehicle || bot.entity.elytraFlying || bot.usingHeldItem || !['x','y','z'].every(k=>Number.isFinite(bot.entity.position[k])) || distance(origin,bot.entity.position)>.05) throw new PortError('out_of_reach','harvest requires stationary grounded actor');
  };
  const allowed=p=>{live();const permitted=(planting && options.validatePlant ? options.validatePlant : options.validateEffect)({...p});live();if(permitted!==true) throw new PortError('not_in_claim','harvest policy revoked');};
  const actorAllowed=p=>{
    const at={x:p.x,y:p.y,z:p.z};
    for(let x=Math.floor(Math.min(origin.x,at.x)-.3);x<=Math.floor(Math.max(origin.x,at.x)+.3);x++)
      for(let y=Math.floor(Math.min(origin.y,at.y))-1;y<=Math.floor(Math.max(origin.y,at.y)+1.8);y++)
        for(let z=Math.floor(Math.min(origin.z,at.z)-.3);z<=Math.floor(Math.max(origin.z,at.z)+.3);z++)allowed({x,y,z});
    if(!same(at,p))throw new PortError('target_changed','harvest actor changed during policy');
  };
  const native=()=>{
    actorAllowed(bot.entity.position);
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
  const plantCheck=()=>{
    allowed(target);allowed({...target,y:target.y-1});
    const soil=new origin.constructor(target.x,target.y-1,target.z);
    const seen=inspect(target),below=inspect(soil);live();
    // A recessed farmland center can be hidden by the neighboring full block
    // while its planting face is plainly visible. The native top-face ray below,
    // not a center-of-soil ray, witnesses the actual interaction surface.
    if(!seen?.visible || !below || seen.distance>4 || below.distance>4 || seen.eyeDistance>4.5 || seen.overlaps) throw new PortError('out_of_reach','replant requires visible reachable farmland');
    allowed(target);allowed(soil);
    if(nearOthers(bot,soil.clone(),4)) throw new PortError('not_in_claim','replant near foreign build');
    actorAllowed(bot.entity.position);live();
    const b=bot.blockAt(new origin.constructor(target.x,target.y,target.z)),floor=bot.blockAt(soil);
    if(floor?.name!=='farmland' || floor.stateId!==floorId || (!cropWitness?!air(b?.name):b?.name!==args.crop)) throw new PortError('target_changed','replant cell changed');
    const eye=bot.entity.position.offset(0,1.62,0),delta=soil.offset(.5,1,.5).minus(eye),d=delta.norm();
    const hit=d?bot.world.raycast(eye,delta.scaled(1/d),d):null;
    if(distance(bot.entity.position,soil)>4 || d>4.5 || (hit && !same(hit.position,soil))) throw new PortError('out_of_reach','replant soil occluded');
    live();
  };
  const check=()=>{
    if(planting) return plantCheck();
    allowed(target);allowed({...target,y:target.y-1});
    const seen=inspect(target);live();
    if(!seen?.visible || seen.distance>4 || seen.eyeDistance>4.5) throw new PortError('out_of_reach','harvest requires ordinary visible crop');
    allowed(target);allowed({...target,y:target.y-1});native();live();
  };
  const gate={check,fail:e=>{error??=e;},prediction:()=>!error,
    project(previous,next){projection={previous:previous.clone(),next:next.clone()};},
    sent(name,p){if(['position','position_look'].includes(name)){lastSent=new origin.constructor(p.x,p.y,p.z);projection=null;}},
    rollback(){if(projection && distance(bot.entity.position,projection.next)<1e-8){bot.entity.position=lastSent.clone();projection=null;}else if(distance(bot.entity.position,lastSent)>1e-8)unreconciled=true;},
    motion(p){live();const at={x:p.x,y:p.y,z:p.z};if(!['x','y','z'].every(k=>Number.isFinite(at[k])) || distance(at,origin)>.05) throw new PortError('out_of_reach','harvest cannot move');actorAllowed(p);if(!same(at,p)) throw new PortError('target_changed','motion changed during policy');live();},
    dig(b){check();if(planting || !same(b?.position,target) || b.stateId!==stateId) throw new PortError('target_changed','unexpected harvest dig');},
    send(p){const at={...p.location},status=p.status;check();if(planting || bot.heldItem || bot.inventory.slots[45] || bot.usingHeldItem) throw new PortError('unsupported','harvest requires empty hand');if(!same(at,target) || !same(p.location,at) || p.status!==status || ![0,2].includes(status) || (submitted && status===0) || (nativeAir && status===0)) throw new PortError('unsupported','unexpected harvest packet');submitted=true;}
  };
  if(replant) Object.assign(gate,{
    barehandEquip(block){check();if(planting || !same(block?.position,target) || bot.heldItem || bot.inventory.items().some(s=>!safeSeed(s)) || block.canHarvest?.(null)!==true)throw new PortError('unsupported','replant dig requires harvestable empty hand');},
    selectionWrites:0,
    select(slot){check();
      if(planting && replanted && slot===emptySlot && !bot.inventory.slots[36+slot]) return;
      if(!planting || sowSent || slot!==seedStack.slot-36 || !safeSeed(bot.inventory.slots[36+slot])) throw new PortError('unsupported','replant selects carried hotbar seed only');
    },
    place(block,face){check();if(!planting || sowSent || !same(block?.position,{...target,y:target.y-1}) || block.stateId!==floorId || !same(face,{x:0,y:1,z:0}) || !safeSeed(bot.heldItem)) throw new PortError('unsupported','unexpected replant input');},
    sendPlace(p){
      const location={...p.location},direction=p.direction,hand=p.hand;
      check();
      if(!planting || sowSent || !same(location,{...target,y:target.y-1}) || !same(location,p.location) || direction!==1 || p.direction!==direction || hand!==0 || p.hand!==hand || !safeSeed(bot.heldItem) || bot.heldItem.slot!==seedStack.slot || bot.quickBarSlot!==seedStack.slot-36) throw new PortError('unsupported','unexpected replant packet');
      seedSlot=bot.heldItem.slot;seedCount=bot.heldItem.count;sowSent=true;
    }
  });
  const onBlock=p=>{
    const name=bot.registry.blocksByStateId[p.type]?.name;
    if(submitted && !nativeAir && same(p.location,target) && air(name)) {nativeAir=true;changed++;}
    else if(nativeAir && same(p.location,target) && !air(name)) {
      const planted=bot.blockAt(new origin.constructor(target.x,target.y,target.z));
      if(sowSent && name===args.crop && planted?.stateId===p.type && Number(planted.getProperties?.().age)===0) {cropWitness=true;progress();}
      else error??=new PortError('target_changed','harvest cell replaced');
    }
    if(target && same(p.location,{...target,y:target.y-1}) && !(sowSent && p.type===floorId)) error??=new PortError('target_changed','harvest soil replaced');
  };
  const inventory=p=>{
    if(!sowSent || p.windowId!==0) return;
    const item=Array.isArray(p.items)?p.items[seedSlot]:p.slot===seedSlot?p.item:undefined;
    if(!Array.isArray(p.items) && p.slot!==seedSlot) return;
    const count=item?.itemCount??0;
    const name=item?.itemId!=null?bot.registry.items[item.itemId]?.name:null;
    seedWitness=count===seedCount-1 && (count===0 || name===seed);progress();
  };
  const playerInventory=p=>{if(p.slotId>=0 && p.slotId<=8) inventory({windowId:0,slot:p.slotId+36,item:p.contents});};
  // No transfer authority: vanilla crop drops are allowed to enter inventory, but
  // equipping from another slot or emptying the hand is never silently delegated.
  if(!bot.entity.onGround) return {receipt:{status:'rejected',code:'out_of_reach',cleanup:'released'},evidence:evidence()};
  if(!harvestLoadoutAllowed(bot,args,survivalProfiles)) return {receipt:{status:'rejected',code:'unsupported',cleanup:'released'},evidence:evidence()};
  kernel.harvestExecution=gate;const unwatch=watchNativeBlocks(bot,onBlock);
  bot._client.on('set_slot',inventory);bot._client.on('window_items',inventory);bot._client.on('set_player_inventory',playerInventory);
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
      if(bot.heldItem || bot.inventory.items().some(s=>!replant || !safeSeed(s))) break;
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
      if(replant) {
        // One already-reached crop per replant call. Never transfer a seed or
        // silently empty a passively filled hand to enable another dig.
        planting=true;check();
        if(bot.heldItem || bot.inventory.slots[45] || bot.inventory.slots.slice(0,5).some(Boolean) || !safeSeed(bot.inventory.slots[seedStack.slot])) throw new PortError('unsupported','replant seed/empty hand changed');
        bot.setQuickBarSlot(seedStack.slot-36);check();
        const soil=new origin.constructor(target.x,target.y-1,target.z);
        // Await the entire real native promise, including its own bounded block
        // update timeout. Never race it and release a live placement continuation.
        await bot.placeBlock(bot.blockAt(soil),new origin.constructor(0,1,0));
        check();
        const end=Math.min(options.expiresAt,now()+750);
        while(!replanted && now()<end) {check();await poll();}
        check();
        if(!replanted) return {receipt:{status:'failed',code:'interrupted',cleanup:'released'},evidence:evidence()};
        if(!bot.inventory.slots[36+emptySlot]) {bot.setQuickBarSlot(emptySlot);check();}
        break;
      }
    }
    return {receipt:{status:changed?'done':'failed',code:changed?'harvested':'none_found',cleanup:'released'},evidence:evidence()};
  } catch(e) {

    if(e.code==='cleanup_failed') throw e;
    return {receipt:{status:e.code==='deadline'?'timed_out':['not_in_claim','unsupported','target_changed','out_of_reach'].includes(e.code)?'rejected':'failed',code:e.code??'interrupted',cleanup:'released'},evidence:evidence()};
  } finally {
    unwatch();bot._client.off('set_slot',inventory);bot._client.off('window_items',inventory);bot._client.off('set_player_inventory',playerInventory);
    gate.rollback();
    bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
    const uncertainPrediction=submitted && !nativeAir && target && air(bot.blockAt(new origin.constructor(target.x,target.y,target.z))?.name);
    // A settled (or timed-out) place promise is not a server rejection. Once
    // sent, both authoritative effects must reconcile before actor reuse, even
    // when the local cell still appears to be air and no prediction was made.
    const uncertainPlant=sowSent && !(cropWitness && seedWitness);
    if(!released || port.quarantined || unreconciled || uncertainPrediction || uncertainPlant || error?.code==='cleanup_failed') {
      kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled harvest executor');};
      kernel.harvestExecution={check:deny,motion:deny,dig:deny,send:deny,place:deny,sendPlace:deny,select:deny,barehandEquip:deny,prediction:()=>false,fail:()=>{}};
      throw new PortError('cleanup_failed',uncertainPlant?'unconfirmed native replant outcome':uncertainPrediction?'unconfirmed native harvest prediction':'unreconciled harvest executor');
    } else kernel.harvestExecution=null;
  }
}
