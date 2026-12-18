import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createTaskPort, PortError } from './task-port.mjs';
import { attachGuard } from './guard.mjs';
import { createPlacementEvidence } from './block-evidence.mjs';
import { createSecondView } from './second-view.mjs';
import { installCancellableOpen } from './container-open.mjs';
import { withContinuousFollow } from './composite-body.mjs';
import { componentData, supportedComponents } from './components.mjs';
import { installEatFence, runNativeEat } from './survival-eat.mjs';
import { installTorchFence, runNativeTorch } from './survival-torch.mjs';
import { installSleepFence, runNativeSleep } from './survival-sleep.mjs';
import { installExploreFence, runNativeExplore } from './survival-explore.mjs';
import { installAttackFence, runNativeAttack } from './survival-attack.mjs';
import { installHarvestFence, runNativeHarvest } from './survival-harvest.mjs';
import { installTillSowFence, runNativeTillSow } from './survival-till-sow.mjs';
import { installCraftFence, runNativeCraft } from './survival-craft.mjs';
import { installSmeltFence, runNativeSmelt } from './survival-smelt.mjs';
import { installTradeFence, runNativeTrade } from './survival-trade.mjs';
import { runWithTargetReach } from './survival-reach.mjs';
import {installLivestockFence,runNativeLivestock} from './survival-livestock.mjs';
import {installInteractFence,runNativeInteract} from './survival-interact.mjs';
import { checkedSurvivalProfiles } from './survival-profiles.mjs';

// One pinned body/toolkit per Minecraft actor: createBody decorates bot methods.
// Re-wrapping on every wire reconnect leaks wrappers and stale scheduler contexts.
const kernels = new WeakMap();

