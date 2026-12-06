// Stationary bare-hand combat composes pinned single-hit acts, never PVP pursuit.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { PortError } from './task-port.mjs';
import { runNativeExplore } from './survival-explore.mjs';
const pause = () => new Promise(r => setTimeout(r, 20));
const distance = (a,b) => Math.hypot(...['x','y','z'].map(k=>a[k]-b[k]));
const mutations = new Set(['block_place','use_item','window_click','craft_recipe_request','held_item_slot']);
const movement = new Set(['position','position_look','look','flying']);

export function installAttackFence(bot,kernel) {
  if(kernel.attackFence) return;
  if(typeof bot.physics?.simulatePlayer!=='function') throw new PortError('unsupported','native physics gate required');
  kernel.attackFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args) {
    const state=simulate.apply(this,args),apply=state.apply;
    state.apply=function(target) {
      const gate=kernel.attackExecution;
      if(target===bot && gate) {
        try { gate.motion(state.pos); gate.project?.(bot.entity.position,state.pos); } catch(e) { gate.fail(e); gate.rollback?.(); bot.entity.velocity?.set(0,0,0); return; }
      }
      return apply.call(this,target);
    };
    return state;
  };
  const equip=bot.equip;
  bot.equip=function(...args) {
    if(kernel.attackExecution) return Promise.reject(new PortError('unsupported','combat cannot transfer equipment'));
    return equip.apply(this,args);
  };
  for(const key of ['goto','setGoal']) {
    const original=bot.pathfinder[key];
    bot.pathfinder[key]=function(...args) {
      if(kernel.attackExecution && args[0]!=null) throw new PortError('unsupported','combat cannot pursue');
      return original.apply(this,args);
    };
  }
  const control=bot.setControlState;
  bot.setControlState=function(key,value) {
    if(kernel.attackExecution && value) throw new PortError('unsupported','combat cannot move');
    return control.call(this,key,value);
  };
  const attack=bot.attack;
  bot.attack=function(entity,...args) { kernel.attackExecution?.target(entity); return attack.call(this,entity,...args); };
  const pvp=bot.pvp.attack;
  bot.pvp.attack=function(...args) {
    if(kernel.attackExecution) throw new PortError('unsupported','combat cannot start PVP pursuit');
    return pvp.apply(this,args);
  };
  const write=bot._client.write;
  bot._client.write=function(name,packet) {
    const gate=kernel.attackExecution;
    if(!gate || (name==='block_dig' && packet.status===5)) return write.call(this,name,packet);
    if(movement.has(name)) {
      // Native physics timer writes must not throw into the process.
      try { gate.motion(['position','position_look'].includes(name)?packet:bot.entity.position); }
      catch(e) { gate.fail(e); gate.rollback?.(); return; }
    } else if(name==='use_entity') gate.send(packet);
    else if(mutations.has(name) || name==='block_dig') throw new PortError('unsupported','combat has no block/inventory authority');
    const result=write.call(this,name,packet);gate.sent?.(name,packet);return result;
  };
}

