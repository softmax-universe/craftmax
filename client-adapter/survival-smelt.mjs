// Carried-input/coal smelting. The pinned smeltItem and native furnace
// plugin own mechanics; this module grants no gathering, placement or travel.
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { PortError } from './task-port.mjs';
import { smeltOutput } from './survival-profiles.mjs';
// Resumable, slot-aware host path shares the portable journal; the legacy
// monolithic native path below retains its permanent interruption fence.
export { runSmeltBatch, initialFurnaceBatch, furnaceBatchStep } from './smelt-batch.mjs';
const movement=new Set(['position','position_look','look','flying']);
const forbidden=new Set(['block_dig','use_item','use_entity','held_item_slot','set_creative_slot','craft_recipe_request']);
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>a[k]===b[k]);
const plain=s=>!s||(!s.nbt&&!s.components?.length&&!s.removedComponents?.length);
const rawPlain=s=>!s?.itemCount||(!s.nbtData&&!s.components?.length&&!s.removeComponents?.length);
const amount=s=>s?.itemCount??0;
const counts=items=>{const m=new Map();for(const s of items??[])if(amount(s))m.set(s.itemId,(m.get(s.itemId)??0)+s.itemCount);return m;};
const fail=(code,text)=>{throw new PortError(code,text);};
// Native close returns ONLY the cursor, not furnace contents. Retained furnace
// material stays real; an interrupted transaction permanently fences the actor.
export function canReturnSmeltCursor(frame,registry,start=3,end=39) {
  const c=frame?.carriedItem;if(!amount(c))return true;
  if(!rawPlain(c))return false;
  const max=registry.items[c.itemId]?.stackSize;if(!Number.isSafeInteger(max)||max<1)return false;
  let room=0;for(const s of frame.items.slice(start,end))if(!amount(s))room+=max;else if(s.itemId===c.itemId&&rawPlain(s))room+=Math.max(0,max-s.itemCount);
  return room>=c.itemCount;
}
export function installSmeltFence(bot,kernel) {
  if(kernel.smeltFence)return;
  if(typeof bot.physics?.simulatePlayer!=='function'||typeof bot._syncWindow!=='function'||!bot.supportFeature('stateIdUsed'))fail('unsupported','native smelt synchronization required');
  kernel.smeltFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...args){const s=simulate.apply(this,args),apply=s.apply;s.apply=function(target){const g=kernel.smeltExecution;if(target===bot&&g){try{g.motion(s.pos);}catch(e){g.fail(e);bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
  for(const key of ['goto','setGoal']){const f=bot.pathfinder[key];bot.pathfinder[key]=function(...a){if(kernel.smeltExecution&&a[0]!=null)fail('unsupported','smelt cannot navigate');return f.apply(this,a);};}
  const control=bot.setControlState;
  bot.setControlState=function(k,v){if(kernel.smeltExecution&&v)fail('unsupported','smelt cannot move');return control.call(this,k,v);};
  for(const key of ['equip','craft','dig','placeBlock','attack','consume']){const f=bot[key];if(typeof f==='function')bot[key]=function(...a){if(kernel.smeltExecution)fail('unsupported','smelt has no hidden tool/world authority');return f.apply(this,a);};}
  const open=bot.openFurnace;
  bot.openFurnace=async function(block,...a){const g=kernel.smeltExecution;if(!g)return open.call(this,block,...a);g.open(block);const w=await open.call(this,block,...a);g.window(w);return w;};
  const transfer=bot.transfer;
  bot.transfer=async function(o){const g=kernel.smeltExecution;g?.transfer(o);const result=await transfer.call(this,o);await g?.settle();return result;};
  const putAway=bot.putAway;
  bot.putAway=async function(...a){const g=kernel.smeltExecution;const result=await putAway.apply(this,a);await g?.settle();return result;};
  const write=bot._client.write;
  bot._client.write=function(name,p){const g=kernel.smeltExecution;if(!g||(name==='block_dig'&&p.status===5))return write.call(this,name,p);
    if(movement.has(name)){try{g.motion(['position','position_look'].includes(name)?p:bot.entity.position);}catch(e){g.fail(e);return;}}
    else if(name==='window_click')g.click(p);
    else if(name==='block_place')g.activate(p);
    else if(name==='close_window')g.close(p);
    else if(forbidden.has(name))fail('unsupported','smelt has no world/equipment authority');
    return write.call(this,name,p);
  };
}
// inspect is ordinary bridge inspectBlock; mayBreak is the pinned custody rail
// (a protected furnace passes it only when placed by this body).
// Bridge MUST reserve/await kernel.smeltPromise around this entire function,
// include it in close(), call cancel(reason), and check() in validateAct.
export async function runNativeSmelt({bot,kernel,port,id,args,options,survivalProfiles=[],inspect,mayBreak,now=()=>performance.now()}) {
  if(!kernel.smeltFence||typeof inspect!=='function'||typeof mayBreak!=='function'||typeof options?.validateEffect!=='function'||!Number.isFinite(options.expiresAt))fail('unsupported','smelt fence and finite native policy required');
  if(kernel.fenced||kernel.smeltExecution)fail('busy','smelt actor owned or fenced');
  if(!args||Object.keys(args).some(k=>!['item','count'].includes(k))||typeof args.item!=='string'||!Number.isInteger(args.count)||args.count<1||args.count>64)fail('invalid_request','strict smelt item/count required');
  const reject=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
  const inputName=args.item.startsWith('minecraft:')?args.item.slice(10):'',outputName=smeltOutput(args.item,survivalProfiles)?.slice(10);
  const input=bot.registry.itemsByName[inputName],output=bot.registry.itemsByName[outputName],fuel=bot.registry.itemsByName.coal;
  if(!input||!output||!fuel)return reject('unsupported');
  // Only coal can be selected by the pinned fuel chooser in this inventory.
  const allowedIds=new Set([input.id,output.id,fuel.id]);
  if(bot.currentWindow||bot.inventory.selectedItem||bot.inventory.slots.slice(0,9).some(Boolean)||bot.inventory.slots[45]||!bot.inventory.slots.every(s=>plain(s)&&(!s||allowedIds.has(s.type)))||bot.inventory.slots.slice(9,45).filter(s=>!s).length<3||bot.heldItem||!bot.entity.onGround)return reject('unsupported');
  const origin=bot.entity.position.clone(),entity=bot.entity;
  let error,cancelled,target,facing,opened=false,activated=false,window,frame,playerFrame,frames=0,pending=false,cleaning=false,released=true,submitted=false,receipt,before;
  let inputDeposited=0,fuelDeposited=0,outputTaken=0,transfers=0;
  const fuelCount=Math.ceil(args.count/8);
  const live=()=>{if(error)throw error;if(cancelled)fail(cancelled,'smelt cancelled');if(now()>=options.expiresAt)fail('deadline','smelt deadline');if(bot.entity!==entity||bot.health<=0||bot.interrupt_code)fail('body_gone','smelt actor unavailable');if(playerFrame&&(playerFrame.items.slice(0,9).some(amount)||amount(playerFrame.items[45])))fail('unsupported','smelt actor equipment/grid changed');if(bot.inventory.slots.slice(0,9).some(Boolean)||bot.inventory.slots[45])fail('unsupported','smelt actor equipment/grid changed');if(!entity.onGround||entity.position.distanceTo(origin)>.000001||bot.vehicle||entity.elytraFlying||bot.usingHeldItem||bot.heldItem||bot.currentWindow&&bot.currentWindow!==window)fail('out_of_reach','smelt requires grounded stationary empty-hand actor');};
  const allowed=p=>{live();const yes=options.validateEffect({...p});if(yes&&typeof yes.then==='function')Promise.resolve(yes).catch(()=>{});live();if(yes!==true)fail('not_in_claim','smelt policy revoked');};
  const vector=p=>new origin.constructor(p.x,p.y,p.z);
  const native=()=>{if(!target)return;const b=bot.blockAt(vector(target));if(b?.name!=='furnace'||b.getProperties?.().facing!==facing||mayBreak(bot,b)!==true)fail('target_changed','furnace custody changed');
    const eye=entity.position.offset(0,1.62,0),delta=vector(target).offset(.5,.5,.5).minus(eye),d=delta.norm(),hit=d?bot.world.raycast(eye,delta.scaled(1/d),d):null;
    if(origin.distanceTo(target)>4||d>4.5||!hit||!same(hit.position,target))fail('out_of_reach','furnace must have native LOS');};
  let checking=false;
  const check=()=>{if(checking)fail('unsupported','reentrant smelt policy');checking=true;try{live();const at=entity.position.clone();
    for(let x=Math.floor(at.x-.3);x<=Math.floor(at.x+.3);x++)for(let y=Math.floor(at.y)-1;y<=Math.floor(at.y+1.8);y++)for(let z=Math.floor(at.z-.3);z<=Math.floor(at.z+.3);z++)allowed({x,y,z});
    if(target){allowed(target);const seen=inspect({...target});live();if(!seen?.visible||seen.block!=='furnace'||!Number.isFinite(seen.distance)||seen.distance>4||!Number.isFinite(seen.eyeDistance)||seen.eyeDistance>4.5)fail('out_of_reach','ordinary reached furnace required');allowed(target);native();}
    live();if(!same(at,entity.position))fail('target_changed','smelt actor changed in policy');
  }finally{checking=false;}};
  const gate={check,fail:e=>{error??=e;},cancel:reason=>{cancelled??=reason;},
    motion(p){if(!same(p,origin))fail('out_of_reach','smelt cannot move');if(!cleaning)check();},
    open(b){if(opened)fail('unsupported','smelt cannot reopen furnace');check();if(b?.name!=='furnace'||!['x','y','z'].every(k=>Number.isSafeInteger(b.position?.[k])))fail('unsupported','native furnace required');target={x:b.position.x,y:b.position.y,z:b.position.z};facing=b.getProperties?.().facing;check();opened=true;},
    activate(p){const copy=structuredClone(p);check();if(!opened||activated||window||!same(p.location,target)||p.hand!==0||!isDeepStrictEqual(copy,structuredClone(p)))fail('unsupported','unexpected furnace activation');activated=true;},
    window(w){window=w;check();if(!activated||w!==bot.currentWindow||w.type!=='minecraft:furnace'||w.inventoryStart!==3||w.inventoryEnd!==39||!frame||frame.windowId!==w.id||frame.items.length!==39||frame.items.slice(0,3).some(amount)||amount(frame.carriedItem)||!frame.items.every(rawPlain))fail('unsupported','owned furnace must be authoritatively empty');},
    transfer(o){check();if(o.window!==window||o.sourceStart!==3||o.sourceEnd!==39||o.destEnd!==o.destStart+1||![0,1].includes(o.destStart)||o.itemType!==(o.destStart===0?input.id:fuel.id)||o.count!==(o.destStart===0?args.count:fuelCount)||o.metadata!=null||o.nbt!=null||++transfers>2)fail('unsupported','unexpected smelt transfer');},
    click(p){
      const active=bot.currentWindow??bot.inventory;
      if(p.windowId===active.id&&p.slot===-999&&p.mode===5&&p.mouseButton===2&&p.changedSlots?.length===0&&p.stateId===-1)return;
      if(cleaning)fail('cleanup_failed','smelt cleanup permits only close/sync');
      const copy=structuredClone(p);check();if(!isDeepStrictEqual(copy,structuredClone(p))||!window||p.windowId!==window.id||!([0,1].includes(p.mode))||p.mode===1&&(p.slot>2||p.mouseButton!==0||amount(frame?.carriedItem))||![0,1].includes(p.mouseButton)||!Number.isInteger(p.slot)||p.slot<0||p.slot>=39||!frame||!frame.items.every(rawPlain)||!rawPlain(frame.carriedItem))fail('unsupported','unreconciled or unexpected furnace click');
      const s=frame.items[p.slot],c=frame.carriedItem;if([s,c].some(i=>amount(i)&&!allowedIds.has(i.itemId)))fail('unsupported','unrelated native furnace item');
      if(p.slot<2&&amount(c)){
        const wanted=p.slot===0?input.id:fuel.id,cap=p.slot===0?args.count:fuelCount;
        if(c.itemId!==wanted||amount(s)&&s.itemId!==wanted)fail('unsupported','wrong furnace destination');
        const moved=p.mouseButton===1?1:Math.min(c.itemCount,64-amount(s));
        const total=p.slot===0?inputDeposited:fuelDeposited;
        if(total+moved>cap)fail('unsupported','furnace transfer exceeds admitted cap');
        if(p.slot===0)inputDeposited+=moved;else fuelDeposited+=moved;
      }
      if(p.slot===2){if(amount(c)||p.mouseButton!==0||!amount(s)||s.itemId!==output.id||inputDeposited!==args.count||outputTaken+s.itemCount>args.count)fail('unsupported','unexpected native furnace output');outputTaken+=s.itemCount;}
      // Native transfer has lexical synchronous continuations and predicts its
      // own slots. Bound every effect using that same admitted prediction; a
      // real synchronization is mandatory before the next public transfer.
      for(const changed of p.changedSlots??[])frame.items[changed.location]=structuredClone(changed.item);
      frame.carriedItem=structuredClone(p.cursorItem);pending=true;
    },
    close(p){if(p.windowId===0){if(bot.currentWindow)fail('unsupported','wrong native close');return;}if(!window||p.windowId!==window.id)fail('unsupported','foreign native close');if(!cleaning)check();if(!frame||pending||!canReturnSmeltCursor(frame,bot.registry))fail('cleanup_failed','unsafe native cursor close');}
  };
  const onFrame=p=>{if(p.windowId===0){playerFrame=structuredClone(p);frames++;return;}if(opened&&(!window||p.windowId===window.id)){frame=structuredClone(p);pending=false;frames++;}};
  const onSlot=p=>{if(p.windowId===-1&&p.slot===-1){if(frame)frame.carriedItem=structuredClone(p.item);if(playerFrame)playerFrame.carriedItem=structuredClone(p.item);}else{const f=p.windowId===0?playerFrame:p.windowId===frame?.windowId?frame:null;if(f&&Number.isInteger(p.slot)&&p.slot>=0&&p.slot<f.items.length)f.items[p.slot]=structuredClone(p.item);}};
  const onPlayer=p=>{const s=p.slotId;if(!Number.isInteger(s)||s<0||s>40)return;const slot=s<9?s+36:s<36?s:s<40?44-s:45;onSlot({windowId:0,slot,item:p.contents});if(frame&&s<36){const n=s<9?s+30:s-6;frame.items[n]=structuredClone(p.contents);}};
  const onBlock=(old,b)=>{if(target&&same(b?.position,target)&&old?.name==='furnace'&&(b.name!=='furnace'||b.getProperties?.().facing!==facing))error??=new PortError('target_changed','furnace replaced');};
  kernel.smeltExecution=gate;bot._client.on('window_items',onFrame);bot._client.on('set_slot',onSlot);bot._client.on('set_player_inventory',onPlayer);bot.on('blockUpdate',onBlock);
  const sync=async w=>{const prior=frames,event=`setWindowItems:${w.id}`,listeners=new Set(bot.listeners(event));let timer,owned=[];
    const promise=bot._syncWindow(w);owned=bot.listeners(event).filter(f=>!listeners.has(f));
    try{await Promise.race([promise,new Promise((_,reject)=>{const start=performance.now();timer=setInterval(()=>{try{if(!cleaning)check();if(performance.now()-start>=1500)fail('cleanup_failed','native smelt sync timed out');}catch(e){reject(e);}},10);})]);if(frames===prior)fail('cleanup_failed','missing authoritative smelt frame');}
    finally{clearInterval(timer);for(const f of owned)bot.removeListener(event,f);}
  };
  gate.settle=async()=>{check();await sync(window);check();if(pending||amount(frame.carriedItem))fail('cleanup_failed','native smelt batch did not reconcile');};
  let completed=false;
  try{
    check();await sync(bot.inventory);check();
    if(!playerFrame||playerFrame.items.length!==46||playerFrame.items.slice(0,9).some(amount)||amount(playerFrame.items[45])||amount(playerFrame.carriedItem)||!playerFrame.items.every(s=>rawPlain(s)&&(!amount(s)||allowedIds.has(s.itemId))))return reject('unsupported');
    before=counts(playerFrame.items);if((before.get(input.id)??0)<args.count||(before.get(fuel.id)??0)<fuelCount)return reject('unsupported');
    submitted=true;released=false;receipt=await port.run(id,'mc.smelt',{item:inputName,count:args.count},options);released=receipt.cleanup==='released';
    if(!released||port.quarantined)fail('cleanup_failed','smelt executor not released');
    check();
    if(receipt.status!=='done')return {receipt};
    if(!window||!frame||pending||frame.items.slice(0,3).some(amount)||amount(frame.carriedItem)||inputDeposited!==args.count||fuelDeposited!==fuelCount||outputTaken!==args.count)fail('interrupted','native furnace result not proven');
    completed=true;
  }catch(e){error??=e;throw e;}finally{
    cleaning=true;
    try{
      if(!released||port.quarantined)fail('cleanup_failed','unreleased smelt executor');
      if(bot.currentWindow){await sync(bot.currentWindow);if(!frame||!canReturnSmeltCursor(frame,bot.registry))fail('cleanup_failed','no safe cursor capacity');await bot.closeWindow(bot.currentWindow);}
      await sync(bot.inventory);
      if(bot.currentWindow||!playerFrame||amount(playerFrame.carriedItem)||playerFrame.items.slice(0,9).some(amount)||amount(playerFrame.items[45])||!same(origin,entity.position))fail('cleanup_failed','unfinished native smelt custody');
      // An interrupted opened furnace may still be burning or retain materials.
      // Do not grant a fresh task access to either that menu or its native promise.
      if(submitted&&opened&&!completed)fail('cleanup_failed','interrupted furnace retained under permanent fence');
    }catch{kernel.fenced=true;const deny=()=>fail('cleanup_failed','unreconciled native smelt');kernel.smeltExecution={check:deny,cancel:()=>{},fail:()=>{},motion:deny,open:deny,window:deny,activate:deny,transfer:deny,click:deny,close:deny};}
    finally{bot._client.off('window_items',onFrame);bot._client.off('set_slot',onSlot);bot._client.off('set_player_inventory',onPlayer);bot.off('blockUpdate',onBlock);bot.clearControlStates();bot.jumpQueued=false;bot.jumpTicks=0;entity.velocity?.set(0,0,0);if(!kernel.fenced)kernel.smeltExecution=null;}
    if(kernel.fenced)fail('cleanup_failed',`native smelt cleanup failed${error?`: ${error.message}`:''}`);
  }
  cleaning=false;check();const after=counts(playerFrame.items),expected=new Map(before);expected.set(input.id,(expected.get(input.id)??0)-args.count);expected.set(output.id,(expected.get(output.id)??0)+args.count);expected.set(fuel.id,(expected.get(fuel.id)??0)-fuelCount);
  const exact=[...new Set([...expected.keys(),...after.keys()])].every(k=>(expected.get(k)??0)===(after.get(k)??0));
  if(!exact||!playerFrame.items.every(rawPlain))return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
  return {receipt,evidence:{item:`minecraft:${outputName}`,count:(after.get(output.id)??0)-(before.get(output.id)??0)}};
}
