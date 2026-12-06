import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createTaskPort, PortError } from './task-port.mjs';
import { attachGuard } from './guard.mjs';
import { installCancellableOpen } from './container-open.mjs';
import { withContinuousFollow } from './composite-body.mjs';
import { componentData, supportedComponents } from './components.mjs';

// One pinned body/toolkit per Minecraft actor: createBody decorates bot methods.
// Re-wrapping on every wire reconnect leaks wrappers and stale scheduler contexts.
const kernels = new WeakMap();

// Each bridge owns a fresh wire-session port/cache over one released player body.
export async function createBodyBridge(bot, upstream, observationContext, { sessionId = randomUUID(), log = console, protection = null } = {}) {
  if (!bot.entity || !observationContext?.events) throw new Error('spawned bot and observation event log required');
  if (protection !== null && protection !== 'cogent-guard') throw new Error('unknown server protection integration');
  let kernel = kernels.get(bot);
  if (kernel?.fenced) throw new PortError('cleanup_failed','unreconciled native click fenced this actor');
  if (kernel?.owned) throw new Error('player body is still owned or fenced');
  if (kernel && kernel.upstream !== upstream) throw new Error('player upstream cannot change');
  if (!kernel) { kernel = { owned: true, upstream }; kernels.set(bot, kernel); }
  else kernel.owned = true; // Reserve before asynchronous toolkit attachment.
  let connected = true, sequence = 0, latest, body = kernel.body, pickupIds=null;
  const frame = () => {
    latest = { ...upstream.observe(bot, { ...observationContext, actions: body }), version: 1, sessionId, sequence: ++sequence };
    latest.connected &&= connected;
    if (latest.inventory) for (const s of latest.inventory) {
      const raw=(bot.currentWindow ?? bot.inventory).slots[s.slot];
      Object.assign(s,componentData(raw));
      s.complex=!supportedComponents(raw);
    }
    if (kernel.frame === frame) kernel.latest = latest;
    return latest;
  };
  kernel.frame = frame;
  const visibleDrop = e => {
    if(!e?.position || !bot.blockAt(e.position)) return false;
    const eye=bot.entity.position.offset(0,1.62,0), target=e.position.offset(0,.125,0);
    const delta=target.minus(eye), distance=delta.norm();
    return distance===0 || !bot.world.raycast(eye,delta.scaled(1/distance),distance);
  };
  if (!body) {
    const { pf } = await upstream.attachToolkit(bot, log);
    if (!pf) throw new Error('pinned pathfinder failed to load; straight-line fallback is not an adapter');
    frame();
    installCancellableOpen(bot,kernel);
    if (bot.pathfinder?.setMovements) {
      const setMovements=bot.pathfinder.setMovements.bind(bot.pathfinder);
      bot.pathfinder.setMovements=movements=>{
        movements.canDig=false; movements.allow1by1towers=false;
        movements.scafoldingBlocks=[]; movements.canOpenDoors=false;
        return setMovements(movements);
      };
    }
    body = kernel.body = withContinuousFollow(upstream.createBody(bot, { pf, log, now: () => performance.now(), context: () => kernel.latest }), bot, pf);
  } else frame();
  const port = createTaskPort({ body, frame, sessionId, cancelPending:reason=>{ if(kernel.cancelOpen) { kernel.cancelOpen(); if(!['protection_refused','not_in_claim'].includes(reason)) throw new Error('unconfirmed container open cancellation'); } },
    subscribeRefusal: protection === 'cogent-guard' ? (callback, act) => attachGuard(bot, callback, act) : undefined,
    validateAct(act, observation) {
    if(act.kind==='pickup' && pickupIds && Object.values(bot.entities).some(e=>e.name==='item' && (!pickupIds.has(e.id) || !visibleDrop(e)))) return false;
    if (!act.player) return true;
    // Observation names are private routing hints, never identities. Revalidate
    // the actual lookup that the upstream act uses against the linked UUID.
    const owners = (observation.entities ?? []).filter(e => e.isPlayer === true && e.isOwner === true && e.loaded === true);
    if (owners.length !== 1) return false;
    const owner = owners[0], entity = bot.players?.[act.player]?.entity;
    return owner.name === act.player && owner.id === entity?.id && typeof entity?.uuid === 'string' &&
      observationContext.isOwnerUuid?.(entity.uuid.toLowerCase()) === true;
  } });
  // Minecraft disconnects invalidate the observation immediately. No automatic
  // resubmission: the endpoint is responsible for re-announcing a new session.
  const ended = () => { connected = false; };
  bot.on('end', ended);
  return {
    port, body, observe: frame,
    inspectDrops() {
      return Object.values(bot.entities).filter(e => e.name === 'item').map(e => {
        const s = e.getDroppedItem?.();
        return s ? { id:e.id, name:s.name, count:s.count, visible:visibleDrop(e), pos:{x:e.position.x,y:e.position.y,z:e.position.z} } : null;
      }).filter(Boolean);
    },
    async runPickup(id, args, {dropIds,...options}) {
      pickupIds=new Set(dropIds);
      const collected = [];
      const initial=new Map(dropIds.map(id=>[id,bot.entities[id]?.getDroppedItem?.()]).filter(([,s])=>s).map(([id,s])=>[id,{name:s.name,count:s.count}]));
      const onCollect = p => {
        if (p.collectorEntityId !== bot.entity.id) return;
        const s = bot.entities[p.collectedEntityId]?.getDroppedItem?.();
        if (s) collected.push({id:p.collectedEntityId,item:`minecraft:${s.name}`,count:p.pickupItemCount});
      };
      const inventoryUpdates=new Map();
      const onInventory=p=>{
        if(p.windowId!==0) return;
        if(Array.isArray(p.items)) p.items.forEach((item,slot)=>inventoryUpdates.set(slot,item));
        else if(Number.isInteger(p.slot)) inventoryUpdates.set(p.slot,p.item);
      };
      bot._client.on('set_slot',onInventory);
      bot._client.on('window_items',onInventory);
      bot._client.on('collect',onCollect);
      try {
        const receipt=await port.run(id,'mc.pickup',args,options);
        // Vanilla partial pickups leave the same entity with reduced metadata
        // and send no collect animation. Retain that observed remainder delta;
        // disappearance alone is never evidence, and wire checks also require
        // the exact opposite player-inventory change.
        const settleUntil=Math.min(options.expiresAt??Infinity,performance.now()+500);
        do {
          for(const [id,before] of initial) {
            const after=bot.entities[id]?.getDroppedItem?.();
            if(!collected.some(s=>s.id===id) && after?.name===before.name && after.count>0 && after.count<before.count)
              collected.push({id,item:`minecraft:${before.name}`,count:before.count-after.count});
          }
          if(collected.length || receipt.status!=='done' || performance.now()>=settleUntil) break;
          await new Promise(resolve=>setTimeout(resolve,20));
        } while(true);

        return {receipt,collected,inventoryUpdates:[...inventoryUpdates].map(([slot,item])=>({slot,item:bot.registry?.items[item?.itemId]?.name,count:item?.itemCount??0}))};
      }
      finally { pickupIds=null; bot._client.off('collect',onCollect); bot._client.off('set_slot',onInventory); bot._client.off('window_items',onInventory); }
    },
    async runContainer(id, op, args, {validateWindow,...options}) {
      // Evidence comes from the real opened window, never console/stash memory.
      let window;
      const opened = w => { window = w; };
      bot.on('windowOpen', opened);
      kernel.validateWindow=validateWindow;
      try {
        const receipt = await port.run(id,op,args,options);
        if(kernel.fenced) throw new PortError('cleanup_failed','native click did not reconcile');
        const size = window?.inventoryStart;
        const items = window?.slots.slice(0,size).flatMap((s,slot)=>s?[{slot,item:`minecraft:${s.name}`,count:s.count,
          ...componentData(s),complex: !supportedComponents(s)}]:[]);
        return {receipt,items,size};
      } finally {
        bot.off('windowOpen',opened);
        kernel.validateWindow=null;
        if (bot.currentWindow) bot.closeWindow(bot.currentWindow);
      }
    },
    // A narrow fresh read of an already selected target, including air. General
    // upstream near/view deliberately omit air; omission cannot prove a dig.
    inspectBlock(target) {
      const observation = frame();
      if (!observation.connected || observation.own?.dead) return null;
      const feet = bot.entity.position, p = new feet.constructor(target.x, target.y, target.z);
      const block = bot.blockAt(p);
      if (!block) return null;
      const eye = feet.offset(0, 1.62, 0), center = p.offset(.5, .5, .5);
      const delta = center.minus(eye), distance = delta.norm();
      const hit = distance > 0 ? bot.world.raycast(eye, delta.scaled(1 / distance), distance) : null;
      const visible = !hit || hit.position.equals(p);
      const support = upstream.placementSupport(bot, p);
      // Validate an explicit wire face without selecting/copying a placement
      // primitive. The pinned upstream still owns the actual support choice.
      const offset = { top:[0,-1,0], bottom:[0,1,0], north:[0,0,1], south:[0,0,-1], east:[-1,0,0], west:[1,0,0] }[target.face];
      const requestedSupport = offset ? bot.blockAt(p.offset(...offset))?.boundingBox === 'block' : undefined;
      const faces = { '0,1,0': 'top', '0,-1,0': 'bottom', '0,0,-1': 'north', '0,0,1': 'south', '1,0,0': 'east', '-1,0,0': 'west' };
      const intersects = entity => {
        if (!entity?.position || entity.name === 'item' || entity.name === 'experience_orb') return false;
        const q = entity.position, half = (entity.width ?? .6) / 2;
        return q.x + half > p.x && q.x - half < p.x + 1 &&
          q.y + (entity.height ?? 1.8) > p.y && q.y < p.y + 1 &&
          q.z + half > p.z && q.z - half < p.z + 1;
      };
      const overlaps = intersects(bot.entity) || Object.values(bot.entities ?? {}).some(intersects);
      const halves=[p];
      if(block.name==='chest' && block.getProperties().type!=='single') {
        const {facing,type}=block.getProperties();
        const [dx,dz]={north:[1,0],south:[-1,0],east:[0,1],west:[0,-1]}[facing]??[0,0];
        const partner=p.offset(dx*(type==='left'?1:-1),0,dz*(type==='left'?1:-1));
        const other=bot.blockAt(partner);
        if(other?.name!=='chest' || other.getProperties().facing!==facing || other.getProperties().type!==(type==='left'?'right':'left')) return null;
        halves.push(partner);
      }
      const covered=block.name==='chest' && halves.some(h=>
        bot.blockAt(h.offset(0,1,0))?.boundingBox==='block' ||
        Object.values(bot.entities??{}).some(e=>e.name==='cat' && (e.metadata?.[17]&1)!==0 &&
          Math.floor(e.position.x)===h.x && Math.floor(e.position.y)===h.y+1 && Math.floor(e.position.z)===h.z));
      return { sessionId: observation.sessionId, sequence: observation.sequence,
        pos: { x: target.x, y: target.y, z: target.z }, block: block.name,
        visible, distance: feet.distanceTo(p), eyeDistance: distance, overlaps, requestedSupport,
        single: halves.length===1, halves:halves.map(h=>({x:h.x,y:h.y,z:h.z})), covered,
        grounded: bot.entity.onGround === true,
        // Same support selector as the pinned place act, not a copied primitive.
        supportFace: support ? faces[[support.face.x, support.face.y, support.face.z].join(',')] : null };
    },
    async close() {
      connected = false;
      try {
        await port.close();
        if (kernel.frame === frame && !port.quarantined) kernel.owned = false;
      } finally { bot.off('end', ended); }
    },
  };
}
