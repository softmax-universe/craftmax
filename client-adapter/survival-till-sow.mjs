// Stationary, hotbar-only wrapper around the pinned till_sow body act.
import { performance } from 'node:perf_hooks';
import { PortError } from './task-port.mjs';
import { supportedComponents } from './components.mjs';
import { watchNativeBlocks } from './native-block-changes.mjs';
const crops={wheat_seeds:'wheat',carrot:'carrots',potato:'potatoes',beetroot_seeds:'beetroots'};
const hoeName=name=>/^(wooden|stone|iron|golden|diamond|netherite)_hoe$/.test(name??'');
export function safeFarmingItem(s) {
  if(!hoeName(s?.name))return supportedComponents(s);
  if(s.count!==1)return false;
  // prismarine-item synthesizes legacy Damage NBT for ordinary native tools.
  const n=s.nbt;
  if(n && (n.type!=='compound'||!['','undefined'].includes(String(n.name))||Object.keys(n.value??{}).join(',')!=='Damage'||n.value.Damage?.type!=='int'||!Number.isSafeInteger(n.value.Damage.value)||n.value.Damage.value<0))return false;
  const components=s.components??[];
  if(!Array.isArray(components)||components.filter(c=>c?.type==='damage').length>1||components.some(c=>c?.type==='damage'&&(!Number.isSafeInteger(c.data)||c.data<0||Object.keys(c).some(k=>!['type','data'].includes(k)))))return false;
  return supportedComponents({...s,nbt:null,components:components.filter(c=>c.type!=='damage')});
}
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>a[k]===b[k]);
const pause=()=>new Promise(r=>setTimeout(r,20));
const motion=new Set(['position','position_look','look','flying']);
const forbidden=new Set(['block_dig','window_click','craft_recipe_request','use_entity','use_item','set_creative_slot']);
export function installTillSowFence(bot,kernel) {
  if(kernel.tillSowFence)return;
  if(typeof bot.physics?.simulatePlayer!=='function')throw new PortError('unsupported','native physics gate required');
  kernel.tillSowFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args){const s=simulate.apply(this,args),apply=s.apply;
    s.apply=function(target){const g=kernel.tillSowExecution;if(target===bot&&g){try{g.motion(s.pos);g.project(bot.entity.position,s.pos);}catch(e){g.fail(e);g.rollback();bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
  for(const key of ['goto','setGoal']){const original=bot.pathfinder[key];bot.pathfinder[key]=function(...args){if(kernel.tillSowExecution&&args[0]!=null)throw new PortError('unsupported','farming cannot navigate');return original.apply(this,args);};}
  const control=bot.setControlState;
  bot.setControlState=function(key,value){if(kernel.tillSowExecution&&value)throw new PortError('unsupported','farming cannot move');return control.call(this,key,value);};
  const equip=bot.equip;
  bot.equip=async function(item,destination){const g=kernel.tillSowExecution;if(g){item=await g.equip(item,destination);g.check();}return equip.call(this,item,destination);};
  for(const key of ['activateBlock','placeBlock']){const original=bot[key];bot[key]=function(...args){kernel.tillSowExecution?.input(key,...args);return original.apply(this,args);};}
  const write=bot._client.write;
  bot._client.write=function(name,packet){const g=kernel.tillSowExecution;
    if(!g||(name==='block_dig'&&packet.status===5))return write.call(this,name,packet);
    if(motion.has(name)){try{g.motion(['position','position_look'].includes(name)?packet:bot.entity.position);}catch(e){g.fail(e);g.rollback();return;}}
    else if(name==='block_place')g.send(packet);
    else if(name==='held_item_slot')g.select(packet.slotId);
    else if(forbidden.has(name))throw new PortError('unsupported','farming has no extra mutation authority');
    const result=write.call(this,name,packet);g.sent(name,packet);return result;
  };
}
export async function runNativeTillSow({bot,kernel,port,id,args,options,inspect,nearOthers,now=()=>performance.now(),poll=pause}) {
  if(typeof nearOthers!=='function'||typeof options.validateEffect!=='function'||!Number.isFinite(options.expiresAt))throw new PortError('unsupported','finite native policy required');
  if(kernel.tillSowExecution)throw new PortError('busy','farming owns actor');
  const rejected=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
  const seed=args.seed.replace(/^minecraft:/,'');if(!args.seed.startsWith('minecraft:')||!crops[seed])return rejected('unsupported');
  const soil={x:args.x,y:args.y,z:args.z},above={...soil,y:soil.y+1},origin=bot.entity.position.clone();
  const vector=p=>new origin.constructor(p.x,p.y,p.z);
  const hotbar=name=>bot.inventory.slots.slice(36,45).find(s=>s?.name===name&&s.slot>=36&&s.slot<45&&bot.inventory.slots[s.slot]===s&&safeFarmingItem(s));
  const hoe=bot.inventory.items().find(s=>hoeName(s.name));
  const seedStack=hotbar(seed);
  if(!hoe||!hotbar(hoe.name)||!seedStack||bot.currentWindow||bot.inventory.slots.slice(0,5).some(Boolean)||bot.inventory.slots[45])return rejected('unsupported');
  if(!bot.entity.onGround)return rejected('out_of_reach');
  let projection,unreconciled=false,lastSent=origin.clone();
  let error,soilState,tilled=false,sown=false,tillSent=false,sowSent=false,released=true,seedSlot,seedCount,nativeCount;
  const live=()=>{if(error)throw error;if(now()>=options.expiresAt)throw new PortError('deadline','farming deadline expired');
    if(bot.health<=0||bot.interrupt_code||bot.currentWindow)throw new PortError('body_gone','farming actor unavailable');
    if(bot.vehicle||bot.entity.elytraFlying||bot.usingHeldItem||origin.distanceTo(bot.entity.position)>.05)throw new PortError('out_of_reach','farming requires stationary actor');};
  const allowed=p=>{live();const yes=options.validateEffect({...p});live();if(yes!==true)throw new PortError('not_in_claim','farming policy revoked');};
  const actorAllowed=p=>{
    for(let x=Math.floor(Math.min(origin.x,p.x)-.3);x<=Math.floor(Math.max(origin.x,p.x)+.3);x++)
      for(let y=Math.floor(Math.min(origin.y,p.y))-1;y<=Math.floor(Math.max(origin.y,p.y)+1.8);y++)
        for(let z=Math.floor(Math.min(origin.z,p.z)-.3);z<=Math.floor(Math.max(origin.z,p.z)+.3);z++)allowed({x,y,z});
  };
  const check=()=>{
    allowed(soil);allowed(above);
    const v=inspect(soil),a=inspect(above);live();
    if(!v?.visible||!a?.visible||v.distance>4||v.eyeDistance>4.5||a.overlaps)throw new PortError('out_of_reach','farming requires perceived reachable soil');
    allowed(soil);allowed(above);
    if(nearOthers(bot,vector(soil),4))throw new PortError('not_in_claim','farming near foreign build');
    actorAllowed(bot.entity.position);live();const b=bot.blockAt(vector(soil)),top=bot.blockAt(vector(above));
    if(!b||(!tilled&&b.stateId!==soilState)||(tilled&&b.name!=='farmland'))throw new PortError('target_changed','farming soil changed');
    if(!top||(!sown&&top.name!=='air')||(sown&&top.name!==crops[seed]))throw new PortError('target_changed','planting cell changed');
    const eye=bot.entity.position.offset(0,1.62,0),delta=vector(soil).offset(.5,1,.5).minus(eye),d=delta.norm();
    const hit=d?bot.world.raycast(eye,delta.scaled(1/d),d):null;
    if(origin.distanceTo(vector(soil))>4||(hit&&!same(hit.position,soil)))throw new PortError('out_of_reach','farming soil occluded');
  };
  const held=name=>{if(bot.heldItem?.name!==name||!safeFarmingItem(bot.heldItem)||!bot.inventory.slots.slice(36,45).includes(bot.heldItem))throw new PortError('unsupported','farming held item changed');};
  const gate={check,fail:e=>{error??=e;},
    project(previous,next){projection={previous:previous.clone(),next:next.clone()};},
    sent(name,p){if(['position','position_look'].includes(name)){lastSent=vector(p);projection=null;}},
    rollback(){if(projection && bot.entity.position.distanceTo(projection.next)<1e-8){bot.entity.position=lastSent.clone();projection=null;}else if(bot.entity.position.distanceTo(lastSent)>1e-8)unreconciled=true;},
    motion(p){live();const q={x:p.x,y:p.y,z:p.z};if(!['x','y','z'].every(k=>Number.isFinite(q[k]))||origin.distanceTo(q)>.05)throw new PortError('out_of_reach','farming cannot move');actorAllowed(q);if(!same(q,p))throw new PortError('target_changed','motion changed during policy');},
    async equip(item,destination){check();if(destination!=='hand'||![hoe.name,seed].includes(item?.name))throw new PortError('unsupported','unexpected farming equipment');
      if(item.name===seed){while(!tilled){check();await poll();}check();}
      const selected=hotbar(item.name);if(!selected)throw new PortError('unsupported','farming requires safe hotbar stack');return selected;},
    select(slot){check();const item=bot.inventory.slots[36+slot];if(!Number.isInteger(slot)||slot<0||slot>8||!item||![hoe.name,seed].includes(item.name)||!safeFarmingItem(item))throw new PortError('unsupported','unexpected farming selection');},
    input(key,block,face){check();if(!same(block?.position,soil)||(key==='placeBlock'&&(!tilled||!same(face,{x:0,y:1,z:0}))))throw new PortError('target_changed','unexpected farming input');held(key==='activateBlock'?hoe.name:seed);},
    send(p){const location={...p.location},direction=p.direction,hand=p.hand;check();
      if(!same(location,soil)||!same(location,p.location)||direction!==1||p.direction!==direction||hand!==0||p.hand!==hand)throw new PortError('unsupported','unexpected farming packet');
      if(bot.heldItem?.name===hoe.name){held(hoe.name);if(tilled||tillSent)throw new PortError('unsupported','duplicate till');tillSent=true;}
      else {held(seed);if(!tilled||sowSent)throw new PortError('unsupported','unexpected sow');seedSlot=bot.heldItem.slot;seedCount=bot.heldItem.count;sowSent=true;}
    }
  };
  allowed(soil);allowed(above);
  const initial=bot.blockAt(vector(soil));if(!['dirt','grass_block','farmland'].includes(initial?.name))return rejected('unsupported');
  soilState=initial.stateId;tilled=initial.name==='farmland';
  kernel.tillSowExecution=gate;
  const unwatch=watchNativeBlocks(bot,p=>{const name=bot.registry.blocksByStateId[p.type]?.name;
    if(tillSent&&same(p.location,soil)&&name==='farmland')tilled=true;
    if(sowSent&&same(p.location,above)&&name===crops[seed])sown=true;
  });
  const inventory=p=>{if(p.windowId!==0||!sowSent)return;if(Array.isArray(p.items)){const item=p.items[seedSlot];nativeCount=item?.itemCount??0;if(item?.itemId!=null&&bot.registry.items[item.itemId]?.name!==seed)nativeCount=NaN;}
    else if(p.slot===seedSlot){nativeCount=p.item?.itemCount??0;if(p.item?.itemId!=null&&bot.registry.items[p.item.itemId]?.name!==seed)nativeCount=NaN;}};
  const playerInventory=p=>{if(p.slotId>=0&&p.slotId<=8)inventory({windowId:0,slot:p.slotId+36,item:p.contents});};
  bot._client.on('set_slot',inventory);bot._client.on('window_items',inventory);bot._client.on('set_player_inventory',playerInventory);
  try {check();released=false;
    const receipt=await port.run(id,'mc.till_sow',{...soil,seed},options);released=receipt.cleanup==='released';
    if(!released||port.quarantined)throw new PortError('cleanup_failed','farming executor not released');
    check();if(receipt.status!=='done')return {receipt};
    const end=Math.min(options.expiresAt,now()+750);
    while((!sown||nativeCount!==seedCount-1)&&now()<end){check();await poll();}
    check();if(!sowSent||!sown||nativeCount!==seedCount-1)return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
    return {receipt,evidence:{pos:soil,seed:args.seed}};
  } finally {unwatch();bot._client.off('set_slot',inventory);bot._client.off('window_items',inventory);bot._client.off('set_player_inventory',playerInventory);
    gate.rollback();
    bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
    const uncertainEffect=(tillSent&&!tilled)||(sowSent&&(!sown||nativeCount!==seedCount-1));
    if(!released||port.quarantined||unreconciled||uncertainEffect){kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled farming executor');};kernel.tillSowExecution={check:deny,motion:deny,equip:deny,select:deny,input:deny,send:deny,project:()=>{},rollback:()=>{},sent:()=>{},fail:()=>{}};
      if(unreconciled||uncertainEffect)throw new PortError('cleanup_failed',uncertainEffect?'unconfirmed native farming outcome':'unreconciled farming prediction');}
    else kernel.tillSowExecution=null;
  }
}
