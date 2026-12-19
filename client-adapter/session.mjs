// Partial session; server protection is opt-in at the body bridge, not #35 completion.
// Narrow plain-stack container/pickup profile; no general claims or copied primitives.
import { randomUUID } from 'node:crypto';
import { ownSlots, room, bareDrop, exactDelta, transferItems } from './items.mjs';
import { partialPickupCount } from './partial-pickup.mjs';
import { uniformComponents, componentDelta } from './components.mjs';
import { validateMessage, validateResult, validateEvent, schemas } from '../driver/src/schema.mjs';
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
import { isDeepStrictEqual } from 'node:util';
import { offerDelta } from './survival-trade.mjs';
import { smeltOutput } from './survival-profiles.mjs';

const clone = x => structuredClone(x);
const rejected = new Set(schemas.get('result.schema.json').oneOf[1].properties.code.enum);
const cancellations = new Set(['stopped', 'killed', 'disconnected', 'crossing', 'body_gone']);
const ops = ['mc.goto', 'mc.follow', 'mc.dig', 'mc.place', 'mc.stop', 'mc.query', 'mc.take', 'mc.store', 'mc.view_container', 'mc.pickup'];
// Partial placement deliberately excludes orientation, gravity and item/block aliases.
const placeable = new Set(['minecraft:dirt', 'minecraft:stone', 'minecraft:cobblestone', 'minecraft:obsidian']);
const countItem = (o, item) => inventory(o).filter(s => s.item === item).reduce((n, s) => n + s.count, 0);
const air = name => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air'].includes(name);
function resource(name) {
  const value = typeof name === 'string' && !name.includes(':') ? `minecraft:${name}` : name;
  if (typeof value !== 'string' || value.length > 128 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value)) throw new Error('invalid resource');
  return value;
}
function pos(p) {
  if (!p || !['x', 'y', 'z'].every(k => Number.isFinite(p[k]))) throw new Error('missing position');
  const out = Object.fromEntries(['x', 'y', 'z'].map(k => [k, Math.floor(p[k])]));
  if (Math.abs(out.x) > 30000000 || Math.abs(out.z) > 30000000 || out.y < -2048 || out.y > 2047) throw new Error('position outside wire bounds');
  return out;
}
const same = (a, b) => ['x', 'y', 'z'].every(k => a[k] === b[k]);
function relative(e, origin, block = false) {
  const p = Object.fromEntries(['x', 'y', 'z'].map(k => [k, origin[k] + e[`d${k}`]]));
  // Upstream block deltas are rounded to .01; the underlying block is integral.
  return pos(block ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v)])) : p);
}
function stack(s) {
  if (!s || !Number.isInteger(s.count) || s.count < 1 || s.count > 64) throw new Error('invalid stack');
  return { item: resource(s.name), count: s.count };
}
const inventory = o => ownSlots(o).map(stack);
function blocks(entries, o) {
  return (entries ?? []).slice(0, 4096).map(e => ({ pos: relative(e, o.own.pos, true), block: resource(e.name) }));
}
function nearest(o) {
  const unique = new Map();
  for (const b of [...blocks(o.near, o), ...blocks(o.view, o)]) unique.set(JSON.stringify(b.pos), b);
  const distance = b => Math.hypot(...['x', 'y', 'z'].map(k => b.pos[k] - o.own.pos[k]));
  return [...unique.values()].sort((a, b) => distance(a) - distance(b)).slice(0, 4096);
}
function entities(o, owner) {
  // Upstream only authenticates the linked owner. Never infer identities from names.
  return (o.entities ?? []).filter(e => !e.isPlayer || (e.isOwner === true && e.loaded === true)).slice(0, 256)
    .map(e => ({ kind: resource(e.isPlayer ? 'player' : e.name), pos: e.pos ? pos(e.pos) : relative(e, o.own.pos),
      ...(e.isPlayer ? owner : {}) }));
}
function linkedOwner(o) {
  const entries = (o.entities ?? []).filter(e => e.isPlayer === true && e.isOwner === true && e.loaded === true);
  return entries.length === 1 ? entries[0] : null;
}
function ownerPosition(o) {
  const e = linkedOwner(o);
  if (!e) return null;
  return e.pos ?? Object.fromEntries(['x', 'y', 'z'].map(k => [k, o.own.pos[k] + e[`d${k}`]]));
}
function state(o, owner, task) {
  const linked = (o.entities ?? []).find(e => e.isPlayer === true && e.isOwner === true && e.loaded === true);
  return { pos: pos(o.own.pos), hp: o.own.hp, inventory: inventory(o),
    owner: linked ? { online: true, pos: linked.pos ? pos(linked.pos) : relative(linked, o.own.pos) } : { online: false },
    near: blocks(o.near, o), scan: blocks(o.view, o), entities: entities(o, owner), task,
    ...(o.blockEvidence ? { evidence: clone(o.blockEvidence) } : {}) };
}
function checked(validation) {
  if (!validation.ok) throw new Error(validation.errors.join('; '));
}
function failure(receipt) {
  // Same semantics as reference BlockWorld's cancelled protection callbacks.
  // This is not evidence of a claim boundary or a local-heuristic refusal.
  if (receipt?.code === 'protection_refused') return ['failed', 'interrupted'];
  if (receipt?.code === 'cleanup_failed') throw new PortError('cleanup_failed', 'body cleanup failed');
  if (receipt?.status === 'timed_out' && receipt.code === 'deadline') return ['timed_out', 'deadline'];
  if (receipt?.status === 'cancelled' && cancellations.has(receipt.code)) return ['cancelled', receipt.code];
  // Never turn upstream's local 'protected' heuristic into a claim assertion.
  const refusals = { not_in_claim: 'not_in_claim', out_of_reach: 'out_of_reach', target_changed: 'target_changed', target_missing: 'target_changed' };
  if (['rejected', 'failed'].includes(receipt?.status) && refusals[receipt.code]) return ['rejected', refusals[receipt.code]];
  if (['rejected', 'failed'].includes(receipt?.status) && ['no_path', 'no_progress'].includes(receipt.code)) return ['failed', 'no_path'];
  return ['failed', 'interrupted'];
}

