// Trusted reach profiles compose one perceived target and the pinned gentle goto.
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
import { watchNativeBlocks } from './native-block-changes.mjs';
import { runNativeExplore } from './survival-explore.mjs';
import { harvestLoadoutAllowed } from './survival-harvest.mjs';
import { safeFarmingItem } from './survival-till-sow.mjs';
const ripe={wheat:7,carrots:7,potatoes:7,beetroots:3};
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>a[k]===b[k]);
const distance=(a,b)=>Math.hypot(...['x','y','z'].map(k=>a[k]-b[k]));
const profileFor=op=>op==='mc.harvest'?'harvest-reach-v2':op==='mc.till_sow'?'till-sow-reach-v2':null;
export async function runWithTargetReach({op,survivalProfiles=[],bot,kernel,port,args,options,observe,inspect,mayBreak,nearOthers,run,
  now=()=>performance.now(),poll}) {
  if(!profileFor(op)||!survivalProfiles.includes(profileFor(op))) return run({observe});
  const loadoutAllowed=()=>{
    if(op==='mc.harvest')return harvestLoadoutAllowed(bot,args,survivalProfiles);
    const seed=args.seed?.replace(/^minecraft:/,'');
    if(!args.seed?.startsWith('minecraft:') || !['wheat_seeds','carrot','potato','beetroot_seeds'].includes(seed))return false;
    const hotbar=name=>bot.inventory.slots.slice(36,45).some(s=>s?.name===name && s.slot>=36 && s.slot<45 && bot.inventory.slots[s.slot]===s && safeFarmingItem(s));
    const hoe=bot.inventory.items().find(s=>/^(wooden|stone|iron|golden|diamond|netherite)_hoe$/.test(s.name));
    return !!hoe && hotbar(hoe.name) && hotbar(seed) && !bot.inventory.slots.slice(0,5).some(Boolean) && !bot.inventory.slots[45];
  };
  const live=()=>{
    if(now()>=options.expiresAt)throw new PortError('deadline','reach deadline expired');
    if(kernel.fenced||bot.health<=0||bot.interrupt_code||bot.currentWindow)throw new PortError('body_gone','reach actor unavailable');
    if(bot.vehicle||bot.usingHeldItem||bot.entity.elytraFlying)throw new PortError('unsupported','reach requires idle walking actor');
    if(!loadoutAllowed())throw new PortError('unsupported','reach requires admitted farming loadout');
  };
  if(!Number.isFinite(options.expiresAt)||typeof options.validateMovement!=='function')throw new PortError('unsupported','reach requires finite movement policy');
  live();
  if(!bot.entity.onGround)throw new PortError('out_of_reach','reach requires grounded admission');
  const origin=bot.entity.position.clone(),vector=p=>new origin.constructor(p.x,p.y,p.z);
  const initial=observe();live();
  const candidates=new Map();
  for(const b of [...(initial.near??[]),...(initial.view??[])].slice(0,8192)) {
    if(op==='mc.harvest'&&b.name!==args.crop)continue;
    const p=Object.fromEntries(['x','y','z'].map(k=>[k,Math.round(initial.own.pos[k]+b[`d${k}`])]));
    if(['x','y','z'].every(k=>Number.isSafeInteger(p[k]))&&distance(origin,p)<=16 && (op==='mc.harvest'||same(p,args)))candidates.set(JSON.stringify(p),p);
  }
  let target,snapshots;
  const cellsFor=p=>[p,{...p,y:p.y+(op==='mc.harvest'?-1:1)}];
  const authorize=p=>{live();const yes=options.validateEffect({...p});live();if(yes!==true)throw new PortError('not_in_claim','reach target policy revoked');};
  for(const p of [...candidates.values()].sort((a,b)=>distance(origin,a)-distance(origin,b)||a.x-b.x||a.y-b.y||a.z-b.z).slice(0,64)) {
    for(const c of cellsFor(p))authorize(c);
    const seen=inspect(p);live();
    if(!seen?.visible)continue;
    const native=cellsFor(p).map(c=>bot.blockAt(vector(c)));
    if(op==='mc.harvest' ? native[0]?.name!==args.crop||Number(native[0]?.getProperties().age)!==ripe[args.crop]||native[1]?.name!=='farmland' : !['dirt','grass_block','farmland'].includes(native[0]?.name)||native[1]?.name!=='air')continue;
    target=p;snapshots=native.map(b=>b.stateId);break;
  }
  if(!target) return {receipt:{status:'failed',code:op==='mc.harvest'?'none_found':'out_of_reach',cleanup:'released'},...(op==='mc.harvest'?{evidence:{changed:0,replanted:0}}:{})};
  let targetUpdated=false;
  const check=()=>{
    live();
    if(targetUpdated)throw new PortError('target_changed','reach target received a replacement update');
    for(const p of cellsFor(target))authorize(p);
    const seen=inspect(target);live();
    for(const p of cellsFor(target))authorize(p);
    if(op==='mc.till_sow') {
      if(typeof nearOthers!=='function')throw new PortError('unsupported','native farming custody required');
      if(nearOthers(bot,vector(target),4))throw new PortError('not_in_claim','reach near foreign build');
      live();
    }
    const native=cellsFor(target).map(c=>bot.blockAt(vector(c)));
    if(native.some((b,i)=>!b||b.stateId!==snapshots[i]))throw new PortError('target_changed','reach target identity changed');
    if(op==='mc.harvest'&&(typeof mayBreak!=='function'||mayBreak(bot,native[0])!==true))throw new PortError('target_changed','reach crop custody changed');
    live();
    if(typeof bot.world?.raycast!=='function')throw new PortError('unsupported','native reach LOS required');
    const eye=bot.entity.position.offset(0,1.62,0),delta=vector(target).offset(.5,.5,.5).minus(eye),d=delta.norm();
    const hit=d?bot.world.raycast(eye,delta.scaled(1/d),d):null;
    if(targetUpdated)throw new PortError('target_changed','reach target replaced during policy');
    if(!seen?.visible || (hit&&!same(hit.position,target)))throw new PortError('out_of_reach','reach lost ordinary target visibility');
  };
  const arrived=()=>{
    check();const seen=inspect(target);live();check();
    return bot.entity.onGround===true&&seen?.grounded===true&&seen.visible===true&&seen.distance<=4&&seen.eyeDistance<=4.5;
  };
  const unwatch=watchNativeBlocks(bot,p=>{if(cellsFor(target).some(c=>same(c,p.location)))targetUpdated=true;});
  try {
    check();
    const navigation=await runNativeExplore({bot,kernel,port,args:{distance:16,seconds:60},options:{...options,validateEffect:options.validateMovement},observe,
      reach:{target:{...target,y:op==='mc.till_sow'?target.y+1:target.y},check,arrived},now,...(poll?{poll}:{})});
    if(navigation.receipt.status!=='done')return navigation;
    if(!arrived())throw new PortError('out_of_reach','target not actually reached');
  } finally {unwatch();}
  // Restrict stationary harvest's dynamic candidate enumeration to this exact
  // admitted crop. No second walk or newly discovered field is implicit.
  const selectedObserve=()=>{
    const o=observe();live();
    const keep=b=>same(Object.fromEntries(['x','y','z'].map(k=>[k,Math.round(o.own.pos[k]+b[`d${k}`])])),target);
    return {...o,near:(o.near??[]).filter(keep),view:(o.view??[]).filter(keep)};
  };
  return run({observe:op==='mc.harvest'?selectedObserve:observe});
}