export async function runNativeAttack({bot,kernel,port,args,options,observe,isHostileTarget,survivalProfiles=[],
  now=()=>performance.now(),poll=pause}) {
  if(typeof isHostileTarget!=='function' || typeof options.validateEffect!=='function' || !Number.isFinite(options.expiresAt)) throw new PortError('unsupported','native hostile classifier and finite policy required');
  if(kernel.attackExecution) throw new PortError('busy','combat owns actor');
  const rejected=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
  const mob=args.mob.replace(/^minecraft:/,'');
  if(!args.mob.startsWith('minecraft:') || bot.registry.entitiesByName[mob]?.type!=='hostile' || !isHostileTarget({name:mob,type:'hostile'})) return rejected('unsupported');
  const mobile=survivalProfiles.includes('attack-mobile-v2');
  if(mobile && typeof options.validateMovement!=='function') return rejected('unsupported');
  const outing=bot.entity.position.clone();
  let origin=outing.clone(),walking=false,legs=0,hits=0;
  let projection,unreconciled=false,lastSent=origin.clone();
  const bare=()=>!bot.heldItem && !bot.usingHeldItem && !bot.inventory.slots[45] &&
    !bot.inventory.items().some(s=>/sword|axe|shovel/.test(s.name));
  if(!bare() || bot.currentWindow || bot.inventory.slots.slice(1,5).some(Boolean) || bot.vehicle || bot.entity.elytraFlying || !bot.entity.onGround) return rejected('unsupported');
  let error,released=true,submitted=false,damaged=false,dead=false,lastOwnDamage=false,target;
  const live=()=>{
    if(error) throw error;
    if(now()>=options.expiresAt) throw new PortError('deadline','combat deadline expired');
    if(bot.health<=0 || bot.interrupt_code || bot.currentWindow) throw new PortError('body_gone','combat actor unavailable');
    if(!bare() || bot.vehicle || bot.entity.elytraFlying) throw new PortError('unsupported','combat equipment or pose changed');
    if(!['x','y','z'].every(k=>Number.isFinite(bot.entity.position[k])) || distance(bot.entity.position,outing)>(mobile?16:.05) || (!walking && distance(bot.entity.position,origin)>.05)) throw new PortError('out_of_reach','combat actor moved outside admitted leg');
  };
  const allowed=p=>{live();const permitted=options.validateEffect({...p});live();if(permitted!==true) throw new PortError('not_in_claim','combat policy revoked');};
  const actorAllowed=p=>{
    const at={x:p.x,y:p.y,z:p.z};
    for(let x=Math.floor(Math.min(origin.x,at.x)-.3);x<=Math.floor(Math.max(origin.x,at.x)+.3);x++)
      for(let y=Math.floor(Math.min(origin.y,at.y))-1;y<=Math.floor(Math.max(origin.y,at.y)+1.8);y++)
        for(let z=Math.floor(Math.min(origin.z,at.z)-.3);z<=Math.floor(Math.max(origin.z,at.z)+.3);z++)allowed({x,y,z});
    if(!['x','y','z'].every(k=>p[k]===at[k]))throw new PortError('target_changed','combat actor changed during policy');
  };
  const visible=e=>{
    const o=observe();live();
    return o.connected===true && !o.own?.dead && (o.entities??[]).some(v=>v.id===e.id && v.visible===true && v.loaded!==false && v.name===mob && !v.isPlayer);
  };
  const safe=e=>{
    if(!e || e!==target || e.name!==mob || !e.position || !['x','y','z'].every(k=>Number.isFinite(e.position[k]) && Math.abs(e.position[k])<=30000000) || !Number.isFinite(e.width) || e.width<=0 || e.width>4 || !Number.isFinite(e.height) || e.height<=0 || e.height>6 || e.id===bot.entity.id || e.type!=='hostile' || !isHostileTarget(e) || e.vehicle != null || e.leashHolder != null || e.leashed===true) throw new PortError('target_changed','combat target no longer safe');
    const keys=bot.registry.entitiesByName[e.name]?.metadataKeys;
    const named=keys?.indexOf('custom_name');
    if(!keys || named<0 || (e.metadata?.[named]!=null && e.metadata[named]!==false && e.metadata[named]?.present!==false)) throw new PortError('target_changed','named combat target');
  };
  const nativeTarget=e=>{
    safe(e);
    if(dead && damaged) return;
    if(bot.entities[e.id]!==e || distance(bot.entity.position,e.position)>2.75) throw new PortError('out_of_reach','combat target moved or unloaded');
    const eye=bot.entity.position.offset(0,1.62,0),center=e.position.offset(0,Math.min(e.height??1,.9),0);
    const delta=center.minus(eye),d=delta.norm();
    if(!bot.blockAt(eye) || !bot.blockAt(center) || (d>0 && bot.world.raycast(eye,delta.scaled(1/d),d))) throw new PortError('out_of_reach','combat target occluded');
  };
  const check=(e=target)=>{
    live();safe(e);allowed(e.position);allowed(bot.entity.position);
    if(!dead || !damaged) {
      if(bot.entities[e.id]!==e || distance(bot.entity.position,e.position)>2.75 || !visible(e)) throw new PortError('out_of_reach','combat target must remain visible and within reach');
    }
    // Observation and policy callbacks can replace/name the target or re-enter Stop.
    live();nativeTarget(e);
    const at=e.position.clone(),actor=bot.entity.position.clone(),width=e.width,height=e.height;
    for(const [p,width,height] of [[at,e.width??.6,e.height??2],[actor,.6,1.8]])
      for(let x=Math.floor(p.x-width/2);x<=Math.floor(p.x+width/2);x++)
        for(let y=Math.floor(p.y);y<=Math.floor(p.y+height);y++)
          for(let z=Math.floor(p.z-width/2);z<=Math.floor(p.z+width/2);z++) allowed({x,y,z});
    // No caller callback follows this final synchronous identity/reach/LOS fence.
    actorAllowed(bot.entity.position);live();nativeTarget(e);
    if(e.width!==width || e.height!==height || distance(at,e.position)>1e-8 || distance(actor,bot.entity.position)>1e-8) throw new PortError('target_changed','combat target changed during policy');
  };
  const candidates=Object.values(bot.entities).filter(e=>e.name===mob).sort((a,b)=>distance(origin,a.position)-distance(origin,b.position));
  for(const e of candidates) {
    // No claim-derived target read before authority; discovery itself is ordinary perception.
    allowed(e.position);
    target=e;
    try {safe(e);if(distance(origin,e.position)<=(mobile?16:2.75) && visible(e)) break;} catch(e) {if(!['target_changed'].includes(e.code)) throw e;}
    target=null;
  }
  if(!target) return rejected('none_found');
  const gate={check,fail:e=>{error??=e;},
    project(previous,next){projection={previous:previous.clone(),next:next.clone()};},
    sent(name,p){if(['position','position_look'].includes(name)){lastSent=new origin.constructor(p.x,p.y,p.z);projection=null;}},
    rollback(){if(projection && distance(bot.entity.position,projection.next)<1e-8){bot.entity.position=lastSent.clone();projection=null;}else if(distance(bot.entity.position,lastSent)>1e-8)unreconciled=true;},
    motion(p){live();if(!['x','y','z'].every(k=>Number.isFinite(p[k])) || distance(p,origin)>.05) throw new PortError('out_of_reach','combat cannot move');const at={x:p.x,y:p.y,z:p.z};actorAllowed(p);if(!['x','y','z'].every(k=>p[k]===at[k])) throw new PortError('target_changed','combat motion changed during policy');live();},
    target(e){check(e);},send(p){check();if(p.mouse!==1 || p.target!==target.id) throw new PortError('unsupported','unexpected combat packet');submitted=true;}};
  // Damage source entity IDs are encoded as ID+1 (zero denotes no entity).
  const damage=p=>{
    if(!submitted || p.entityId!==target.id || bot.entities[target.id]!==target) return;
    lastOwnDamage=p.sourceCauseId===bot.entity.id+1 && p.sourceDirectId===bot.entity.id+1;
    damaged ||= lastOwnDamage;
  };
  const death=p=>{if(submitted && p.entityId===target.id && bot.entities[target.id]===target && p.entityStatus===3 && lastOwnDamage) dead=true;};
  const approachCheck=()=>{
    live();safe(target);
    allowed(target.position);allowed(bot.entity.position);
    if(!visible(target)) throw new PortError('out_of_reach','combat lost ordinary visibility');
    const at=target.position.clone(),width=target.width,height=target.height;
    for(let x=Math.floor(at.x-width/2);x<=Math.floor(at.x+width/2);x++)
      for(let y=Math.floor(at.y);y<=Math.floor(at.y+height);y++)
        for(let z=Math.floor(at.z-width/2);z<=Math.floor(at.z+width/2);z++) allowed({x,y,z});
    // No callback after this final native identity, metadata and LOS check.
    live();safe(target);
    if(bot.entities[target.id]!==target || distance(outing,target.position)>16 || distance(at,target.position)>1e-8 || width!==target.width || height!==target.height) throw new PortError('target_changed','mobile target changed during policy');
    const eye=bot.entity.position.offset(0,1.62,0),center=target.position.offset(0,Math.min(target.height,.9),0),delta=center.minus(eye),d=delta.norm();
    if(!bot.blockAt(eye)||!bot.blockAt(center)||(d>0&&bot.world.raycast(eye,delta.scaled(1/d),d)))throw new PortError('out_of_reach','mobile target occluded');
  };
  kernel.attackExecution=mobile?null:gate;
  bot._client.on('damage_event',damage);bot._client.on('entity_status',death);
  try {
    for(;;) {
      if(mobile) {
        // Each goto has a fixed perceived waypoint. Never start PVP pursuit or
        // silently substitute a closer entity. Eight legs bound knockback chase.
        if(kernel.attackExecution===gate){gate.rollback();if(unreconciled)throw new PortError('cleanup_failed','unreconciled combat prediction');}
        kernel.attackExecution=null;walking=true;
        approachCheck();
        if(distance(bot.entity.position,target.position)>2.75) {
          if(++legs>8) return {receipt:{status:'failed',code:'out_of_reach',cleanup:'released'}};
          const navigation=await runNativeExplore({bot,kernel,port,args:{distance:16,seconds:60},options:{...options,validateEffect:options.validateMovement},observe,now,poll,
            reach:{target:{x:Math.floor(target.position.x),y:Math.floor(target.position.y),z:Math.floor(target.position.z)},check:approachCheck,
              arrived:()=>{approachCheck();return bot.entity.onGround===true&&distance(bot.entity.position,target.position)<=2.75;}}});
          if(navigation.receipt.status!=='done') return navigation;
        }
        if(!bot.entity.onGround)throw new PortError('out_of_reach','mobile combat requires grounded attack');
        origin=bot.entity.position.clone();lastSent=origin.clone();projection=null;walking=false;kernel.attackExecution=gate;
      }
      check();
      if(mobile && ++hits>32) return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
      damaged=false;lastOwnDamage=false;submitted=false;
      released=false;
      const receipt=await port.run(randomUUID(),'mc.attack',{mob,kill:false},options);
      released=receipt.cleanup==='released';
      if(!released || port.quarantined) throw new PortError('cleanup_failed','combat act not released');
      if(mobile && !dead) approachCheck(); else check();
      if(receipt.status!=='done') return {receipt};
      const until=Math.min(options.expiresAt,now()+750);
      do {
        if(mobile && !dead) approachCheck(); else check();
        if(damaged && (args.kill===false || dead)) return {receipt,evidence:{mob:args.mob,killed:dead}};
        await poll();
      } while(now()<until);
      if(!damaged) return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
      if(!bot.entities[target.id]) return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
    }
  } finally {
    bot._client.off('damage_event',damage);bot._client.off('entity_status',death);
    if(kernel.attackExecution===gate)gate.rollback();
    bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
    if(!released || port.quarantined || unreconciled) {
      kernel.fenced=true;
      const deny=()=>{throw new PortError('cleanup_failed','unreconciled combat executor');};
      kernel.attackExecution={check:deny,motion:deny,send:deny,target:deny,fail:()=>{}};
      if(unreconciled)throw new PortError('cleanup_failed','unreconciled combat prediction');
    } else kernel.attackExecution=null;
  }
}
