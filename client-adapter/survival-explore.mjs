// Bounded surface legs compose the pinned gentle goto, not upstream's broader outing.
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { PortError } from './task-port.mjs';
const movement = new Set(['position', 'position_look', 'look', 'flying']);
const effects = new Set(['block_place', 'use_item', 'use_entity', 'window_click', 'craft_recipe_request', 'held_item_slot', 'set_creative_slot']);
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const pause = () => new Promise(r=>setTimeout(r,20));

export function installExploreFence(bot,kernel) {
  if (kernel.exploreFence) return;
  if(typeof bot.physics?.simulatePlayer!=='function') throw new PortError('unsupported','native physics projection gate required');
  kernel.exploreFence = true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args) {
    const state=simulate.apply(this,args), apply=state.apply;
    state.apply=function(target) {
      const gate=kernel.exploreExecution;
      if(target===bot && gate) {
        try { gate.check(state.pos); gate.project(bot.entity.position,state.pos); }
        catch(error) { gate.fail(error); gate.rollback?.(); bot.entity.velocity?.set(0,0,0); return; }
      }
      return apply.call(this,target);
    };
    return state;
  };
  const write = bot._client.write;
  bot._client.write = function(name,packet) {
    const gate = kernel.exploreExecution;
    // Releasing held use is cleanup, never added exploration authority.
    if(name==='block_dig' && packet.status===5) return write.call(this,name,packet);
    if (gate && (movement.has(name) || effects.has(name) || name === 'block_dig')) {
      // Physics writes from a timer: never throw into Mineflayer's timer. Deny
      // the packet and retain the error for the task's synchronous validation.
      try {
        if (effects.has(name) || (name==='block_dig' && packet.status!==5)) throw new PortError('unsupported','explore has no mutation authority');
        gate.check(['position','position_look'].includes(name) ? packet : bot.entity.position);
      } catch(error) { gate.fail(error); gate.rollback?.(); return; }
    }
    const answer=write.call(this,name,packet);
    if(gate && movement.has(name)) gate.sent?.(name);
    return answer;
  };
}

