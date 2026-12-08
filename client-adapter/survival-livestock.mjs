// Stationary hotbar-only native feeding. Love status is not an offspring claim.
import {performance} from 'node:perf_hooks';
import {PortError} from './task-port.mjs';
import {supportedComponents} from './components.mjs';
import {attachGuard} from './guard.mjs';
const foods={cow:['wheat'],sheep:['wheat'],pig:['carrot','potato','beetroot'],chicken:['wheat_seeds','beetroot_seeds','melon_seeds','pumpkin_seeds'],rabbit:['carrot','dandelion']};
const pause=()=>new Promise(r=>setTimeout(r,20));
const motion=new Set(['position','position_look','look','flying']);
const mutations=new Set(['block_place','block_dig','window_click','craft_recipe_request','use_item','set_creative_slot']);
export function installLivestockFence(bot,kernel) {
 if(kernel.livestockFence)return;
 if(typeof bot.physics?.simulatePlayer!=='function')throw new PortError('unsupported','native physics gate required');
 kernel.livestockFence=true;
 const simulate=bot.physics.simulatePlayer;
 bot.physics.simulatePlayer=function(...args){const s=simulate.apply(this,args),apply=s.apply;
  s.apply=function(target){const g=kernel.livestockExecution;if(target===bot&&g){try{g.motion(s.pos);}catch(e){g.fail(e);bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
 for(const key of ['goto','setGoal']){const original=bot.pathfinder[key];bot.pathfinder[key]=function(...args){if(kernel.livestockExecution&&args[0]!=null)throw new PortError('unsupported','feeding cannot navigate');return original.apply(this,args);};}
 const control=bot.setControlState;
 bot.setControlState=function(key,value){if(kernel.livestockExecution&&value)throw new PortError('unsupported','feeding cannot move');return control.call(this,key,value);};
 const equip=bot.equip;
 bot.equip=function(item,destination){kernel.livestockExecution?.equip(item,destination);return equip.call(this,item,destination);};
 const activate=bot.activateEntity;
 bot.activateEntity=function(entity,...args){kernel.livestockExecution?.target(entity);return activate.call(this,entity,...args);};
 const write=bot._client.write;
 bot._client.write=function(name,packet){const g=kernel.livestockExecution;
  if(!g || (name==='block_dig'&&packet.status===5))return write.call(this,name,packet);
  if(motion.has(name)){try{g.motion(['position','position_look'].includes(name)?packet:bot.entity.position);}catch(e){g.fail(e);return;}}
  else if(name==='use_entity')g.send(packet);
  else if(name==='held_item_slot')g.select(packet.slotId);
  else if(mutations.has(name))throw new PortError('unsupported','feeding has no extra mutation authority');
  return write.call(this,name,packet);
 };
}
export async function runNativeLivestock({bot,kernel,op,args,options,observe,nearOthers,protection=null,now=()=>performance.now(),poll=pause}) {
 if(typeof nearOthers!=='function'||typeof options.validateEffect!=='function'||!Number.isFinite(options.expiresAt))throw new PortError('unsupported','finite native policy required');
 if(kernel.livestockExecution)throw new PortError('busy','feeding owns actor');
 const rejected=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
 const count=op==='mc.breed'?2:1,origin=bot.entity.position.clone();
 const available=bot.inventory.items().filter(s=>foods[args.animal]?.includes(s.name)&&s.count>=count);
 if(!available.length)return rejected('missing_materials');
 const food=available.find(s=>s.slot>=36&&s.slot<45&&bot.inventory.slots[s.slot]===s&&supportedComponents(s));
 if(!food)return rejected('unsupported');
 const safeFood=s=>s?.name===food.name && s.slot>=36&&s.slot<45&&bot.inventory.slots[s.slot]===s&&supportedComponents(s);
 if(!safeFood(food)||bot.currentWindow||bot.inventory.slots.slice(0,5).some(Boolean)||bot.inventory.slots[45]||bot.game.gameMode!=='survival')return rejected('unsupported');
 if(!bot.entity.onGround)return rejected('out_of_reach');
 let error,target,sent=false,hearts=false,nativeCount,foodCount,fed=0;
 const live=()=>{if(error)throw error;if(now()>=options.expiresAt)throw new PortError('deadline','feeding deadline expired');
  if(bot.game.gameMode!=='survival')throw new PortError('unsupported','feeding requires survival mode');
  if(bot.health<=0||bot.interrupt_code||bot.currentWindow)throw new PortError('body_gone','feeding actor unavailable');
  if(bot.vehicle||bot.entity.elytraFlying||bot.usingHeldItem||!bot.entity.onGround||origin.distanceTo(bot.entity.position)>.05)throw new PortError('out_of_reach','feeding requires stationary actor');};
 const allowed=p=>{live();const yes=options.validateEffect({...p});live();if(yes!==true)throw new PortError('not_in_claim','feeding policy revoked');};
 const native=e=>{
  live();const keys=bot.registry.entitiesByName[e?.name]?.metadataKeys;
  const named=keys?.indexOf('custom_name'),baby=keys?.indexOf('baby');
  // Vanilla omits default metadata (null custom name, false baby) on spawn.
  if(!e||e!==target||bot.entities[e.id]!==e||e.name!==args.animal||e.type==='player'||named<0||baby<0||!keys||e.metadata?.[baby]===true||
   (e.metadata?.[named]!=null&&e.metadata[named]!==false&&e.metadata[named]?.present!==false)||e.vehicle!=null||e.leashHolder!=null||e.leashed===true)throw new PortError('target_changed','unsafe farm target');
  if(!Number.isFinite(e.width)||e.width<=0||e.width>2||!Number.isFinite(e.height)||e.height<=0||e.height>2||!['x','y','z'].every(k=>Number.isFinite(e.position?.[k])))throw new PortError('target_changed','unknown farm dimensions');
  if(origin.distanceTo(e.position)>2.75)throw new PortError('out_of_reach','farm target moved');
  const eye=bot.entity.position.offset(0,1.62,0),center=e.position.offset(0,e.height/2,0),delta=center.minus(eye),d=delta.norm();
  if(!bot.blockAt(eye)||!bot.blockAt(center)||(d&&bot.world.raycast(eye,delta.scaled(1/d),d)))throw new PortError('out_of_reach','farm target occluded');
 };
 const check=()=>{
  live();const o=observe();live();
  if(!o.connected||o.own?.dead||!(o.entities??[]).some(e=>e.id===target?.id&&e.name===args.animal&&e.visible===true&&e.loaded!==false&&!e.isPlayer))throw new PortError('out_of_reach','farm target not perceived');
  native(target);const at=target.position.clone(),actor=bot.entity.position.clone(),width=target.width,height=target.height;
  for(const [p,w,h]of [[at,width,height],[actor,.6,1.8]])
   for(let x=Math.floor(p.x-w/2);x<=Math.floor(p.x+w/2);x++)for(let y=Math.floor(p.y)-1;y<=Math.floor(p.y+h);y++)for(let z=Math.floor(p.z-w/2);z<=Math.floor(p.z+w/2);z++)allowed({x,y,z});
  if(nearOthers(bot,at.floored(),3))throw new PortError('not_in_claim','feeding near foreign build');
  native(target);
  if(at.distanceTo(target.position)>1e-8||actor.distanceTo(bot.entity.position)>1e-8||width!==target.width||height!==target.height)throw new PortError('target_changed','farm target changed during policy');
 };
 const held=()=>{if(!safeFood(bot.heldItem)||bot.heldItem.slot!==food.slot)throw new PortError('unsupported','feeding held item changed');};
 const herd=Object.values(bot.entities).filter(e=>e.name===args.animal).sort((a,b)=>origin.distanceTo(a.position)-origin.distanceTo(b.position)).slice(0,count);
 if(herd.length<count)return rejected('none_found');
 const gate={check,fail:e=>{error??=e;},
  motion(p){live();if(!['x','y','z'].every(k=>Number.isFinite(p[k]))||origin.distanceTo(p)>1e-8)throw new PortError('out_of_reach','feeding cannot move');check();},
  equip(item,destination){check();if(destination!=='hand'||item?.slot!==food.slot||!safeFood(item))throw new PortError('unsupported','feeding requires safe hotbar food');},
  select(slot){check();if(slot!==food.slot-36||!safeFood(bot.inventory.slots[food.slot]))throw new PortError('unsupported','unexpected feeding selection');},
  target(e){check();if(e!==target)throw new PortError('target_changed','unexpected feeding target');held();},
  send(p){const id=p.target,mouse=p.mouse,hand=p.hand;check();held();if(sent||id!==target.id||p.target!==id||mouse!==0||p.mouse!==mouse||hand!==0||p.hand!==hand)throw new PortError('unsupported','unexpected feeding packet');foodCount=bot.heldItem.count;sent=true;}
 };
 const status=p=>{if(sent&&p.entityId===target.id&&bot.entities[target.id]===target&&p.entityStatus===18)hearts=true;};
 const inventory=p=>{if(!sent||p.windowId!==0)return;const item=Array.isArray(p.items)?p.items[food.slot]:p.slot===food.slot?p.item:undefined;if(!Array.isArray(p.items)&&p.slot!==food.slot)return;nativeCount=item?.itemCount??0;if(item?.itemId!=null&&bot.registry.items[item.itemId]?.name!==food.name)nativeCount=NaN;};
 const playerInventory=p=>{if(p.slotId>=0&&p.slotId<=8)inventory({windowId:0,slot:p.slotId+36,item:p.contents});};
 kernel.livestockExecution=gate;
 const guard=protection==='cogent-guard'?attachGuard(bot,()=>gate.fail(new PortError('protection_refused','server refused feeding')),{kind:'breed'}):null;
 bot._client.on('entity_status',status);bot._client.on('set_slot',inventory);bot._client.on('window_items',inventory);bot._client.on('set_player_inventory',playerInventory);
 try {
  // Preflight the complete pair before consuming any food.
  for(const e of herd){target=e;check();}
  for(const e of herd){target=e;sent=false;hearts=false;nativeCount=undefined;const selected=bot.inventory.slots[food.slot];check();await bot.equip(selected,'hand');check();await bot.lookAt(e.position.offset(0,e.height/2,0),true);check();await bot.activateEntity(e);
   const end=Math.min(options.expiresAt,now()+1000);
   while((!hearts||nativeCount!==foodCount-1)&&now()<end){check();await poll();}
   check();if(!sent||!hearts||nativeCount!==foodCount-1)throw new PortError('cleanup_failed','unconfirmed feeding outcome');
   sent=false;fed++;
  }
  return {receipt:{status:'done',cleanup:'released'},evidence:{animal:args.animal,fed}};
 } finally {
  bot._client.off('entity_status',status);bot._client.off('set_slot',inventory);bot._client.off('window_items',inventory);bot._client.off('set_player_inventory',playerInventory);guard?.close();
  bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
  if(sent&&(!hearts||nativeCount!==foodCount-1)){kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled feeding executor');};kernel.livestockExecution={check:deny,motion:deny,equip:deny,select:deny,target:deny,send:deny,fail:()=>{}};throw new PortError('cleanup_failed','unconfirmed feeding outcome');}
  kernel.livestockExecution=null;
 }
}