// Each bridge owns a fresh wire-session port/cache over one released player body.
export async function createBodyBridge(bot, upstream, observationContext, { sessionId = randomUUID(), log = console, protection = null, secondView = null, survivalOps = [], survivalProfiles = [] } = {}) {
  if (!Array.isArray(survivalOps) || survivalOps.some(op => !['mc.eat', 'mc.torch', 'mc.sleep', 'mc.explore', 'mc.attack', 'mc.harvest', 'mc.till_sow', 'mc.craft', 'mc.smelt','mc.trade', 'mc.feed', 'mc.breed', 'mc.interact', 'mc.ignite'].includes(op))) throw new Error('unknown survival operation');
  survivalOps = [...new Set(survivalOps)];
  survivalProfiles = checkedSurvivalProfiles(survivalProfiles, survivalOps);
  if (!bot.entity || !observationContext?.events) throw new Error('spawned bot and observation event log required');
  if (protection !== null && protection !== 'cogent-guard') throw new Error('unknown server protection integration');
  const independent = secondView === null ? null : createSecondView(bot, secondView);
  let kernel = kernels.get(bot);
  if (kernel?.fenced) throw new PortError('cleanup_failed','unreconciled native click fenced this actor');
  if (kernel?.owned) throw new Error('player body is still owned or fenced');
  if (kernel && kernel.upstream !== upstream) throw new Error('player upstream cannot change');
  if (!kernel) { kernel = { owned: true, upstream }; kernels.set(bot, kernel); }
  else kernel.owned = true; // Reserve before asynchronous toolkit attachment.
  kernel.blockEvidence ??= createPlacementEvidence(bot);
  let connected = true, sequence = 0, latest, body = kernel.body, pickupIds=null;
  const frame = () => {
    latest = { ...upstream.observe(bot, { ...observationContext, actions: body }), version: 1, sessionId, sequence: ++sequence };
    latest.connected &&= connected;
    latest.blockEvidence = kernel.blockEvidence.snapshot();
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
  if (survivalOps.includes('mc.eat') && !kernel.eatFence) { installEatFence(bot, kernel); kernel.eatFence = true; }
  if (survivalOps.includes('mc.torch') && !kernel.torchFence) { installTorchFence(bot, kernel); kernel.torchFence = true; }
  if (survivalOps.includes('mc.sleep')) installSleepFence(bot, kernel);
  if (survivalOps.includes('mc.explore') || survivalProfiles.some(p=>['harvest-reach-v2','till-sow-reach-v2','attack-mobile-v2'].includes(p))) installExploreFence(bot, kernel);
  if (survivalOps.includes('mc.attack')) installAttackFence(bot, kernel);
  if (survivalOps.includes('mc.harvest')) installHarvestFence(bot, kernel);
  if (survivalOps.includes('mc.till_sow')) installTillSowFence(bot,kernel);
  if (survivalOps.includes('mc.craft')) installCraftFence(bot,kernel);
  if (survivalOps.includes('mc.smelt')) installSmeltFence(bot,kernel);
  if(survivalOps.includes('mc.trade'))installTradeFence(bot,kernel);
  if(survivalOps.some(op=>['mc.feed','mc.breed'].includes(op)))installLivestockFence(bot,kernel);
  if(survivalOps.some(op=>['mc.interact','mc.ignite'].includes(op)))installInteractFence(bot,kernel);
  const port = createTaskPort({ body, frame, sessionId, cleanupMs: survivalOps.includes('mc.eat') ? 3000 : 2000, optionalTasks: survivalOps.filter(op => ['mc.eat','mc.sleep','mc.attack','mc.till_sow','mc.craft','mc.smelt','mc.trade'].includes(op)).map(op => op === 'mc.sleep' ? 'bed' : op.slice(3)), cancelPending:reason=>{ kernel.smeltExecution?.cancel?.(reason); kernel.exploreExecution?.cancel?.(reason); kernel.sleepExecution?.cancel(reason); if(kernel.cancelOpen) { kernel.cancelOpen(); if(!['protection_refused','not_in_claim'].includes(reason)) throw new Error('unconfirmed container open cancellation'); } },
    subscribeRefusal: (callback, act) => {
      const guard = attachGuard(bot, callback, act, { messages: protection === 'cogent-guard' });
      const dimension = bot.game?.dimension;
      return { ...guard, complete(receipt) {
        if (act.kind === 'place' && receipt.status === 'done' && guard.confirmed()) kernel.blockEvidence.record(act, dimension);
      } };
    },
    validateAct(act, observation) {
    if (kernel.torchExecution) { try { kernel.torchExecution.check(); } catch { return false; } }
    if (kernel.exploreExecution) { try { kernel.exploreExecution.check(); } catch { return false; } }
    if (kernel.attackExecution) { try { kernel.attackExecution.check(); } catch { return false; } }
    if (kernel.smeltExecution) { try { kernel.smeltExecution.check(); } catch { return false; } }
    if (kernel.tradeExecution) { try { kernel.tradeExecution.check(); } catch { return false; } }
    if (kernel.craftExecution) { try { kernel.craftExecution.check(); } catch { return false; } }
    if (kernel.tillSowExecution) { try { kernel.tillSowExecution.check(); } catch { return false; } }
    if (kernel.harvestExecution) { try { kernel.harvestExecution.check(); } catch { return false; } }
    if (act.kind === 'eat' && kernel.eatExecution) {
      try { kernel.eatExecution.check(); } catch { return false; }
    }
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
    port, body, observe: frame, secondView: independent,
    survivalOps: Object.freeze(survivalOps),
    survivalProfiles,
    runInteract(id,op,args,options) {
      if(!survivalOps.includes(op))throw new PortError('unsupported','interaction not enabled');
      if(kernel.interactPromise)throw new PortError('busy','interaction owns actor');
      const pending=Promise.resolve().then(()=>runNativeInteract({bot,kernel,op,args,options,inspect:p=>this.inspectBlock(p),nearOthers:upstream.nearOthers,protection}));
      kernel.interactPromise=pending;
      return pending.finally(()=>{if(kernel.interactPromise===pending)kernel.interactPromise=null;});
    },
    runLivestock(id,op,args,options) {
      if(!survivalOps.includes(op))throw new PortError('unsupported','feeding not enabled');
      if(kernel.livestockPromise)throw new PortError('busy','feeding owns native actor');
      const pending=Promise.resolve().then(()=>runNativeLivestock({bot,kernel,op,args,options,observe:frame,nearOthers:upstream.nearOthers,protection}));
      kernel.livestockPromise=pending;
      return pending.finally(()=>{if(kernel.livestockPromise===pending)kernel.livestockPromise=null;});
    },
    runEat(id, args, options) {
      if (!survivalOps.includes('mc.eat')) throw new PortError('unsupported', 'eat not enabled');
      return runNativeEat({ bot, kernel, port, id, args, options, validateEffect: options.validateEffect });
    },
    runTorch(id, args, options) {
      if (!survivalOps.includes('mc.torch')) throw new PortError('unsupported', 'torch not enabled');
      return runNativeTorch({ bot, kernel, port, id, args, options, inspect: p => this.inspectBlock(p) });
    },
    runSmelt(id,args,options) {
      if (!survivalOps.includes('mc.smelt')) throw new PortError('unsupported','smelt not enabled');
      if(kernel.smeltPromise) throw new PortError('busy','smelt owns native actor');
      const pending=Promise.resolve().then(()=>runNativeSmelt({bot,kernel,port,id,args,options,survivalProfiles,inspect:p=>this.inspectBlock(p),mayBreak:upstream.mayBreak}));
      kernel.smeltPromise=pending;
      return pending.finally(()=>{if(kernel.smeltPromise===pending)kernel.smeltPromise=null;});
    },
    runTrade(id,args,options) {
      if(!survivalOps.includes('mc.trade'))throw new PortError('unsupported','trade not enabled');
      if(kernel.tradePromise)throw new PortError('busy','trade owns actor');
      const pending=Promise.resolve().then(()=>runNativeTrade({bot,kernel,port,id,args,options,nearOthers:upstream.nearOthers}));
      kernel.tradePromise=pending;
      return pending.finally(()=>{if(kernel.tradePromise===pending)kernel.tradePromise=null;});
    },
    runCraft(id,args,options) {
      if (!survivalOps.includes('mc.craft')) throw new PortError('unsupported','craft not enabled');
      if(kernel.craftPromise) throw new PortError('busy','craft owns native actor');
      const pending=Promise.resolve().then(()=>runNativeCraft({bot,kernel,port,id,args,options,survivalProfiles,inspect:p=>this.inspectBlock(p),mayBreak:upstream.mayBreak}));
      kernel.craftPromise=pending;
      return pending.finally(()=>{if(kernel.craftPromise===pending)kernel.craftPromise=null;});
    },
    runTillSow(id,args,options) {
      if (!survivalOps.includes('mc.till_sow')) throw new PortError('unsupported','farming not enabled');
      if(kernel.tillSowPromise) throw new PortError('busy','farming owns native actor');
      const pending=Promise.resolve().then(()=>runWithTargetReach({op:'mc.till_sow',survivalProfiles,bot,kernel,port,args,options,observe:frame,inspect:p=>this.inspectBlock(p),nearOthers:upstream.nearOthers,run:()=>runNativeTillSow({bot,kernel,port,id,args,options,inspect:p=>this.inspectBlock(p),nearOthers:upstream.nearOthers})}));
      kernel.tillSowPromise=pending;
      return pending.finally(()=>{if(kernel.tillSowPromise===pending)kernel.tillSowPromise=null;});
    },
    runHarvest(id,args,options) {
      if (!survivalOps.includes('mc.harvest')) throw new PortError('unsupported','harvest not enabled');
      if(kernel.harvestPromise) throw new PortError('busy','harvest owns native actor');
      const pending=Promise.resolve().then(()=>runWithTargetReach({op:'mc.harvest',survivalProfiles,bot,kernel,port,args,options,observe:frame,inspect:p=>this.inspectBlock(p),mayBreak:upstream.mayBreak,run:({observe})=>runNativeHarvest({bot,kernel,port,args,options,observe,survivalProfiles,nearOthers:upstream.nearOthers,inspect:p=>this.inspectBlock(p),mayBreak:upstream.mayBreak})}));
      kernel.harvestPromise=pending;
      return pending.finally(()=>{if(kernel.harvestPromise===pending)kernel.harvestPromise=null;});
    },
    runAttack(id,args,options) {
      if (!survivalOps.includes('mc.attack')) throw new PortError('unsupported','attack not enabled');
      if(kernel.attackPromise) throw new PortError('busy','attack owns native actor');
      const pending=Promise.resolve().then(()=>runNativeAttack({bot,kernel,port,args,options,survivalProfiles,observe:frame,isHostileTarget:upstream.isHostileTarget}));
      kernel.attackPromise=pending;
      return pending.finally(()=>{if(kernel.attackPromise===pending)kernel.attackPromise=null;});
    },
    runExplore(id,args,options) {
      if (!survivalOps.includes('mc.explore')) throw new PortError('unsupported','explore not enabled');
      if(kernel.explorePromise) throw new PortError('busy','explore still owns native actor');
      // Reserve the composite before any policy/observation can re-enter close.
      const pending=Promise.resolve().then(()=>runNativeExplore({bot,kernel,port,id,args,options,observe:frame}));
      kernel.explorePromise=pending;
      return pending.finally(()=>{if(kernel.explorePromise===pending)kernel.explorePromise=null;});
    },
    runSleep(id, args, options) {
      if (!survivalOps.includes('mc.sleep')) throw new PortError('unsupported', 'sleep not enabled');
      if (kernel.sleepPromise) throw new PortError('busy', 'sleep still owns native actor');
      const pending = runNativeSleep({ bot, kernel, port, id, args, options, inspect: p => this.inspectBlock(p), mayBreak: upstream.mayBreak });
      kernel.sleepPromise = pending;
      return pending.finally(() => { if (kernel.sleepPromise === pending) kernel.sleepPromise = null; });
    },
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
      // Placement interacts with the support FACE, not the empty destination.
      // A clear ray to air alone does not prove the selected support is reachable.
      let supportVisible = false;
      if (support) {
        const aim = support.ref.position.offset(.5, .5, .5).plus(support.face.scaled(.5));
        const ray = aim.minus(eye), length = ray.norm();
        const faceHit = length > 0 ? bot.world.raycast(eye, ray.scaled(1 / length), length + .01) : null;
        supportVisible = length <= 4.5 && !!faceHit && faceHit.position.equals(support.ref.position) &&
          faceHit.face === ({'0,-1,0':0,'0,1,0':1,'0,0,-1':2,'0,0,1':3,'-1,0,0':4,'1,0,0':5}[[support.face.x,support.face.y,support.face.z].join(',')]);
      }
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
        visible, blockHit: !!hit && hit.position.equals(p), supportVisible, distance: feet.distanceTo(p), eyeDistance: distance, overlaps, requestedSupport,
        single: halves.length===1, halves:halves.map(h=>({x:h.x,y:h.y,z:h.z})), covered,
        grounded: bot.entity.onGround === true,
        floorStateId: bot.blockAt(p.offset(0,-1,0))?.stateId,
        // Same support selector as the pinned place act, not a copied primitive.
        supportFace: support ? faces[[support.face.x, support.face.y, support.face.z].join(',')] : null };
    },
    async close() {
      connected = false;
      try {
        const settled = await Promise.allSettled([port.close(), kernel.interactPromise, kernel.livestockPromise, kernel.sleepPromise, kernel.explorePromise, kernel.attackPromise, kernel.harvestPromise, kernel.tillSowPromise, kernel.craftPromise, kernel.smeltPromise, kernel.tradePromise]);
        const failed = settled.find(x => x.status === 'rejected');
        if (failed) throw failed.reason;
        if (kernel.fenced) throw new PortError('cleanup_failed', 'native actor fenced');
        if (kernel.frame === frame && !port.quarantined) kernel.owned = false;
      } finally { bot.off('end', ended); }
    },
  };
}