export function createWireSession({ bridge, bodyId, name, owner, authorize, reply }) {
  // Snapshot supplied pseudonym metadata; neither callers nor policy may rewrite it.
  owner = clone(owner);
  let active = null, closed = false, closing, emit;
  const sessionOps = [...ops, ...(bridge.survivalOps?.includes('mc.eat') && typeof bridge.runEat === 'function' ? ['mc.eat'] : []), ...(bridge.survivalOps?.includes('mc.torch') && typeof bridge.runTorch === 'function' ? ['mc.torch'] : []), ...(bridge.survivalOps?.includes('mc.sleep') && typeof bridge.runSleep === 'function' ? ['mc.sleep'] : []), ...(bridge.survivalOps?.includes('mc.explore') && typeof bridge.runExplore === 'function' ? ['mc.explore'] : []), ...(bridge.survivalOps?.includes('mc.attack') && typeof bridge.runAttack === 'function' ? ['mc.attack'] : []), ...(bridge.survivalOps?.includes('mc.harvest') && typeof bridge.runHarvest === 'function' ? ['mc.harvest'] : []), ...(typeof reply === 'function' ? ['mc.reply'] : [])];
  if (bridge.survivalOps?.includes('mc.smelt') && typeof bridge.runSmelt==='function') sessionOps.push('mc.smelt');
  if (bridge.survivalOps?.includes('mc.craft') && typeof bridge.runCraft==='function') sessionOps.push('mc.craft');
  if (bridge.survivalOps?.includes('mc.till_sow') && typeof bridge.runTillSow==='function') sessionOps.push('mc.till_sow');
  if(bridge.survivalOps?.includes('mc.trade') && typeof bridge.runTrade==='function')sessionOps.push('mc.trade');
  for(const op of ['mc.feed','mc.breed'])if(bridge.survivalOps?.includes(op)&&typeof bridge.runLivestock==='function')sessionOps.push(op);
  for(const op of ['mc.interact','mc.ignite'])if(bridge.survivalOps?.includes(op)&&typeof bridge.runInteract==='function')sessionOps.push(op);
  const replies = new Map();
  function observe() { return clone(bridge.observe()); }
  function live(o) { return o.connected === true && o.own && !o.own.dead; }
  function result(op, status, code, evidence = {}, note = '') {
    const value = { status, code, note, evidence };
    checked(validateResult(op, value)); return value;
  }
  function event(method, data, publish = true) {
    const payload = { body: bodyId, data: clone(data) };
    checked(validateEvent(method, { ...payload, seq: 1, at: 0 }));
    if (publish && !closed) emit?.(method, payload);
  }
  // Validate all immutable metadata immediately, without an observation callback.
  const appeared = { kind: 'player', name, owner, pos: { x: 0, y: 0, z: 0 }, capabilities: {
    moves: 'walk', inventory_stacks: 36, bare_hand_drops: 'vanilla', ops: sessionOps, handoff: false, data_class: true,
  } };
  event('body.appeared', appeared, false);
  function permit(request, o) {
    if (typeof authorize !== 'function') return 'unsupported';
    const answer = authorize(clone(request), clone(o));
    // An async rejection must not become an unhandled process rejection.
    if (answer && typeof answer.then === 'function') { Promise.resolve(answer).catch(() => {}); return 'unsupported'; }
    // Async policy and arbitrary truthy answers are not authorization.
    return answer === true ? true : typeof answer === 'string' && rejected.has(answer) ? answer : 'unsupported';
  }
  function interrupted(op, record) {
    return closed || record?.reason ? result(op, 'cancelled', closed ? 'disconnected' : record.reason) : null;
  }
  async function itemTask(request, record, before) {
    const op=request.method,args=request.params.args, options={deadline_s:request.params.deadline_s,expiresAt:record.expiresAt};
    const gate = () => interrupted(op,record) ?? (performance.now()>=record.expiresAt ? result(op,'timed_out','deadline') : null);
    const completed = receipt => {
      const stop=gate(); if(stop) return stop;
      if(receipt?.code==='cleanup_failed' || bridge.port.quarantined) throw new PortError('cleanup_failed','container cleanup failed');
      if(receipt?.status!=='done') return result(op,...failure(receipt));
      if(receipt.cleanup!=='released') throw new PortError('cleanup_failed','item executor not released');
      return null;
    };
    const held = o => o.held ? stack(o.held) : null;
    const fresh = o => live(o) && o.sessionId===before.sessionId && o.sequence>before.sequence;
    if(op==='mc.pickup') {
      const drops=bridge.inspectDrops?.();
      if(!drops || typeof bridge.runPickup!=='function') return result(op,'rejected','unsupported');
      const distance=d=>Math.hypot(...['x','y','z'].map(k=>d.pos[k]-before.own.pos[k]));
      const candidates=[];
      for(const d of drops.filter(d=>distance(d)<8)) {
        const allowed=permit({...request,method:'mc.pickup',params:{...request.params,args:pos(d.pos)}},before);
        // A foreign drop is not an available item. Do not disclose its presence,
        // even through a different refusal for occlusion or inventory fullness.
        if(allowed==='not_in_claim') continue;
        if(allowed!==true) return result(op,'rejected',allowed);
        candidates.push(d);
      }
      if(!candidates.length) return result(op,'rejected','no_item');
      if(candidates.some(d=>d.visible!==true)) return result(op,'rejected','out_of_reach');
      const item=resource(candidates[0].name);
      // Upstream pickup sweeps nearby drops dynamically. Refuse a heterogeneous
      // or expanding sweep rather than promise one wire item while collecting more.
      if(drops.length!==candidates.length || candidates.some(d=>resource(d.name)!==item) || !transferItems.has(item)) return result(op,'rejected','unsupported');
      if(!room(before,item)) return result(op,'rejected','inventory_full');
      const stop=gate(); if(stop) return stop;
      const {receipt,collected,inventoryUpdates=[]}=await bridge.runPickup(request.id,{},{...options,dropIds:candidates.map(d=>d.id)});
      const failed=completed(receipt); if(failed) return failed;
      const after=observe();
      const count=collected.length?collected.reduce((n,s)=>n+s.count,0):partialPickupCount(before,after,candidates,inventoryUpdates,item);
      if(!fresh(after) || !count || collected.some(s=>s.item!==item || !candidates.some(d=>d.id===s.id)) || !exactDelta(inventory(before),inventory(after),item,count)) return result(op,'failed','interrupted');
      return result(op,'done','picked_up',{item,count,held:held(after)});
    }
    const target=bridge.inspectBlock?.(args);
    if(!target || target.sessionId!==before.sessionId || target.sequence<=before.sequence || !same(target.pos,args) || !target.visible || target.distance>4 || target.grounded!==true) return result(op,'rejected','out_of_reach');
    if(!['minecraft:chest','minecraft:barrel','minecraft:shulker_box'].includes(resource(target.block))) return result(op,'rejected','not_a_container');
    // Classification of a visible selected block does not authorize walking or
    // opening it. Retain the actual toolkit's narrower stationary-open reach.
    if(target.distance>2) return result(op,'rejected','out_of_reach');
    if(target.covered===true) return result(op,'rejected','out_of_reach');
    const containerPermit=(current,o)=>{
      if(current.single===false && (!Array.isArray(current.halves) || current.halves.length!==2)) return 'unsupported';
      for(const half of current.halves??[args]) {
        const allowed=permit({...request,params:{...request.params,args:{...args,...half}}},o);
        if(allowed!==true) return allowed;
      }
      return true;
    };
    const access=containerPermit(target,before); if(access!==true) return result(op,'rejected',access);
    if(typeof bridge.runContainer!=='function') return result(op,'rejected','unsupported');
    let stop=gate(); if(stop) return stop;
    const initialWindow=(window,block)=>{
      const current=bridge.inspectBlock?.(args),o=observe();
      return !gate() && fresh(o) && block && same(block.position,args) && current?.visible===true &&
        current.covered!==true && current.distance<=2 && current.grounded===true &&
        resource(current.block)===resource(target.block) && containerPermit(current,o)===true &&
        window.inventoryStart===(current.single===false?54:27);
    };
    const first=await bridge.runContainer(randomUUID(),'mc.view_container',pos(args),{...options,validateWindow:initialWindow});
    let failed=completed(first.receipt); if(failed) return failed;
    // Both halves were authorized before disclosing any double-container slots.
    if(![27,54].includes(first.size) || !Array.isArray(first.items)) return result(op,'rejected','unsupported');
    const wireItems=items=>items.map(({slot,item,count})=>({slot,item,count}));
    if(op==='mc.view_container') return result(op,'done','container_viewed',{items:wireItems(first.items)});
    const item=args.item, limit=transferItems.get(item);
    // Native transfer selects by type. Reject ambiguous variants, even supported
    // ones, rather than merging a custom name into a different stack.
    const playerBefore=ownSlots(before);
    if(!limit || !uniformComponents([...first.items,...playerBefore]) || inventory(before).some(s=>!transferItems.has(s.item))) return result(op,'rejected','unsupported');
    const available=op==='mc.take' ? first.items.filter(s=>s.item===item).reduce((n,s)=>n+s.count,0) : countItem(before,item);
    if(!available) return result(op,'rejected','no_item');
    const capacity=op==='mc.take' ? room(before,item)+playerBefore.filter(s=>resource(s.name)===item && s.components?.length).reduce((n,s)=>n+Math.max(0,limit-s.count),0) : (first.size-first.items.length)*limit+first.items.filter(s=>s.item===item).reduce((n,s)=>n+Math.max(0,limit-s.count),0);
    if(!capacity) return result(op,'rejected',op==='mc.take'?'inventory_full':'container_full');
    const count=Math.min(args.count,available,capacity);
    // Pinned store handles only its first matching player stack. Bound the request
    // instead of reporting a transfer that the upstream implementation cannot make.
    const n=op==='mc.store'?Math.min(count,inventory(before).find(s=>s.item===item).count):count;
    const allowed=permit(request,observe()); if(allowed!==true) return result(op,'rejected',allowed);
    stop=gate(); if(stop) return stop;
    const transfer=await bridge.runContainer(request.id,op,{...args,item:item.replace(/^minecraft:/,''),count:n},{...options,
      validateWindow(window,block) {
        const current=bridge.inspectBlock?.(args), observation=observe();
        return !gate() && fresh(observation) && block && same(block.position,args) &&
          current?.visible===true && current.covered!==true && current.distance<=2 && current.grounded===true &&
          resource(current.block)===resource(target.block) && containerPermit(current,observation)===true &&
          window.inventoryStart===first.size && Array.isArray(window.slots) &&
          window.slots.every(s=>!s || transferItems.has(resource(s.name))) &&
          uniformComponents([...first.items,...playerBefore,...window.slots]);
      }});
    failed=completed(transfer.receipt); if(failed) return failed;
    // Reopen through the server: clickWindow's local prediction is not transfer
    // evidence. A new window_items populates both container and all player slots.
    const confirmed=await bridge.runContainer(randomUUID(),'mc.view_container',pos(args),{...options,validateWindow:initialWindow});
    failed=completed(confirmed.receipt); if(failed) return failed;
    const after=observe(),delta=op==='mc.take'?n:-n;
    const source=(op==='mc.take'?first.items:playerBefore).find(s=>(s.item??resource(s.name))===item);
    if(!componentDelta(first.items,confirmed.items??[],item,-delta,source) ||
       !componentDelta(playerBefore,ownSlots(after),item,delta,source)) return result(op,'failed','interrupted');
    if(!fresh(after) || confirmed.size!==first.size || !Array.isArray(confirmed.items) || !exactDelta(first.items,confirmed.items,item,-delta) || !exactDelta(inventory(before),inventory(after),item,delta) || Math.hypot(...['x','y','z'].map(k=>after.own.pos[k]-before.own.pos[k]))>.05) return result(op,'failed','interrupted');
    return result(op,'done',op==='mc.take'?'taken':'stored',{item,count:n,held:held(after)});
  }
  async function task(request, record) {
    const op = request.method, args = request.params.args;
    try {
      let cancelled = interrupted(op, record); if (cancelled) return cancelled;
      const before = observe();
      cancelled = interrupted(op, record); if (cancelled) return cancelled;
      if (!live(before)) return result(op, 'rejected', before.own?.dead ? 'killed' : 'not_here');
      const allowed = permit(request, before);
      cancelled = interrupted(op, record); if (cancelled) return cancelled;
      if (allowed !== true) return result(op, 'rejected', allowed);
      if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
      if(op==='mc.interact'||op==='mc.ignite') {
        const validateEffect=p=>{
          if(closed||record.reason||performance.now()>=record.expiresAt)return false;
          const current=observe();
          if(!live(current)||current.sessionId!==before.sessionId)return false;
          const allowed=permit(request,current)===true&&permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)===true;
          return allowed&&!closed&&!record.reason&&performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runInteract(request.id,op,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect});
        if(bridge.port.quarantined||receipt?.cleanup!=='released')throw new PortError('cleanup_failed','interaction executor not released');
        cancelled=interrupted(op,record);if(cancelled)return cancelled;
        if(performance.now()>=record.expiresAt)return result(op,'timed_out','deadline');
        if(receipt.status!=='done')return rejected.has(receipt.code)&&receipt.status==='rejected'?result(op,'rejected',receipt.code):result(op,...failure(receipt));
        const valid=evidence?.pos&&same(evidence.pos,args)&&(op==='mc.interact'?evidence.open===args.open&&[0,1].includes(evidence.changed):evidence.lit===true&&evidence.axis===args.axis);
        return valid?result(op,'done',op==='mc.interact'?'interacted':'ignited',evidence):result(op,'failed','interrupted');
      }
      if(op==='mc.feed'||op==='mc.breed') {
        const validateEffect=p=>{
          if(closed||record.reason||performance.now()>=record.expiresAt)return false;
          const current=observe();
          if(!live(current)||current.sessionId!==before.sessionId)return false;
          const allowed=permit(request,current)===true&&permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)===true;
          return allowed&&!closed&&!record.reason&&performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runLivestock(request.id,op,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect});
        if(bridge.port.quarantined||receipt?.cleanup!=='released')throw new PortError('cleanup_failed','feeding executor not released');
        cancelled=interrupted(op,record);if(cancelled)return cancelled;
        if(performance.now()>=record.expiresAt)return result(op,'timed_out','deadline');
        if(receipt.status!=='done')return rejected.has(receipt.code)&&receipt.status==='rejected'?result(op,'rejected',receipt.code):result(op,...failure(receipt));
        return evidence?.animal===args.animal&&evidence.fed===(op==='mc.feed'?1:2)?result(op,'done',op==='mc.feed'?'fed':'bred',evidence):result(op,'failed','interrupted');
      }
      if (op === 'mc.craft' || op === 'mc.smelt' || op === 'mc.trade') {
        const validateEffect = p => {
          if(closed || record.reason || performance.now()>=record.expiresAt) return false;
          const current=observe();
          if(!live(current)||current.sessionId!==before.sessionId)return false;
          const permitted=permit(request,current)===true && permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)===true;
          return permitted && !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge[op==='mc.craft'?'runCraft':op==='mc.trade'?'runTrade':'runSmelt'](request.id,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect});
        cancelled=interrupted(op,record);if(cancelled)return cancelled;
        if(bridge.port.quarantined || receipt?.cleanup!=='released')throw new PortError('cleanup_failed','craft executor not released');
        if(performance.now()>=record.expiresAt)return result(op,'timed_out','deadline');
        if(receipt.status!=='done')return rejected.has(receipt.code)&&receipt.status==='rejected'?result(op,'rejected',receipt.code):result(op,...failure(receipt));
        if(op==='mc.trade') {
          const valid=evidence?.mode===args.mode && Array.isArray(evidence.offers) &&
            isDeepStrictEqual(evidence.delta,args.mode==='list'?[]:offerDelta(args.expected)) &&
            (args.mode==='list'||isDeepStrictEqual(evidence.offers[args.index],args.expected));
          return valid?result(op,'done','traded',evidence):result(op,'failed','interrupted');
        }
        if(op==='mc.smelt') {
          const output=smeltOutput(args.item,bridge.survivalProfiles);
          return output && evidence?.item===output && evidence.count===args.count ? result(op,'done','smelted',evidence) : result(op,'failed','interrupted');
        }
        return evidence?.item===args.item && Number.isInteger(evidence.count) && evidence.count>=args.count && evidence.count<=4096 ? result(op,'done','crafted',evidence) : result(op,'failed','interrupted');
      }
      const validateMovement = cells => {
        const reachProfile=op==='mc.harvest'?'harvest-reach-v2':op==='mc.till_sow'?'till-sow-reach-v2':op==='mc.attack'?'attack-mobile-v2':null;
        if(!reachProfile || !bridge.survivalProfiles?.includes(reachProfile))return false;
        if(closed || record.reason || performance.now()>=record.expiresAt)return false;
        const current=observe();
        if(!live(current)||current.sessionId!==before.sessionId||permit(request,current)!==true)return false;
        for(const p of cells) {
          if(closed||record.reason||performance.now()>=record.expiresAt||permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)!==true)return false;
        }
        return !closed&&!record.reason&&performance.now()<record.expiresAt;
      };
      if (op === 'mc.till_sow') {
        const validateEffect = p => {
          if(closed || record.reason || performance.now()>=record.expiresAt) return false;
          const current=observe();
          if(!live(current) || current.sessionId!==before.sessionId) return false;
          const permitted=permit(request,current)===true && permit({...request,method:'mc.place',params:{...request.params,args:{...pos(p),block:args.seed}}},current)===true;
          return permitted && !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runTillSow(request.id,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect,validateMovement});
        cancelled=interrupted(op,record);if(cancelled)return cancelled;
        if(bridge.port.quarantined || receipt?.cleanup!=='released')throw new PortError('cleanup_failed','farming executor not released');
        if(performance.now()>=record.expiresAt)return result(op,'timed_out','deadline');
        if(receipt.status!=='done')return rejected.has(receipt.code)&&receipt.status==='rejected'?result(op,'rejected',receipt.code):result(op,...failure(receipt));
        return evidence?.seed===args.seed && evidence.pos && ['x','y','z'].every(k=>evidence.pos[k]===args[k]) ? result(op,'done','sown',evidence) : result(op,'failed','interrupted');
      }
      if (op === 'mc.harvest') {
        const validateEffect = p => {
          if(closed || record.reason || performance.now()>=record.expiresAt) return false;
          const current=observe();
          if(!live(current) || current.sessionId!==before.sessionId) return false;
          const allowed=permit(request,current)===true && permit({...request,method:'mc.dig',params:{...request.params,args:pos(p)}},current)===true;
          return allowed && !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const replant=args.replant===true && bridge.survivalProfiles?.includes('harvest-replant-v2');
        if(args.replant===true && !replant)return result(op,'rejected','unsupported',{changed:0,replanted:0});
        const validatePlant = p => {
          if(!replant || closed || record.reason || performance.now()>=record.expiresAt)return false;
          const current=observe();
          if(!live(current) || current.sessionId!==before.sessionId)return false;
          const seed={wheat:'wheat_seeds',carrots:'carrot',potatoes:'potato',beetroots:'beetroot_seeds'}[args.crop];
          const allowed=permit(request,current)===true && permit({...request,method:'mc.place',params:{...request.params,args:{...pos(p),block:`minecraft:${seed}`}}},current)===true;
          return allowed && !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runHarvest(request.id,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect,validateMovement,validatePlant});
        if(bridge.port.quarantined || receipt?.cleanup!=='released') throw new PortError('cleanup_failed','harvest executor not released');
        const progress=evidence && Number.isInteger(evidence.changed) && evidence.changed>=0 && evidence.changed<=args.count && Number.isInteger(evidence.replanted) && evidence.replanted>=0 && evidence.replanted<=Math.min(evidence.changed,replant?1:0) ? evidence : {changed:0,replanted:0};
        cancelled=interrupted(op,record); if(cancelled) return {...cancelled,evidence:progress};
        if(performance.now()>=record.expiresAt) return result(op,'timed_out','deadline',progress);
        if(receipt.status!=='done') return receipt.code==='none_found' ? result(op,'failed','none_found',progress) : rejected.has(receipt.code) && receipt.status==='rejected' ? result(op,'rejected',receipt.code,progress) : result(op,...failure(receipt),progress);
        return progress.changed>0 ? result(op,'done','harvested',progress) : result(op,'failed','interrupted',progress);
      }
      if (op === 'mc.attack') {
        const validateEffect = p => {
          if(closed || record.reason || performance.now()>=record.expiresAt) return false;
          const current=observe();
          if(!live(current) || current.sessionId!==before.sessionId) return false;
          const allowed=permit(request,current)===true && permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)===true;
          return allowed && !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runAttack(request.id,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect,validateMovement});
        cancelled=interrupted(op,record); if(cancelled) return cancelled;
        if(bridge.port.quarantined || receipt?.cleanup!=='released') throw new PortError('cleanup_failed','combat executor not released');
        if(performance.now()>=record.expiresAt) return result(op,'timed_out','deadline');
        if(receipt.status!=='done') return rejected.has(receipt.code) && receipt.status==='rejected' ? result(op,'rejected',receipt.code) : result(op,...failure(receipt));
        return evidence?.mob===args.mob && typeof evidence.killed==='boolean' && (args.kill===false || evidence.killed) ? result(op,'done','attacked',evidence) : result(op,'failed','interrupted');
      }
      if (op === 'mc.explore') {
        const validateEffect = cells => {
          if (closed || record.reason || performance.now() >= record.expiresAt) return false;
          const current=observe();
          if (!live(current) || current.sessionId!==before.sessionId) return false;
          if(permit(request,current)!==true) return false;
          for(const p of cells) {
            if(closed || record.reason || performance.now()>=record.expiresAt || permit({...request,method:'mc.goto',params:{...request.params,args:{...pos(p),r:1}}},current)!==true) return false;
          }
          return !closed && !record.reason && performance.now()<record.expiresAt;
        };
        const {receipt,evidence}=await bridge.runExplore(request.id,args,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect});
        cancelled=interrupted(op,record); if(cancelled) return cancelled;
        if(bridge.port.quarantined || receipt?.cleanup!=='released') throw new PortError('cleanup_failed','explore executor not released');
        if(performance.now()>=record.expiresAt) return result(op,'timed_out','deadline');
        if(receipt.status!=='done') return ['none_found','stuck'].includes(receipt.code) ? result(op,'failed',receipt.code) : result(op,...failure(receipt));
        const after=observe();
        cancelled=interrupted(op,record); if(cancelled) return cancelled;
        if(!live(after) || after.sessionId!==before.sessionId || after.sequence<=before.sequence || !evidence || Math.hypot(...['x','y','z'].map(k=>after.own.pos[k]-evidence.pos[k]))>.1) return result(op,'failed','interrupted');
        if(performance.now()>=record.expiresAt) return result(op,'timed_out','deadline');
        return result(op,'done','explored',{pos:pos(evidence.pos),found:evidence.found});
      }
      if (op === 'mc.sleep') {
        const bed = args.x !== undefined ? pos(args) : [...blocks(before.near,before), ...blocks(before.view,before)].find(b => /_bed$/.test(b.block))?.pos;
        if (!bed) return result(op,'rejected','none_found');
        const validateEffect = p => {
          if (closed || record.reason || performance.now() >= record.expiresAt) return false;
          const current = observe();
          if (!live(current) || current.sessionId !== before.sessionId) return false;
          const allowed = permit(request,current) === true && permit({...request,params:{...request.params,args:pos(p)}},current) === true;
          return allowed && !closed && !record.reason && performance.now() < record.expiresAt;
        };
        const {receipt,evidence} = await bridge.runSleep(request.id,bed,{deadline_s:request.params.deadline_s,expiresAt:record.expiresAt,validateEffect});
        cancelled = interrupted(op,record); if (cancelled) return cancelled;
        if (bridge.port.quarantined || receipt?.cleanup !== 'released') throw new PortError('cleanup_failed','sleep executor not released');
        if (performance.now() >= record.expiresAt) return result(op,'timed_out','deadline');
        if (receipt?.status !== 'done') {
          if (['not_night','hostile_near','occupied','none_found'].includes(receipt?.code)) return result(op,'rejected',receipt.code);
          return result(op,...failure(receipt));
        }
        return evidence?.slept === true && evidence?.woke === true ? result(op,'done','slept',{slept:true}) : result(op,'failed','interrupted');
      }
      if (op === 'mc.torch') {
        const validateEffect = p => {
          if (closed || record.reason || performance.now() >= record.expiresAt) return false;
          const current = observe();
          if (!live(current) || current.sessionId !== before.sessionId) return false;
          const allowed = permit(request, current) === true && permit({ ...request, method: 'mc.place', params: { ...request.params, args: { ...pos(p), block: 'minecraft:torch' } } }, current) === true;
          return allowed && !closed && !record.reason && performance.now() < record.expiresAt;
        };
        const existing = [...blocks(before.near, before), ...blocks(before.view, before)].find(b => ['minecraft:torch', 'minecraft:wall_torch'].includes(b.block))?.pos;
        const { receipt, evidence } = await bridge.runTorch(request.id, args, { deadline_s: request.params.deadline_s, expiresAt: record.expiresAt, validateEffect, existing });
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
        if (bridge.port.quarantined || receipt?.cleanup !== 'released') throw new PortError('cleanup_failed', 'torch executor not released');
        if (receipt?.status !== 'done') {
          if (['unsupported', 'blocked'].includes(receipt?.code)) return result(op, 'rejected', receipt.code);
          return result(op, ...failure(receipt));
        }
        return evidence ? result(op, 'done', 'lit', evidence) : result(op, 'failed', 'interrupted');
      }
      if (op === 'mc.eat') {
        const validateEffect = () => {
          if (closed || record.reason || performance.now() >= record.expiresAt) return false;
          const current = observe();
          if (!live(current) || current.sessionId !== before.sessionId) return false;
          const allowed = permit(request, current);
          return allowed === true && !closed && !record.reason && performance.now() < record.expiresAt;
        };
        const { receipt, evidence } = await bridge.runEat(request.id, args, {
          deadline_s: request.params.deadline_s, expiresAt: record.expiresAt, validateEffect,
        });
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
        if (bridge.port.quarantined || receipt?.cleanup !== 'released') throw new PortError('cleanup_failed', 'eat executor not released');
        if (receipt?.status !== 'done') {
          if (['no_item', 'already_satisfied', 'unsupported'].includes(receipt?.code)) return result(op, 'rejected', receipt.code);
          return result(op, ...failure(receipt));
        }
        if (!evidence) return result(op, 'failed', 'interrupted');
        return result(op, 'done', 'eaten', evidence);
      }
      let previous, targetOwner, expectedDrop, groundBefore;
      if (['mc.take','mc.store','mc.view_container','mc.pickup'].includes(op)) return await itemTask(request, record, before);
      if (args.player) {
        // Only the supplied owner pseudonym can select the authenticated owner.
        if (args.player !== owner.player) return result(op, 'rejected', 'not_here');
        targetOwner = linkedOwner(before);
        if (!targetOwner || targetOwner.visible !== true || typeof targetOwner.name !== 'string' || !/^[A-Za-z0-9_]{1,16}$/.test(targetOwner.name)) return result(op, 'rejected', 'not_here');
      }
      if (op === 'mc.dig') {
        // A selected loaded block can be behind an occluder and omitted from
        // near/view. Fresh inspection distinguishes reach from target mismatch.
        const selected = bridge.inspectBlock?.(args);
        previous = selected?.block ? resource(selected.block) : [...blocks(before.near, before), ...blocks(before.view, before)].find(b => same(b.pos, args))?.block;
        if (selected?.visible === false || selected?.blockHit === false) return result(op, 'rejected', 'out_of_reach');
        if (!previous || air(previous) || (args.expectedBlock && previous !== args.expectedBlock)) return result(op, 'rejected', 'target_changed');
        if (Math.hypot(...['x', 'y', 'z'].map(k => before.own.pos[k] - args[k])) > 4) return result(op, 'rejected', 'out_of_reach');
        const target = bridge.inspectBlock?.(args);
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (!target || target.sessionId !== before.sessionId || target.sequence <= before.sequence || !same(target.pos, args) || !target.visible || !Number.isFinite(target.distance) || target.distance > 4 || !Number.isFinite(target.eyeDistance) || target.eyeDistance > 4.5) return result(op, 'rejected', 'out_of_reach');
        if (resource(target.block) !== previous) return result(op, 'rejected', 'target_changed');
        inventory(before);
        if (previous === 'minecraft:bedrock') return result(op,'rejected','unbreakable');
        expectedDrop = bareDrop(previous,before);
        if (expectedDrop === undefined) return result(op,'rejected','unsupported');
        if (expectedDrop && room(before,expectedDrop) < 1) return result(op,'rejected','inventory_full');
        groundBefore = bridge.inspectDrops?.() ?? [];
      }
      if (op === 'mc.place') {
        if (!placeable.has(args.block)) return result(op, 'rejected', 'unsupported');
        if (!countItem(before, args.block)) return result(op, 'rejected', 'no_item');
        const target = bridge.inspectBlock?.(args);
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (!target || target.sessionId !== before.sessionId || target.sequence <= before.sequence || !same(target.pos, args) || !target.visible || !Number.isFinite(target.distance) || target.distance > 4 || !Number.isFinite(target.eyeDistance) || target.eyeDistance > 4.5 || target.grounded !== true) return result(op, 'rejected', 'out_of_reach');
        previous = resource(target.block);
        if (!air(previous) || target.overlaps !== false) return result(op, 'rejected', 'occupied');
        if (!target.supportFace) return result(op, 'rejected', 'no_support');
        if (target.supportVisible === false) return result(op, 'rejected', 'out_of_reach');
        // Upstream chooses a support, not the requested wire face. Refuse mismatches.
        if (args.face && args.face !== target.supportFace && !(args.face === 'side' && !['top', 'bottom'].includes(target.supportFace))) return result(op, 'rejected', target.requestedSupport === false ? 'no_support' : 'unsupported');
      }
      const upstreamArgs = { ...args, ...(op === 'mc.goto' ? { r: args.r ?? 1 } : {}),
        // Pinned follow waits until distance+1 before approaching. Reserve that
        // tolerance internally; never broaden the wire's requested distance.
        ...(op === 'mc.follow' ? { dist: Math.max(1, args.dist - 2) } : {}),
        ...(targetOwner ? { player: targetOwner.name } : {}) };
      if (upstreamArgs.block) upstreamArgs.block = upstreamArgs.block.replace(/^minecraft:/, '');
      if (upstreamArgs.expectedBlock) upstreamArgs.expectedBlock = upstreamArgs.expectedBlock.replace(/^minecraft:/, '');
      const submittedAt = performance.now();
      if (op === 'mc.goto') {
        let anchor = { ...before.own.pos }, lastProgress = submittedAt, sent = false;
        record.progressTimer = setInterval(() => {
          if (closed || record.reason || record.monitorError) return;
          try {
            const current = observe();
            if (!live(current) || current.sessionId !== before.sessionId) return;
            const p = current.own.pos;
            if (Math.hypot(...['x','y','z'].map(k => p[k] - anchor[k])) > .1) {
              anchor = { ...p }; lastProgress = performance.now(); sent = false;
            } else if (!sent && performance.now() - lastProgress >= 3000) {
              event('mc.stuck', { task: request.id, pos: pos(p), reason: 'no_progress' });
              sent = true;
            }
          } catch (error) {
            // Observation/event failures must not leave an unobserved executor.
            record.monitorError = error;
            bridge.port.stop('body_gone').catch(() => {});
          }
        }, 50);
      }
      if (op === 'mc.dig' && bridge.secondView) {
        record.secondView = bridge.secondView.begin({ ...pos(args), block: previous.replace(/^minecraft:/, '') });
        if (!record.secondView) return result(op, 'failed', 'interrupted');
      }
      let receipt = await bridge.port.run(request.id, op, upstreamArgs, { deadline_s: request.params.deadline_s, expiresAt: record.expiresAt });
      if (receipt?.code === 'cleanup_failed' || bridge.port.quarantined) throw new PortError('cleanup_failed', 'port quarantined');
      if (op === 'mc.goto' && receipt?.cleanup === 'released' && ['no_path','no_progress'].includes(receipt.code) && ['failed','rejected'].includes(receipt.status)) {
        // The wire goto remains reserved and observable after a bounded planner
        // refusal. No uncertain task is resubmitted; stop/close still win, and
        // only the original outer deadline can complete this blocked attempt.
        while (!closed && !record.reason && !record.monitorError && performance.now() < record.expiresAt) {
          const current = observe();
          if (!live(current) || current.sessionId !== before.sessionId) return result(op, 'cancelled', 'body_gone');
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        receipt = { ...receipt, status: 'timed_out', code: 'deadline' };
      }
      if (record.monitorError) throw record.monitorError;
      cancelled = interrupted(op, record); if (cancelled) return cancelled;
      if (receipt?.status !== 'done') {
        const [status, code] = failure(receipt);
        const evidence = status === 'timed_out' && ['mc.goto', 'mc.follow'].includes(op)
          ? { pos: pos(observe().own.pos) } : {};
        return result(op, status, code, evidence);
      }
      if (receipt.cleanup !== 'released') throw new PortError('cleanup_failed', 'receipt did not release input');
      const after = observe();
      cancelled = interrupted(op, record); if (cancelled) return cancelled;
      if (!live(after)) return result(op, 'cancelled', 'body_gone');
      if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
      if (after.sessionId !== before.sessionId || !(after.sequence > before.sequence)) return result(op, 'failed', 'interrupted');
      if (op === 'mc.goto') {
        const p = after.own.pos;
        const target = targetOwner ? ownerPosition(after) : args;
        if (target && Math.hypot(...['x', 'y', 'z'].map(k => p[k] - target[k])) <= (args.r ?? 1)) return result(op, 'done', 'arrived', { pos: pos(p) });
      } else if (op === 'mc.follow') {
        // Soft upstream timeout is the requested duration, NOT the outer deadline.
        // A settled/early return is not proof of following for that duration.
        const target = ownerPosition(after), p = after.own.pos;
        if (receipt.code === 'time_up' && performance.now() - submittedAt >= args.seconds * 1000 && target &&
            Math.hypot(...['x', 'y', 'z'].map(k => p[k] - target[k])) <= args.dist && Math.abs(p.y - target.y) <= .5) return result(op, 'done', 'deadline_reached', { pos: pos(p) });
      } else if (op === 'mc.place') {
        const post = bridge.inspectBlock?.(args);
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
        const stationary = Math.hypot(...['x', 'y', 'z'].map(k => after.own.pos[k] - before.own.pos[k])) < .05;
        if (receipt.completion === 'observed_effect' && post && same(post.pos, args) && post.sessionId === before.sessionId && post.sequence > after.sequence && post.visible && resource(post.block) === args.block && stationary && countItem(before, args.block) - countItem(after, args.block) === 1) {
          return result(op, 'done', 'placed', { changed: [{ pos: pos(args), from: previous, to: args.block }], held: after.held ? stack(after.held) : null });
        }
      } else {
        const target = receipt.evidence?.target;
        const post = bridge.inspectBlock?.(args);
        cancelled = interrupted(op, record); if (cancelled) return cancelled;
        if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
        // Neither omission from near/view nor a settled receipt proves air.
        if (receipt.completion === 'observed_effect' && target && same(target, args) && resource(target.block) === previous && post && same(post.pos, args) && post.sessionId === before.sessionId && post.sequence > after.sequence && post.visible && air(resource(post.block))) {
          inventory(after);
          const ground = drops => drops.filter(d=>Math.hypot(...['x','y','z'].map(k=>d.pos[k]-args[k]))<2).map(d=>({item:resource(d.name),count:d.count}));
          const startItems=[...inventory(before),...ground(groundBefore)];
          let end=after;
          while (!exactDelta(startItems,[...inventory(end),...ground(bridge.inspectDrops?.()??[])],expectedDrop??previous,expectedDrop?1:0)) {
            cancelled=interrupted(op,record); if(cancelled) return cancelled;
            if(performance.now()>=record.expiresAt) return result(op,'timed_out','deadline');
            await new Promise(resolve=>setTimeout(resolve,20)); end=observe();
            if(!live(end)) return result(op,'cancelled','body_gone');
          }
          if (record.secondView) {
            const valid = () => {
              if (closed || record.reason || performance.now() >= record.expiresAt) return false;
              const current = observe();
              return !closed && !record.reason && performance.now() < record.expiresAt && live(current) && current.sessionId === before.sessionId;
            };
            const confirmed = await record.secondView.confirm({ expiresAt: record.expiresAt, valid });
            cancelled = interrupted(op, record); if (cancelled) return cancelled;
            if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
            const final = bridge.inspectBlock?.(args);
            cancelled = interrupted(op, record); if (cancelled) return cancelled;
            if (performance.now() >= record.expiresAt) return result(op, 'timed_out', 'deadline');
            if (!confirmed || !valid() || !final || final.sessionId !== before.sessionId || !same(final.pos,args) || !air(resource(final.block)) || !record.secondView.current()) return result(op, 'failed', 'interrupted');
          }
          return result(op, 'done', 'broken', { changed: [{ pos: pos(args), from: previous, to: resource(post.block) }], held: end.held ? stack(end.held) : null });
        }
      }
      return result(op, 'failed', 'interrupted');
    } catch (error) {
      if (bridge.port.quarantined) throw new PortError('cleanup_failed', 'port quarantined after task rejection');
      if(['mc.explore','mc.attack','mc.harvest','mc.till_sow','mc.craft','mc.smelt','mc.trade','mc.feed','mc.breed','mc.interact','mc.ignite'].includes(op) && error?.code!=='cleanup_failed') { const stop=interrupted(op,record); if(stop) return stop; }
      if (error instanceof PortError && error.code === 'protection_refused') return result(op, 'failed', 'interrupted');
      if (['mc.eat','mc.torch','mc.sleep','mc.explore','mc.attack','mc.harvest','mc.till_sow','mc.craft','mc.smelt','mc.trade','mc.feed','mc.breed','mc.interact','mc.ignite'].includes(op) && error instanceof PortError && rejected.has(error.code)) return interrupted(op, record) ?? result(op, 'rejected', error.code);
      if (error instanceof PortError && error.code === 'not_in_claim') return interrupted(op, record) ?? result(op, 'rejected', 'not_in_claim');
      if (error instanceof PortError && error.code === 'not_here') return result(op, 'rejected', 'not_here');
      if (error instanceof PortError && error.code === 'deadline') return result(op, 'timed_out', 'deadline');
      if (error instanceof PortError && cancellations.has(error.code)) return result(op, 'cancelled', error.code);
      throw error; // In particular cleanup_failed must fence the endpoint.
    } finally { record.secondView?.close(); clearInterval(record.progressTimer); if (active === record) active = null; }
  }
  return {
    get closed() { return closed; },
    act(raw) {
      const request = clone(raw), op = request.method;
      checked(validateMessage('to_adapter', request));
      if (closed) return Promise.resolve(result(op, 'cancelled', 'disconnected'));
      if (bridge.port.quarantined) throw new PortError('cleanup_failed', 'port quarantined');
      if (request.params.body !== bodyId) return Promise.resolve(result(op, 'rejected', 'unknown_body'));
      const args = request.params.args;
      if (!sessionOps.includes(op) || (op === 'mc.query' && ['clear_path','owner','structure'].includes(args.what))) return Promise.resolve(result(op, 'rejected', 'unsupported'));
      if (op === 'mc.place' && (args.state !== undefined || args.orient !== undefined)) return Promise.resolve(result(op, 'rejected', 'unsupported'));
      if (op === 'mc.reply') {
        // Trusted private moderation+delivery service, not an LLM or public chat.
        // It must honor signal before dispatch and settle after all delivery I/O.
        const controller = new AbortController();
        const expiresAt = performance.now() + request.params.deadline_s * 1000;
        const expired = () => controller.signal.aborted || performance.now() >= expiresAt;
        const timer = setTimeout(() => controller.abort('deadline'), request.params.deadline_s * 1000);
        const pending = Promise.resolve().then(async () => {
          const o = observe();
          if (closed) return result(op, 'cancelled', 'disconnected');
          if (!live(o)) return result(op, 'rejected', o.own?.dead ? 'killed' : 'not_here');
          const allowed = permit(request, o);
          if (closed) return result(op, 'cancelled', 'disconnected');
          if (allowed !== true) return result(op, 'rejected', allowed);
          if (!linkedOwner(o)) return result(op, 'rejected', 'not_here');
          if (expired()) return result(op, 'timed_out', 'deadline');
          const answer = await reply({ text: args.text, owner: clone(owner), signal: controller.signal });
          if (closed) return result(op, 'cancelled', 'disconnected');
          if (expired()) return result(op, 'timed_out', 'deadline');
          if (answer?.code === 'moderation_dropped') return result(op, 'rejected', 'moderation_dropped');
          if (answer?.moderation === 'passed' && answer.shown === args.text) return result(op, 'done', 'shown', { shown: answer.shown, moderation: 'passed' });
          return result(op, 'failed', 'interrupted');
        }).finally(() => { clearTimeout(timer); replies.delete(controller); });
        replies.set(controller, pending);
        return pending;
      }
      if (op === 'mc.query') {
        const o = observe();
        if (closed) return Promise.resolve(result(op, 'cancelled', 'disconnected'));
        if (!live(o)) return Promise.resolve(result(op, 'rejected', o.own?.dead ? 'killed' : 'not_here'));
        const what = args.what;
        const key = what === 'nearest_blocks' ? 'blocks' : what;
        const data = what === 'inventory' ? inventory(o) : what === 'entities' ? entities(o, owner) : nearest(o);
        return Promise.resolve(result(op, 'done', 'queried', { what, [key]: data }));
      }
      if (op === 'mc.stop' && args.owner_stop_epoch !== undefined) return Promise.resolve(result(op, 'rejected', 'authority_revoked'));
      if (op === 'mc.stop') return (async () => {
        const o = observe();
        if (closed) return result(op, 'cancelled', 'disconnected');
        const allowed = permit(request, o);
        if (closed) return result(op, 'cancelled', 'disconnected');
        if (allowed !== true) return result(op, 'rejected', allowed);
        const record = active;
        if (record) record.reason = 'stopped';
        await bridge.port.stop();
        if (record) await record.promise;
        return result(op, 'done', 'stopped', { cancelled: record?.id ?? null });
      })();
      if (active) return Promise.resolve(result(op, 'rejected', 'busy'));
      const record = { id: request.id, expiresAt: performance.now() + request.params.deadline_s * 1000 };
      active = record; // Reserve before observation/policy callbacks or ANY await.
      record.promise = Promise.resolve().then(() => task(request, record));
      return record.promise;
    },
    announce(publish) {
      if (closed) return;
      emit = publish;
      const o = observe();
      if (closed) return;
      if (!live(o)) throw new Error('live body required for announcement');
      const data = state(o, owner, active?.id ?? null);
      event('mc.state', data, false); // Validate both before publishing either.
      event('body.appeared', { ...appeared, pos: pos(o.own.pos) });
      if (!closed) event('mc.state', data);
    },
    afterResult() {
      if (closed) return;
      const o = observe();
      if (closed) return;
      if (!live(o)) throw new Error('body unavailable for fresh state');
      event('mc.state', state(o, owner, active?.id ?? null));
    },
    close() {
      closed = true;
      if (active) active.reason = 'disconnected';
      for (const controller of replies.keys()) controller.abort('disconnected');
      return closing ??= (async () => {
        try {
          const settled = await Promise.allSettled([Promise.resolve().then(() => bridge.close()), active?.promise, ...replies.values()]);
          const failed = settled.find(x => x.status === 'rejected');
          if (failed) throw failed.reason;
        } finally { if (bridge.port.quarantined) throw new PortError('cleanup_failed', 'quarantined body cannot report released ownership'); }
      })();
    },
  };
}
