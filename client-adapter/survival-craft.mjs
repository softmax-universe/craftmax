// Direct carried-material crafting. Pinned body/native plugin owns all clicks.
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { PortError } from './task-port.mjs';
const motion=new Set(['position','position_look','look','flying']);
const forbidden=new Set(['block_place','block_dig','use_item','use_entity','held_item_slot','set_creative_slot','craft_recipe_request']);
const same=(a,b)=>['x','y','z'].every(k=>a[k]===b[k]);
export function canReturnCraftItems(frame,registry,table=false) {
  const slots=structuredClone(frame.items.slice(table?10:9,table?46:45));
  for(const stack of [...frame.items.slice(1,table?10:5),frame.carriedItem]) {
    if(!stack?.itemCount)continue;
    if(!rawPlain(stack))return false;
    let n=stack.itemCount;
    const max=registry.items[stack.itemId]?.stackSize;
    if(!Number.isSafeInteger(max)||max<1)return false;
    for(const s of slots)if(s?.itemId===stack.itemId&&rawPlain(s)){const moved=Math.min(n,max-s.itemCount);n-=moved;s.itemCount+=moved;}
    while(n>0){const i=slots.findIndex(s=>!s?.itemCount);if(i<0)return false;const moved=Math.min(n,max);slots[i]={itemId:stack.itemId,itemCount:moved};n-=moved;}
  }
  return true;
}
const plain=s=>!s || (!s.nbt && !(s.components?.length) && !(s.removedComponents?.length));
const rawPlain=s=>!s?.itemCount || (!(s.components?.length)&&!(s.removeComponents?.length)&&!s.nbtData);
const counts=items=>{const r=new Map();for(const s of items??[])if(s?.itemCount)r.set(s.itemId,(r.get(s.itemId)??0)+s.itemCount);return r;};
export function installCraftFence(bot,kernel) {
  if(kernel.craftFence)return;
  if(typeof bot.physics?.simulatePlayer!=='function'||typeof bot._syncWindow!=='function'||!bot.supportFeature('stateIdUsed'))throw new PortError('unsupported','authoritative native inventory synchronization required');
  kernel.craftFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args){const s=simulate.apply(this,args),apply=s.apply;
    s.apply=function(target){const g=kernel.craftExecution;if(target===bot&&g){try{g.motion(s.pos);g.project(bot.entity.position,s.pos);}catch(e){g.fail(e);g.rollback();bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
  for(const key of ['goto','setGoal']){const f=bot.pathfinder[key];bot.pathfinder[key]=function(...a){if(kernel.craftExecution&&a[0]!=null)throw new PortError('unsupported','craft cannot navigate');return f.apply(this,a);};}
  const control=bot.setControlState;
  bot.setControlState=function(k,v){if(kernel.craftExecution&&v)throw new PortError('unsupported','craft cannot move');return control.call(this,k,v);};
  const craft=bot.craft;
  bot.craft=function(recipe,count,table){kernel.craftExecution?.recipe(recipe,count,table);return craft.call(this,recipe,count,table);};
  const activate=bot.activateBlock;
  if(typeof activate==='function')bot.activateBlock=function(...args){
    const g=kernel.craftExecution;if(!g)return activate.apply(this,args);
    // Pinned craftOnce does not await activateBlock. Own its rejection without
    // inventing windowOpen: task validation cancels the still-waiting executor,
    // and failed unwind permanently quarantines it instead of crashing Node.
    const pending=Promise.resolve().then(()=>activate.apply(this,args));
    pending.catch(e=>g.fail(e));return pending;
  };
  const write=bot._client.write;
  bot._client.write=function(name,p){const g=kernel.craftExecution;
    if(!g||(name==='block_dig'&&p.status===5))return write.call(this,name,p);
    if(motion.has(name)){try{g.motion(['position','position_look'].includes(name)?p:bot.entity.position);}catch(e){g.fail(e);g.rollback();return;}}
    else if(name==='window_click')g.click(p);
    else if(name==='close_window')g.close(p);
    else if(name==='block_place')g.activate(p);
    else if(forbidden.has(name))throw new PortError('unsupported','craft has no world/equipment authority');
    const answer=write.call(this,name,p);g.sent(name,p);return answer;
  };
}
export async function runNativeCraft({bot,kernel,port,id,args,options,survivalProfiles=[],inspect,mayBreak,now=()=>performance.now()}) {
  if(typeof options.validateEffect!=='function'||!Number.isFinite(options.expiresAt))throw new PortError('unsupported','finite craft policy required');
  if(kernel.craftExecution)throw new PortError('busy','craft owns actor');
  const reject=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
  if(!args.item.startsWith('minecraft:'))return reject('unsupported');
  const item=bot.registry.itemsByName[args.item.slice(10)];
  if(!item||bot.currentWindow||bot.inventory.selectedItem||bot.inventory.slots.slice(0,9).some(Boolean)||bot.inventory.slots[45]||!bot.inventory.slots.every(plain)||bot.inventory.slots.slice(9,45).filter(s=>!s).length<5)return reject('unsupported');
  if(!bot.entity.onGround)return reject('out_of_reach');
  const origin=bot.entity.position.clone(),vector=p=>new origin.constructor(p.x,p.y,p.z);
  let error,projection,lastSent=origin.clone(),unreconciled=false,cleaning=false,released=true,frame,frames=0,pending=false,clicks=0,results=0,chosen,repetitions=0,before,expected,outcome;
  let tableTarget,tableWindow,tableId,opening=false,usingTable=false,tableOpened=false;
  const tableActor=()=>Number.isInteger(bot.quickBarSlot)&&bot.quickBarSlot>=0&&bot.quickBarSlot<9&&!bot.heldItem&&!bot.inventory.slots[36+bot.quickBarSlot]&&!bot.inventory.slots.slice(5,9).some(Boolean)&&!bot.inventory.slots[45]&&typeof bot.getControlState==='function'&&!bot.getControlState('sneak')&&(!frame||!frame.items[(frame.windowId===0?36:37)+bot.quickBarSlot]?.itemCount);
  const live=()=>{if(error)throw error;if(now()>=options.expiresAt)throw new PortError('deadline','craft deadline expired');
    if(bot.interrupt_code||bot.health<=0)throw new PortError('body_gone','craft actor unavailable');
    if(usingTable&&!tableActor())throw new PortError('unsupported','table interaction requires empty hand and no sneak');
    if(bot.currentWindow&&bot.currentWindow!==tableWindow||bot.vehicle||bot.entity.elytraFlying||bot.usingHeldItem||origin.distanceTo(bot.entity.position)>.05)throw new PortError('out_of_reach','craft requires stationary actor');};
  const check=()=>{live();const p=bot.entity.position.clone();for(let x=Math.floor(Math.min(origin.x,p.x)-.3);x<=Math.floor(Math.max(origin.x,p.x)+.3);x++)for(let y=Math.floor(Math.min(origin.y,p.y))-1;y<=Math.floor(Math.max(origin.y,p.y)+1.8);y++)for(let z=Math.floor(Math.min(origin.z,p.z)-.3);z<=Math.floor(Math.max(origin.z,p.z)+.3);z++){
    const yes=options.validateEffect({x,y,z});live();if(yes!==true)throw new PortError('not_in_claim','craft policy revoked');
  }
    if(tableTarget){
      const allowed=()=>{const yes=options.validateEffect({...tableTarget});live();if(yes!==true)throw new PortError('not_in_claim','table policy revoked');};
      allowed();const seen=inspect({...tableTarget});live();allowed();
      const b=bot.blockAt(vector(tableTarget)),eye=bot.entity.position.offset(0,1.62,0),delta=vector(tableTarget).offset(.5,.5,.5).minus(eye),d=delta.norm(),hit=d?bot.world.raycast(eye,delta.scaled(1/d),d):null;
      if(!seen?.visible||seen.block!=='crafting_table'||!Number.isFinite(seen.distance)||seen.distance>4||!Number.isFinite(seen.eyeDistance)||seen.eyeDistance>4.5||b?.name!=='crafting_table'||mayBreak(bot,b)!==true||d>4.5||!hit||!same(hit.position,tableTarget))throw new PortError('out_of_reach','reached visible owned table required');
    }
    live();if(!same(p,bot.entity.position))throw new PortError('target_changed','craft actor changed during policy');};
  const gate={check,fail:e=>{error??=e;},
    project(previous,next){projection={previous:previous.clone(),next:next.clone()};},
    rollback(){if(projection&&bot.entity.position.distanceTo(projection.next)<1e-8){bot.entity.position=lastSent.clone();projection=null;}else if(bot.entity.position.distanceTo(lastSent)>1e-8)unreconciled=true;},
    motion(p){const q={x:p.x,y:p.y,z:p.z};if(!['x','y','z'].every(k=>Number.isFinite(q[k]))||origin.distanceTo(q)>.05)throw new PortError('out_of_reach','craft cannot move');
      if(cleaning){if(!same(q,lastSent))throw new PortError('out_of_reach','craft cleanup cannot move');return;}
      check();for(let x=Math.floor(Math.min(origin.x,q.x)-.3);x<=Math.floor(Math.max(origin.x,q.x)+.3);x++)for(let y=Math.floor(Math.min(origin.y,q.y))-1;y<=Math.floor(Math.max(origin.y,q.y)+1.8);y++)for(let z=Math.floor(Math.min(origin.z,q.z)-.3);z<=Math.floor(Math.max(origin.z,q.z)+.3);z++){
        const yes=options.validateEffect({x,y,z});live();if(yes!==true)throw new PortError('not_in_claim','craft motion policy revoked');
      }if(!same(q,p))throw new PortError('target_changed','craft motion changed during policy');},
    sent(name,p){if(['position','position_look'].includes(name)){lastSent=vector(p);projection=null;}},
    recipe(r,n,t){check();if(!chosen||results>=repetitions||Boolean(t)!==usingTable||n!==1||!isDeepStrictEqual(structuredClone(r),chosen))throw new PortError('unsupported','craft recipe changed or requested hidden table');
      if(usingTable){if(t?.name!=='crafting_table'||!['x','y','z'].every(k=>Number.isSafeInteger(t.position?.[k]))||tableTarget&&!same(tableTarget,t.position))throw new PortError('unsupported','unexpected crafting table');tableTarget={x:t.position.x,y:t.position.y,z:t.position.z};check();}
    },
    activate(p){const packet=structuredClone(p);check();if(cleaning||!usingTable||!tableTarget||opening||bot.currentWindow||p.hand!==0||!same(p.location??{},tableTarget)||!isDeepStrictEqual(packet,structuredClone(p)))throw new PortError('unsupported','unexpected table activation');opening=true;tableOpened=true;tableId=undefined;},
    click(p){
      // Native _syncWindow is a no-op drag-end, never an outside drop click.
      if(p.windowId===(bot.currentWindow??bot.inventory).id&&p.slot===-999&&p.mode===5&&p.mouseButton===2&&p.changedSlots?.length===0)return;
      if(cleaning)throw new PortError('cleanup_failed','only native close/sync allowed in cleanup');
      const packet=structuredClone(p);check();if(!isDeepStrictEqual(packet,p))throw new PortError('target_changed','craft packet changed during policy');if(pending||!chosen||p.windowId!==(usingTable?tableWindow?.id:0)||frame?.windowId!==p.windowId||p.mode!==0||![0,1].includes(p.mouseButton)||!Number.isInteger(p.slot)||!(p.slot>=0&&p.slot<=(usingTable?9:4)||p.slot>=(usingTable?10:9)&&p.slot<=(usingTable?45:44)))throw new PortError('unsupported','unexpected craft click');
      if(!frame||!frame.items.every(rawPlain)||!rawPlain(frame.carriedItem))throw new PortError('unsupported','complex native inventory');
      const allowed=new Set(chosen.delta.map(d=>d.id));
      const source=frame.items[p.slot],cursor=frame.carriedItem;
      if([source,cursor].some(s=>s?.itemCount&&!allowed.has(s.itemId)))throw new PortError('unsupported','unrelated craft inventory');
      if(p.slot===0){if(results>=repetitions||p.mouseButton!==0||!source?.itemCount||source.itemId!==chosen.result.id||source.itemCount!==chosen.result.count||cursor?.itemCount)throw new PortError('target_changed','native craft result changed');results++;}
      clicks++;pending=true;
    },
    close(p){if(p.windowId!==0&&p.windowId!==tableWindow?.id)throw new PortError('unsupported','craft cannot close foreign window');if(!cleaning)check();if(p.windowId!==0){if(!frame||pending||!canReturnCraftItems(frame,bot.registry,true))throw new PortError('cleanup_failed','unsafe table close');opening=false;}}
  };
  const native=p=>{if(p.windowId!==0){if(!opening||tableId!=null&&p.windowId!==tableId)return;
      if(tableId==null&&(p.windowId!==tableWindow?.id||p.items.length!==46||p.items.slice(0,10).some(s=>s?.itemCount)||p.carriedItem?.itemCount))error??=new PortError('unsupported','authoritatively empty native table required');tableId=p.windowId;}
    if(p.windowId===0&&bot.currentWindow)return;
    frame=structuredClone(p);frames++;pending=false;};
  const onWindow=w=>{if(!usingTable||!opening)return;
    tableWindow=w;try{check();if(w!==bot.currentWindow||w.type!=='minecraft:crafting'||w.inventoryStart!==10||w.inventoryEnd!==46)throw new PortError('unsupported','native crafting table required');}catch(e){error??=e;}};
  const slot=p=>{if(!frame)return;
    if(p.windowId===-1&&p.slot===-1)frame.carriedItem=structuredClone(p.item);
    else if(p.windowId===frame.windowId&&Number.isInteger(p.slot)&&p.slot>=0&&p.slot<46)frame.items[p.slot]=structuredClone(p.item);
  };
  const playerSlot=p=>{const s=p.slotId;if(!Number.isInteger(s)||s<0||s>40)return;
    const player=s<9?s+36:s<36?s:s<40?44-s:45;
    if(frame?.windowId!==0){if(s<36)slot({windowId:frame?.windowId,slot:player+1,item:p.contents});else if(p.contents?.itemCount)error??=new PortError('unsupported','craft equipment changed');}
    else slot({windowId:0,slot:player,item:p.contents});};
  kernel.craftExecution=gate;bot._client.on('window_items',native);bot._client.on('set_slot',slot);bot._client.on('set_player_inventory',playerSlot);bot.on('windowOpen',onWindow);
  const sync=async()=>{
    const window=bot.currentWindow??bot.inventory,prior=frames,event=`setWindowItems:${window.id}`,listeners=new Set(bot.listeners(event));
    // Pinned _syncWindow sends exactly one no-op then awaits once(). Its once
    // timeout option is incompatible with this installed promise utility. Bound
    // that read, remove only its owned waiter, and never fabricate an event.
    let timer,owned=[];
    const pendingSync=bot._syncWindow(window);
    owned=bot.listeners(event).filter(f=>!listeners.has(f));
    try {await Promise.race([pendingSync,new Promise((_,reject)=>{
      const start=performance.now();timer=setInterval(()=>{try{if(!cleaning)check();if(performance.now()-start>=1500)throw new PortError('cleanup_failed','native craft sync did not settle');}catch(e){reject(e);}},10);
    })]);if(frames===prior||!frame)throw new PortError('cleanup_failed','missing authoritative craft frame');}
    finally{clearInterval(timer);for(const f of owned)bot.removeListener(event,f);}
  };
  try {
    check();await sync();check();
    if(frame.carriedItem?.itemCount||frame.items.slice(0,9).some(s=>s?.itemCount)||frame.items[45]?.itemCount||!frame.items.every(rawPlain))return reject('unsupported');
    before=counts(frame.items);
    let recipes=bot.recipesFor(item.id,null,args.count,null);
    if(!recipes.length&&survivalProfiles.includes('craft-table-v2')&&/^(?:(?:wooden|stone|iron|golden|diamond)_(?:pickaxe|axe|shovel|hoe|sword)|furnace|chest)$/.test(item.name)&&typeof inspect==='function'&&typeof mayBreak==='function'){
      recipes=bot.recipesFor(item.id,null,args.count,true);usingTable=true;
    }
    chosen=recipes.find(r=>Boolean(r.requiresTable)===usingTable&&!r.outShape&&r.result.id===item.id&&r.delta.every(d=>Number.isSafeInteger(d.id)&&Number.isSafeInteger(d.count)));
    if(!chosen)return reject('unsupported');
    if(usingTable&&!tableActor())return reject('unsupported');
    chosen=structuredClone(chosen);
    repetitions=Math.ceil(args.count/chosen.result.count);expected=new Map(before);
    for(const d of chosen.delta)expected.set(d.id,(expected.get(d.id)??0)+d.count*repetitions);
    released=false;
    const receipt=await port.run(id,'mc.craft',{item:item.name,count:args.count},options);released=receipt.cleanup==='released';
    if(!released||port.quarantined)throw new PortError('cleanup_failed','craft executor not released');
    check();await sync();check();
    if(receipt.status!=='done')return {receipt};
    outcome={receipt};
  } finally {
    // Retain actor ownership until the pinned executor has unwound. A real menu
    // close returns unfinished grid/cursor stacks; never manufacture corrections.
    cleaning=true;
    try {
      if(!released||port.quarantined)throw new Error('unreleased craft');
      await sync();if(!canReturnCraftItems(frame,bot.registry,Boolean(bot.currentWindow)))throw new Error('no safe capacity to return unfinished craft');
      await bot.closeWindow(bot.currentWindow??bot.inventory);await sync();
      if(bot.currentWindow||frame.carriedItem?.itemCount||frame.items.slice(0,5).some(s=>s?.itemCount))throw new Error('unfinished native craft grid/cursor');
      gate.rollback();if(unreconciled)throw new Error('unreconciled craft motion');
      // The pinned craft plugin can retain its lexical table-window reference
      // when its synchronous error-close is denied. Closing the real menu here
      // returns materials, but cannot reset that private continuation. Retire
      // interrupted opened-table actors; never claim a fresh safe native solver.
      if(tableOpened&&!outcome)throw new Error('interrupted native table actor retired');
    } catch {
      kernel.fenced=true;const deny=()=>{throw new PortError('cleanup_failed','unreconciled native craft');};
      kernel.craftExecution={check:deny,recipe:deny,click:deny,close:deny,activate:deny,motion:deny,rollback:()=>{},project:()=>{},sent:()=>{},fail:()=>{}};
    } finally {
      bot._client.off('window_items',native);bot._client.off('set_slot',slot);bot._client.off('set_player_inventory',playerSlot);bot.off('windowOpen',onWindow);bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;bot.entity.velocity?.set(0,0,0);
      if(!kernel.fenced)kernel.craftExecution=null;
    }
    if(kernel.fenced)throw new PortError('cleanup_failed','native craft cleanup failed');
  }
  cleaning=false;check();
  const after=counts(frame.items);
  const exact=[...new Set([...expected.keys(),...after.keys()])].every(k=>(expected.get(k)??0)===(after.get(k)??0));
  const n=(after.get(item.id)??0)-(before.get(item.id)??0);
  if(!clicks||results!==repetitions||!exact||n<args.count||!frame.items.every(rawPlain)||frame.carriedItem?.itemCount||frame.items.slice(0,9).some(s=>s?.itemCount)||frame.items[45]?.itemCount)return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
  return {...outcome,evidence:{item:args.item,count:n}};
}
