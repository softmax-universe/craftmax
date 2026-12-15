// Narrow stationary gate, wooden-door and portal input. Never grant generic use/fire authority.
import {performance} from 'node:perf_hooks';
import {isDeepStrictEqual} from 'node:util';
import {PortError} from './task-port.mjs';
import {watchNativeBlocks} from './native-block-changes.mjs';
import {attachGuard} from './guard.mjs';
import {safeFarmingItem} from './survival-till-sow.mjs';
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>a[k]===b[k]);
const air=n=>['air','cave_air','void_air'].includes(n);
const gateName=n=>/^(oak|spruce|birch|jungle|acacia|dark_oak|pale_oak|mangrove|cherry|bamboo|crimson|warped)_fence_gate$/.test(n??'');
const doorName=n=>/^(oak|spruce|birch|jungle|acacia|dark_oak|pale_oak|mangrove|cherry|bamboo|crimson|warped)_door$/.test(n??'');
const pause=()=>new Promise(r=>setTimeout(r,20));
const motion=new Set(['position','position_look','look','flying']);
const mutations=new Set(['block_dig','window_click','craft_recipe_request','use_entity','use_item','set_creative_slot']);
export function portalCells(p,axis) {
 const at=(u,v)=>({x:p.x+(axis==='x'?u:0),y:p.y+v,z:p.z+(axis==='z'?u:0)});
 const interior=[],frame=[];
 for(let u=0;u<2;u++){frame.push(at(u,-1),at(u,3));for(let v=0;v<3;v++)interior.push(at(u,v));}
 for(let v=0;v<3;v++)frame.push(at(-1,v),at(2,v));
 return {interior,frame};
}
export function installInteractFence(bot,kernel) {
 if(kernel.interactFence)return;
 if(typeof bot.physics?.simulatePlayer!=='function')throw new PortError('unsupported','native physics gate required');
 kernel.interactFence=true;
 const simulate=bot.physics.simulatePlayer;
 bot.physics.simulatePlayer=function(...args){const s=simulate.apply(this,args),apply=s.apply;
  s.apply=function(target){const g=kernel.interactExecution;if(target===bot&&g){try{g.motion(s.pos);}catch(e){g.fail(e);bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
 for(const key of ['goto','setGoal']){const original=bot.pathfinder[key];bot.pathfinder[key]=function(...args){if(kernel.interactExecution&&args[0]!=null)throw new PortError('unsupported','interaction cannot navigate');return original.apply(this,args);};}
 const control=bot.setControlState;
 bot.setControlState=function(key,value){if(kernel.interactExecution&&value)throw new PortError('unsupported','interaction cannot move');return control.call(this,key,value);};
 const equip=bot.equip;
 bot.equip=function(item,destination){kernel.interactExecution?.equip(item,destination);return equip.call(this,item,destination);};
 const activate=bot.activateBlock;
 bot.activateBlock=function(block,...args){kernel.interactExecution?.input(block);return activate.call(this,block,...args);};
 const write=bot._client.write;
 bot._client.write=function(name,packet){const g=kernel.interactExecution;
  if(!g||(name==='block_dig'&&packet.status===5))return write.call(this,name,packet);
  if(motion.has(name)){try{g.motion(['position','position_look'].includes(name)?packet:bot.entity.position);}catch(e){g.fail(e);return;}}
  else if(name==='block_place')g.send(packet);
  else if(name==='held_item_slot')g.select(packet);
  else if(mutations.has(name))throw new PortError('unsupported','interaction has no extra mutation authority');
  return write.call(this,name,packet);
 };
}
export async function runNativeInteract({bot,kernel,op,args,options,inspect,nearOthers,protection=null,now=()=>performance.now(),poll=pause}) {
 if(!Number.isFinite(options.expiresAt)||typeof options.validateEffect!=='function'||typeof nearOthers!=='function')throw new PortError('unsupported','finite native policy required');
 if(kernel.fenced)throw new PortError('cleanup_failed','actor retired');
 if(kernel.interactExecution)throw new PortError('busy','interaction owns actor');
 const rejected=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
 // Preserve the existing open-state selector and evidence; no generic use authority.
 if(op==='mc.interact' && (typeof args.open!=='boolean' || Object.hasOwn(args,'action')))return rejected('unsupported');
 const ignite=op==='mc.ignite',origin=bot.entity.position.clone(),pos={x:args.x,y:args.y,z:args.z};
 const requestedOpen=args.open,dimension=bot.game.dimension;
 const vector=p=>new origin.constructor(p.x,p.y,p.z);
 const {interior,frame}=ignite?portalCells(pos,args.axis):{interior:[],frame:[]};
 const support=ignite?{...pos,y:pos.y-1}:pos,cells=ignite?[...interior,...frame]:[pos];
 let door=false,executionBound=false;const snapshots=new Map();
 let nativePending=false,failure,error,sent=false,confirmed=false,completed=false,initialState,initialName,initialProps,selectedSlot,damageBefore,damageConfirmed=false;
 const seen=new Map();
 const inventoryShape=s=>s?{name:s.name,count:s.count,nbt:s.nbt??null,components:s.components??[],removedComponents:s.removedComponents??[]}:null;
 const initialInventory=structuredClone(bot.inventory.slots.map(inventoryShape));
 const live=()=>{if(error)throw error;if(kernel.fenced||(executionBound&&kernel.interactExecution!==gate))throw new PortError('body_gone','interaction custody changed');if(now()>=options.expiresAt)throw new PortError('deadline','interaction expired');
  if(bot.game.dimension!==dimension||(ignite&&!['overworld','minecraft:overworld'].includes(bot.game.dimension)))throw new PortError('body_gone','interaction dimension changed');
  if(bot.game.gameMode!=='survival')throw new PortError('unsupported','interaction requires survival');
  if(bot.health<=0||bot.interrupt_code||bot.currentWindow)throw new PortError('body_gone','interaction actor unavailable');
  if(!bot.entity.onGround||bot.vehicle||bot.entity.elytraFlying||bot.usingHeldItem||origin.distanceTo(bot.entity.position)>1e-8||bot.getControlState?.('sneak'))throw new PortError('out_of_reach',`interaction requires stationary normal stance (ground=${bot.entity.onGround}, drift=${origin.distanceTo(bot.entity.position)}, use=${bot.usingHeldItem}, sneak=${bot.getControlState?.('sneak')})`);};
 const allowed=p=>{live();const yes=options.validateEffect({...p});live();if(yes!==true)throw new PortError('not_in_claim','interaction policy revoked');};
 const actorAllowed=()=>{for(let x=Math.floor(origin.x-.3);x<=Math.floor(origin.x+.3);x++)for(let y=Math.floor(origin.y)-1;y<=Math.floor(origin.y+1.8);y++)for(let z=Math.floor(origin.z-.3);z<=Math.floor(origin.z+.3);z++)allowed({x,y,z});};
 const safeTool=s=>s?.name==='flint_and_steel'&&s.count===1&&safeFarmingItem({...s,name:'iron_hoe'})&&!(s.components??[]).some(c=>c.type==='custom_name');
 const damage=s=>s?.components?.find(c=>c.type==='damage')?.data??s?.nbt?.value?.Damage?.value??0;
 const equipment=()=>{
  if(bot.inventory.slots.some((s,i)=>(door||i!==selectedSlot)&&!isDeepStrictEqual(inventoryShape(s),initialInventory[i])))throw new PortError('target_changed','unrelated inventory changed');
  if(bot.inventory.slots.slice(0,5).some(Boolean)||bot.inventory.slots[45])throw new PortError('unsupported','empty crafting/offhand required');
  if(ignite){const s=bot.inventory.slots[selectedSlot];if(!safeTool(s)||s.slot!==selectedSlot||bot.heldItem!==s||damage(s)!==damageBefore+(damageConfirmed?1:0))throw new PortError('unsupported','ignition tool changed');}
  else if(bot.heldItem)throw new PortError('unsupported','interaction requires empty hand');
 };
 const doorState=()=>{
  for(const p of cells){const b=bot.blockAt(vector(p)),s=snapshots.get(JSON.stringify(p)),props=b?.getProperties();
   if(!b||b.name!==initialName||(!sent&&b.stateId!==s.stateId)||!isDeepStrictEqual({...props,open:s.props.open},s.props)||typeof props.open!=='boolean')throw new PortError('target_changed','door changed');
  }
 };
 const check=()=>{
  for(const p of cells)allowed(p);actorAllowed();
  for(const p of door?cells:[support]){const view=inspect(p);live();
   if(!view?.visible||!Number.isFinite(view.distance)||view.distance>4||!Number.isFinite(view.eyeDistance)||view.eyeDistance>4.5)throw new PortError('out_of_reach','interaction requires perceived reachable target');}
  // Foreign-build admission is rechecked through the final send. After that
  // single input, generated portal cells must not be mistaken for new authority.
  if(!sent&&(door?cells:[pos]).some(p=>nearOthers(bot,vector(p),4)))throw new PortError('not_in_claim','interaction near foreign build');
  // No callback after this policy pass: re-read native blocks, stance, LOS and hand.
  for(const p of cells)allowed(p);actorAllowed();live();equipment();
  const target=bot.blockAt(vector(support));
  if(!target)throw new PortError('target_changed','interaction target unloaded');
  if(ignite){
   for(const p of frame)if(bot.blockAt(vector(p))?.name!=='obsidian')throw new PortError('target_changed','portal frame changed');
   for(const p of interior){const b=bot.blockAt(vector(p));if(!b||(!sent&&!air(b.name))||(sent&&!air(b.name)&&!(b.name==='nether_portal'&&b.getProperties().axis===args.axis)))throw new PortError('target_changed','portal interior changed');}
  }else if(door){
   doorState();
  }else {
   const props=target.getProperties();
   const facingOk=props.facing===initialProps.facing||(sent&&props.facing===({north:'south',south:'north',east:'west',west:'east'}[initialProps.facing]));
   if(target.name!==initialName||!gateName(target.name)||(!sent&&target.stateId!==initialState)||!facingOk||!isDeepStrictEqual({...props,open:initialProps.open,facing:initialProps.facing},initialProps))throw new PortError('target_changed','gate changed');
  }
  const occupied=p=>[bot.entity,...Object.values(bot.entities??{})].some(e=>{
   if(!e?.position||['item','experience_orb'].includes(e.name))return false;
   const q=e.position,w=(e.width??.6)/2,h=e.height??1.8;
   if(!['x','y','z'].every(k=>Number.isFinite(q[k]))||!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return true;
   return q.x+w>p.x&&q.x-w<p.x+1&&q.y+h>p.y&&q.y<p.y+1&&q.z+w>p.z&&q.z-w<p.z+1;
  });
  if((ignite?interior:cells).some(occupied))throw new PortError('occupied','interaction cell occupied');
  for(const p of door?cells:[support]){
  const eye=bot.entity.position.offset(0,1.62,0),aim=vector(p).offset(.5,ignite?1:.5,.5),delta=aim.minus(eye),d=delta.norm();
  const hit=d?bot.world.raycast(eye,delta.scaled(1/d),d+.01):null;
  if(!bot.blockAt(eye)||d>4.5||(hit&&!same(hit.position,p)))throw new PortError('out_of_reach','interaction occluded');
  }
  // Native LOS hooks can re-enter too: recheck both halves' authority and
  // vacancy after the last raycast, before the native packet is released.
  if(door){
   if(!sent&&cells.some(p=>nearOthers(bot,vector(p),4)))throw new PortError('not_in_claim','interaction near foreign build');
   for(const p of cells)allowed(p);actorAllowed();
   live();equipment();doorState();
   if(cells.some(occupied))throw new PortError('occupied','interaction cell occupied');
  }
 };
 // Snapshot policy-authorized target before installing any native execution.
 for(const p of cells)allowed(p);
 const first=bot.blockAt(vector(support));
 if(!ignite&&!gateName(first?.name)&&!doorName(first?.name))return rejected('unsupported');
 if(ignite&&(!['overworld','minecraft:overworld'].includes(bot.game.dimension)))return rejected('unsupported');
 initialState=first?.stateId;initialName=first?.name;initialProps=first?.getProperties();
 door=!ignite&&doorName(initialName);
 if(door){
  if(!['lower','upper'].includes(initialProps.half)||typeof initialProps.open!=='boolean'||typeof initialProps.powered!=='boolean'||!['north','south','east','west'].includes(initialProps.facing)||!['left','right'].includes(initialProps.hinge))return rejected('unsupported');
  const other={...pos,y:pos.y+(initialProps.half==='lower'?1:-1)};cells.push(other);
  allowed(other);const b=bot.blockAt(vector(other)),props=b?.getProperties();
  if(b?.name!==initialName||props?.half!==(initialProps.half==='lower'?'upper':'lower')||!isDeepStrictEqual({...props,half:initialProps.half},initialProps))return rejected('target_changed');
  snapshots.set(JSON.stringify(pos),{stateId:initialState,props:structuredClone(initialProps)});
  snapshots.set(JSON.stringify(other),{stateId:b.stateId,props:structuredClone(props)});
 }
 if(bot.currentWindow||bot.inventory.slots.slice(0,5).some(Boolean)||bot.inventory.slots[45])return rejected('unsupported');
 if(ignite){const s=bot.inventory.slots.slice(36,45).find(s=>safeTool(s)&&s.slot>=36&&s.slot<45&&damage(s)<63);if(!s)return rejected('missing_materials');selectedSlot=s.slot;damageBefore=damage(s);}
 else {if(bot.heldItem)return rejected('unsupported');selectedSlot=36+bot.quickBarSlot;}
 const gate={check,fail:e=>{error??=e;},
  motion(p){live();const snapshot={x:p.x,y:p.y,z:p.z};if(!['x','y','z'].every(k=>Number.isFinite(snapshot[k]))||origin.distanceTo(snapshot)>1e-8)throw new PortError('out_of_reach','interaction cannot move');check();if(!same(snapshot,p))throw new PortError('target_changed','motion mutated during policy');},
  equip(item,destination){for(const p of cells)allowed(p);actorAllowed();live();if(!ignite||destination!=='hand'||item!==bot.inventory.slots[selectedSlot]||!safeTool(item))throw new PortError('unsupported','unexpected interaction equipment');},
  select(p){const slot=p.slotId;for(const c of cells)allowed(c);actorAllowed();live();if(slot!==selectedSlot-36||p.slotId!==slot||!safeTool(bot.inventory.slots[selectedSlot]))throw new PortError('unsupported','unexpected interaction selection');},
  input(block){check();if(!same(block?.position,support)||block.stateId!==bot.blockAt(vector(support))?.stateId)throw new PortError('target_changed','unexpected interaction input');},
  send(p){const location={...p.location},direction=p.direction,hand=p.hand;check();
   if(sent||!same(location,support)||!same(p.location,location)||hand!==0||p.hand!==hand||direction!==1||p.direction!==direction)throw new PortError('unsupported','unexpected interaction packet');sent=true;}
 };
 const unwatch=watchNativeBlocks(bot,p=>{if(!sent)return;const b=first.constructor.fromStateId(p.type,0);
  if(ignite){if(interior.some(c=>same(c,p.location)))seen.set(JSON.stringify(p.location),b?.name==='nether_portal'&&b.getProperties().axis===args.axis);confirmed=interior.every(c=>seen.get(JSON.stringify(c))===true);}
  else if(door){const s=snapshots.get(JSON.stringify({x:p.location.x,y:p.location.y,z:p.location.z}));
   if(s)seen.set(JSON.stringify({x:p.location.x,y:p.location.y,z:p.location.z}),b?.name===initialName&&isDeepStrictEqual(b.getProperties(),{...s.props,open:requestedOpen}));
   confirmed=cells.every(c=>seen.get(JSON.stringify(c))===true);
  }else if(same(p.location,pos))confirmed=b?.name===initialName&&b.getProperties().open===requestedOpen;
 });
 const inventory=p=>{if(!sent||!ignite||p.windowId!==0)return;const s=Array.isArray(p.items)?p.items[selectedSlot]:p.slot===selectedSlot?p.item:undefined;if(s===undefined)return;
  const d=s?.components?.find(c=>c.type==='damage')?.data??0;damageConfirmed=s?.itemCount===1&&bot.registry.items[s.itemId]?.name==='flint_and_steel'&&d===damageBefore+1;
 };
 const playerInventory=p=>{if(p.slotId>=0&&p.slotId<9)inventory({windowId:0,slot:p.slotId+36,item:p.contents});};
 const guard=protection==='cogent-guard'?attachGuard(bot,()=>gate.fail(new PortError('protection_refused','server refused interaction')),{kind:'interact'}):null;
 kernel.interactExecution=gate;executionBound=true;
 bot._client.on('set_slot',inventory);bot._client.on('window_items',inventory);bot._client.on('set_player_inventory',playerInventory);
 const awaitNative=async(fn,validate=check)=>{
  validate();nativePending=true;let settled=false,fault;
  const pending=Promise.resolve().then(fn).then(()=>{settled=true;},e=>{fault=e;settled=true;});
  try{while(!settled){await Promise.race([pending,poll()]);validate();}}
  catch(e){
   // Give a refused lexical continuation a bounded chance to unwind. A held
   // continuation permanently retires the actor; never free it after a race.
   await Promise.race([pending,new Promise(r=>setTimeout(r,50))]);
   nativePending=!settled;throw e;
  }
  nativePending=false;if(fault)throw fault;validate();
 };
 try {
  if(ignite){await awaitNative(()=>bot.equip(bot.inventory.slots[selectedSlot],'hand'),()=>{for(const p of cells)allowed(p);actorAllowed();live();});}
  check();
  if(!ignite&&initialProps.open===requestedOpen)return {receipt:{status:'done',cleanup:'released'},evidence:{pos,open:requestedOpen,changed:0}};
  await awaitNative(()=>bot.lookAt(vector(support).offset(.5,ignite?1:.5,.5),true));
  await awaitNative(()=>bot.activateBlock(bot.blockAt(vector(support)),vector({x:0,y:1,z:0})));
  while(!confirmed||(ignite&&!damageConfirmed)){check();await poll();}
  check();
  if(door&&!cells.every(p=>bot.blockAt(vector(p))?.getProperties().open===requestedOpen))throw new PortError('target_changed','door state not confirmed');
  completed=true;
  return {receipt:{status:'done',cleanup:'released'},evidence:ignite?{pos,axis:args.axis,lit:true}:{pos,open:requestedOpen,changed:1}};
 } catch(e){failure=e;throw e;} finally {
  unwatch();guard?.close();bot._client.off('set_slot',inventory);bot._client.off('window_items',inventory);bot._client.off('set_player_inventory',playerInventory);
  bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;
  if(nativePending||(sent&&!completed)){
   kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled interaction actor');};kernel.interactExecution={check:deny,motion:deny,equip:deny,select:deny,input:deny,send:deny,fail:()=>{}};
   throw new PortError('cleanup_failed',`unconfirmed native interaction: ${failure?.message??'missing native evidence'}`);
  }
  if(kernel.interactExecution===gate)kernel.interactExecution=null;
 }
}