export async function runNativeExplore({bot,kernel,port,id,args,options,observe,
  now=()=>performance.now(),poll=pause,reach}) {
  if (!Number.isFinite(options.expiresAt) || typeof options.validateEffect!=='function') throw new PortError('unsupported','finite native policy required');
  if (kernel.exploreExecution) throw new PortError('busy','explore owns actor');
  const origin = bot.entity.position.clone(), radius = args.distance ?? 32;
  const end = Math.min(options.expiresAt, now()+args.seconds*1000);
  let error, released=true, sent=false, projection, unreconciled=false, innerCancelled=false;
  let lastSent=origin.clone();
  const live = (includeOuting=true) => {
    if(error && (includeOuting || error.code!=='outing_elapsed')) throw error;
    if(now()>=options.expiresAt) throw new PortError('deadline','outer explore deadline exhausted');
    if(bot.usingHeldItem || bot.vehicle || bot.entity.elytraFlying) throw new PortError('unsupported','surface walking requires idle unmounted actor');
    if(bot.health<=0 || (bot.interrupt_code && !innerCancelled) || bot.currentWindow) throw new PortError('body_gone','explore actor unavailable');
    if(includeOuting && now()>=end) throw new PortError('outing_elapsed','explore duration exhausted');
  };
  const policyResult = (permitted,note) => {
    // Outer deadline/Stop wins, but normal inner exhaustion must not mask denial.
    live(false);
    if(permitted!==true) throw new PortError('not_in_claim',note);
    live();
  };
  const gate = {
    cancel(reason) {
      // The task port may cancel its inner leg before any physics/validation
      // callback sees expiry. Its resulting native interrupt flag is not a lost
      // body. Only this authenticated port deadline inside the outer budget can
      // be classified as normal outing exhaustion; Stop/protection stay distinct.
      if(reason==='deadline' && end<options.expiresAt && now()>=end && now()<options.expiresAt)innerCancelled=true;
    },
    fail(e) { error ??= e; },
    project(previous,next) { projection={previous:previous.clone(),next:next.clone()}; },
    sent(name) { if(['position','position_look'].includes(name)) { lastSent=bot.entity.position.clone(); projection=null; } },
    rollback() {
      // Discard only this tick's unsent local physics prediction. Never rewrite
      // an inbound server teleport or turn this bookkeeping into wire evidence.
      if(projection && distance(bot.entity.position,projection.next)<1e-8) {
        bot.entity.position=lastSent.clone(); bot.entity.velocity?.set(0,0,0);
        projection=null;
      } else if(distance(bot.entity.position,lastSent)>.001) unreconciled=true;
    },
    check(p=bot.entity.position) {
      const requested={x:p.x,y:p.y,z:p.z};
      try {
      live();
      if(!['x','y','z'].every(k=>Number.isFinite(p[k])) || distance(origin,p)>radius || distance(bot.entity.position,p)>1.5) throw new PortError('out_of_reach','explore movement exceeds bounded outing');
      // Authorize every cell occupied by the player's AABB and its support,
      // BEFORE a native movement packet. No claim gaps at corners or jumps.
      const cells=[];
      const q=lastSent;
      if(distance(q,p)>1.5) throw new PortError('out_of_reach','unconfirmed movement exceeds one native step');
      // Native collision motion is axis-ordered, not necessarily a straight
      // segment. A conservative swept AABB covers diagonal corner crossings.
      for(let x=Math.floor(Math.min(p.x,q.x)-.3);x<=Math.floor(Math.max(p.x,q.x)+.3);x++)
        for(let y=Math.floor(Math.min(p.y,q.y))-1;y<=Math.floor(Math.max(p.y,q.y)+1.8);y++)
          for(let z=Math.floor(Math.min(p.z,q.z)-.3);z<=Math.floor(Math.max(p.z,q.z)+.3);z++) cells.push({x,y,z});
      const permitted=options.validateEffect(cells);
      policyResult(permitted,'explore policy revoked');
      reach?.check();
      live();
      if(!['x','y','z'].every(k=>p[k]===requested[k])) throw new PortError('target_changed','movement changed during policy');
      } catch(e) {error??=e;throw e;}
    },
  };
  const witness = () => {
    gate.check();
    const o=observe();
    live();
    if(!o.connected || o.own?.dead) throw new PortError('body_gone','explore observation unavailable');
    const match = n => (typeof n==='string' && (n.includes(':')?n:`minecraft:${n}`));
    // The pinned observer treats entities within three blocks as visible even
    // through walls. Observation is a candidate source, not a native LOS witness.
    const blocks = args.block && [...(o.near??[]),...(o.view??[])].some(b=>match(b.name)===args.block);
    const entities = args.entity ? (o.entities??[]).filter(e=>e.visible===true && e.loaded!==false && match(e.isPlayer?'player':e.name)===args.entity) : [];
    gate.check(); // Finish caller callbacks before final native identity/LOS reads.
    return !!blocks || entities.some(v=>{
      const e=bot.entities?.[v.id];
      if(!e || e.id===bot.entity.id || (v.isPlayer ? e.type!=='player' : e.name!==v.name) ||
        !e.position || !['x','y','z'].every(k=>Number.isFinite(e.position[k])) ||
        !Number.isFinite(e.height) || e.height<=0 || e.height>6 || typeof bot.world?.raycast!=='function') return false;
      const eye=bot.entity.position.offset(0,1.62,0), center=e.position.offset(0,Math.min(e.height,.9),0);
      const delta=center.minus(eye), d=delta.norm();
      return d<=64 && !!bot.blockAt(eye) && !!bot.blockAt(center) && (d===0 || !bot.world.raycast(eye,delta.scaled(1/d),d));
    });
  };
  const receipt = (status,code) => ({status,code,cleanup:'released'});
  const progressed=()=>sent && distance(origin,lastSent)>=.1 && distance(bot.entity.position,lastSent)<=.05;
  kernel.exploreExecution=gate;
  try {
    if(reach) {
      gate.check();
      if(!reach.arrived()) {
        released=false;
        const r=await port.run(randomUUID(),'mc.goto',{...reach.target,r:2},options);
        released=r.cleanup==='released';
        if(!released || port.quarantined) throw new PortError('cleanup_failed','reach leg not released');
        if(now()>=options.expiresAt) throw new PortError('deadline','reach deadline expired');
        if(r.status!=='done' && ['protection_refused','not_in_claim','stopped','disconnected','body_gone','killed'].includes(r.code)) return {receipt:r};
        if(error) throw error; // Preserve the gate's cause behind port target_gone.
        if(r.status!=='done') return {receipt:r};
        live();
        const settle=Math.min(options.expiresAt,now()+750);
        while(!reach.arrived() && now()<settle) {gate.check();await poll();}
      }
      gate.check();
      if(!reach.arrived()) throw new PortError('out_of_reach','native goto did not reach grounded target');
      return {receipt:receipt('done')};
    }
    if(witness()) return {receipt:receipt('done'),evidence:{pos:bot.entity.position.clone(),found:true}};
    const [dx,dz] = {north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]}[args.dir??'north'];
    for(let n=4;n<=radius;n=Math.min(radius,n+4)) {
      gate.check();
      const target={x:Math.floor(origin.x)+dx*n,y:Math.floor(origin.y),z:Math.floor(origin.z)+dz*n,r:1};
      const permitted=options.validateEffect([target]);
      policyResult(permitted,'explore waypoint not authorized');
      gate.check();
      released=false; sent=true;
      const r=await port.run(randomUUID(),'mc.goto',target,{...options,expiresAt:end});
      released=r.cleanup==='released';
      if(!released || port.quarantined) throw new PortError('cleanup_failed','explore leg not released');
      if(now()>=options.expiresAt) throw new PortError('deadline','outer deadline expired');
      if(error && error.code!=='outing_elapsed') throw error;
      const exhausted=now()>=end;
      // Explicit protection/cancellation wins over a newly visible witness and
      // over normal inner duration exhaustion. Only our own duration stop aliases.
      if(r.status!=='done' && !(exhausted && ((r.status==='timed_out' && r.code==='deadline') || (r.status==='cancelled' && r.code==='target_gone' && error?.code==='outing_elapsed')))) return {receipt:r};
      if(exhausted) break;
      const found=witness();
      if(found) return {receipt:receipt('done'),evidence:{pos:bot.entity.position.clone(),found:true}};
      if(distance(bot.entity.position,{...target,x:target.x+.5,z:target.z+.5})>2) return {receipt:receipt('failed','stuck')};
      if(n===radius) break;
      await poll();
    }
    if(args.block || args.entity) return {receipt:receipt('failed','none_found')};
    if(!progressed()) return {receipt:receipt('failed','stuck')};
    return {receipt:receipt('done'),evidence:{pos:bot.entity.position.clone(),found:false}};
  } catch(e) {
    if(e.code!=='outing_elapsed' || now()>=options.expiresAt) throw e;
    if(args.block || args.entity) return {receipt:receipt('failed','none_found')};
    return progressed() ? {receipt:receipt('done'),evidence:{pos:bot.entity.position.clone(),found:false}} : {receipt:receipt('failed','stuck')};
  } finally {
    if(released && !port.quarantined) {
      // clearControlStates alone does not clear Mineflayer's deferred jump.
      bot.jumpQueued=false; bot.jumpTicks=0; bot.entity.velocity?.set(0,0,0);
    }
    if(port.quarantined || !released || unreconciled) {
      kernel.fenced=true;
      const deny=()=>{throw new PortError('cleanup_failed','unreconciled explore executor');};
      kernel.exploreExecution={check:deny,fail:()=>{}};
      if(unreconciled) throw new PortError('cleanup_failed','unsubmitted physics projection not reconciled');
    } else kernel.exploreExecution=null;
  }
}
