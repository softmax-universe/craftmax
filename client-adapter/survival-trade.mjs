// Narrow stationary, plain-stack merchant profile. Native pinned body owns clicks.
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { PortError } from './task-port.mjs';
const motion=new Set(['position','position_look','look','flying']);
const same=(a,b)=>['x','y','z'].every(k=>a[k]===b[k]);
const plain=s=>!s||(!s.nbt&&!s.nbtData&&!s.components?.length&&!s.removedComponents?.length&&!s.removeComponents?.length);
const stack=(s,count=s?.count)=>{
  if(!s||!plain(s)||!Number.isSafeInteger(count)||count<1||count>64)throw new PortError('unsupported','plain bounded merchant stacks required');
  return {item:`minecraft:${s.name}`,count};
};
export function merchantOffers(window) {
  if(!Array.isArray(window?.trades)||window.trades.length>64)throw new PortError('unsupported','bounded native offers required');
  return window.trades.map((t,index)=>({index,give:[stack(t.inputItem1,t.realPrice),...(t.hasItem2?[stack(t.inputItem2)]:[])],get:stack(t.outputItem),remaining:t.tradeDisabled?0:Math.max(0,t.maximumNbTradeUses-t.nbTradeUses)}));
}
export function tradeDelta(before,after) {
  const counts=items=>{const r=new Map();for(const s of items)if(s){const v=stack(s);r.set(v.item,(r.get(v.item)??0)+v.count);}return r;};
  const a=counts(before),b=counts(after);
  return [...new Set([...a.keys(),...b.keys()])].sort().flatMap(item=>{const count=(b.get(item)??0)-(a.get(item)??0);return count?[{item,count}]:[];});
}
export const offerDelta=offer=>tradeDelta(offer.give.map(s=>({name:s.item.slice(10),count:s.count})),[{name:offer.get.item.slice(10),count:offer.get.count}]);
// The pinned task checks inputItem1.count, while Mineflayer executes realPrice.
// Translate only the task's read view; never mutate native offers or inventory.
export function merchantTaskWindow(window) {
  return new Proxy(window,{get(target,key){
    if(key==='trades')return target.trades.map(t=>({...t,inputItem1:{...t.inputItem1,count:t.realPrice}}));
    const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
}
export function installTradeFence(bot,kernel) {
  if(kernel.tradeFence)return;
  if(typeof bot.physics?.simulatePlayer!=='function'||typeof bot.pathfinder?.goto!=='function'||typeof bot.setControlState!=='function'||typeof bot._syncWindow!=='function'||!bot.supportFeature('stateIdUsed'))throw new PortError('unsupported','native inventory and motion custody required');
  kernel.tradeFence=true;
  const simulate=bot.physics.simulatePlayer;
  bot.physics.simulatePlayer=function(...a){const s=simulate.apply(this,a),apply=s.apply;s.apply=function(target){const g=kernel.tradeExecution;if(target===bot&&g){try{g.motion(s.pos);g.project(s.pos);}catch(e){g.fail(e);g.rollback();bot.entity.velocity?.set(0,0,0);return;}}return apply.call(this,target);};return s;};
  for(const key of ['goto','setGoal']){const f=bot.pathfinder[key];bot.pathfinder[key]=function(...a){if(kernel.tradeExecution&&a[0]!=null)throw new PortError('unsupported','trade cannot navigate');return f.apply(this,a);};}
  const control=bot.setControlState;
  bot.setControlState=function(k,v){if(kernel.tradeExecution&&v)throw new PortError('unsupported','trade cannot move');return control.call(this,k,v);};
  const write=bot._client.write;
  bot._client.write=function(name,p){const g=kernel.tradeExecution;if(!g)return write.call(this,name,p);
    if(motion.has(name)){try{g.motion(['position','position_look'].includes(name)?p:bot.entity.position);}catch(e){g.fail(e);g.rollback();return;}}
    else if(g.packet(name,p)===false)return;
    const answer=write.call(this,name,p);g.sent(name,p);return answer;
  };
  const open=bot.openVillager;
  const taskWindows=new WeakMap();
  bot.openVillager=async function(entity){const g=kernel.tradeExecution;if(!g)return open.call(this,entity);g.open(entity);const w=await open.call(this,entity);g.window(w);const view=merchantTaskWindow(w);taskWindows.set(view,w);return view;};
  const trade=bot.trade;
  bot.trade=function(w,i,n){w=taskWindows.get(w)??w;kernel.tradeExecution?.buy(w,i,n);return trade.call(this,w,i,n);};
  const activate=bot.activateEntity;
  bot.activateEntity=function(...a){const g=kernel.tradeExecution;const pending=Promise.resolve().then(()=>activate.apply(this,a));if(g)pending.catch(e=>g.fail(e));return pending;};
}
export async function runNativeTrade({bot,kernel,port,id,args,options,nearOthers}) {
  if(kernel.tradeExecution)throw new PortError('busy','merchant owns actor');
  if(typeof options.validateEffect!=='function'||!Number.isFinite(options.expiresAt))throw new PortError('unsupported','finite merchant policy required');
  const reject=code=>({receipt:{status:'rejected',code,cleanup:'released'}});
  if(bot.currentWindow||bot.inventory.selectedItem||!bot.inventory.slots.every(plain)||bot.inventory.slots.slice(0,9).some(Boolean)||bot.inventory.slots[45]||bot.inventory.slots.slice(9,45).filter(s=>!s).length<5||bot.heldItem||!bot.entity.onGround)return reject('unsupported');
  const origin=bot.entity.position.clone();
  const candidates=()=>Object.values(bot.entities).filter(e=>e.name==='villager').sort((a,b)=>origin.distanceTo(a.position)-origin.distanceTo(b.position));
  const target=candidates()[0];if(!target)return reject('none_found');
  let error,w,offers,selected,opening=false,cleaning=false,started=false,complete=false,frame,frames=0,before,outputClicks=0,projection,lastSent=origin.clone();
  const live=()=>{
    if(cleaning||kernel.fenced)throw new PortError('cleanup_failed','retired merchant continuation');
    if(error)throw error;
    if(performance.now()>=options.expiresAt)throw new PortError('deadline','trade deadline');
    if(bot.health<=0||bot.interrupt_code)throw new PortError('body_gone','merchant actor unavailable');
    if(bot.entity.position.distanceTo(origin)>.05||bot.vehicle||bot.usingHeldItem||bot.heldItem)throw new PortError('out_of_reach','stationary empty-hand actor required');
  };
  const visible=()=>{
    if(bot.entities[target.id]!==target||candidates()[0]!==target)throw new PortError('target_changed','merchant changed');
    const eye=bot.entity.position.offset(0,1.62,0),delta=target.position.offset(0,1,0).minus(eye),d=delta.norm();
    if(!Number.isFinite(d)||d>3||!bot.blockAt(target.position)||d&&bot.world.raycast(eye,delta.scaled(1/d),d)||nearOthers(bot,target.position.floored(),2))throw new PortError('out_of_reach','visible reached merchant required');
  };
  const check=(next=bot.entity.position)=>{
    live();visible();
    const actor=bot.entity.position.clone(),merchant=target.position.clone(),q={x:next.x,y:next.y,z:next.z};
    if(!['x','y','z'].every(k=>Number.isFinite(q[k]))||origin.distanceTo(q)>.05)throw new PortError('out_of_reach','trade cannot navigate');
    const cells=[merchant.floored()];
    for(let x=Math.floor(Math.min(origin.x,q.x)-.3);x<=Math.floor(Math.max(origin.x,q.x)+.3);x++)for(let y=Math.floor(Math.min(origin.y,q.y))-1;y<=Math.floor(Math.max(origin.y,q.y)+1.8);y++)for(let z=Math.floor(Math.min(origin.z,q.z)-.3);z<=Math.floor(Math.max(origin.z,q.z)+.3);z++)cells.push({x,y,z});
    for(const p of cells){const allowed=options.validateEffect({x:p.x,y:p.y,z:p.z});live();if(allowed!==true)throw new PortError('not_in_claim','merchant policy revoked');}
    // Policy callbacks are synchronous but not pure: bind their answer to the
    // exact actor/merchant geometry, then re-read visibility at the final send.
    visible();live();
    if(!same(actor,bot.entity.position)||!same(merchant,target.position)||!same(q,next))throw new PortError('target_changed','merchant/actor changed during policy');
  };
  const gate={check,fail:e=>{error??=e;},
    motion(p){check(p);},
    project(next){projection=next.clone();},
    rollback(){if(projection&&same(bot.entity.position,projection)){bot.entity.position=lastSent.clone();projection=null;}},
    sent(name,p){if(['position','position_look'].includes(name)){lastSent=new origin.constructor(p.x,p.y,p.z);projection=null;}},
    open(e){check();if(e!==target||opening)throw new PortError('target_changed','unexpected merchant open');opening=true;},
    window(window){check();w=window;if(w!==bot.currentWindow||w.type!=='minecraft:merchant'||w.inventoryStart!==3||w.inventoryEnd!==39||w.selectedItem||w.slots.slice(0,3).some(Boolean))throw new PortError('unsupported','empty native merchant menu required');offers=merchantOffers(w);},
    buy(window,index,times){check();if(args.mode!=='buy'||window!==w||bot.currentWindow!==w||index!==args.index||times!==1||!isDeepStrictEqual(merchantOffers(w)[index],args.expected))throw new PortError('target_changed','exact merchant offer changed');selected=offers[index];if(!selected?.remaining)throw new PortError('missing_materials','offer sold out');},
    packet(name,p){
      const sync=name==='window_click'&&p.slot===-999&&p.mode===5&&p.mouseButton===2&&p.changedSlots?.length===0;
      if(sync||(name==='block_dig'&&p.status===5))return;
      if(name==='close_window'){if(p.windowId!==w?.id)throw new PortError('unsupported','foreign merchant close');return;}
      if(['use_entity','select_trade','window_click','block_place','block_dig','use_item','held_item_slot','set_creative_slot'].includes(name)){
        const packet=structuredClone(p);check();if(!isDeepStrictEqual(packet,structuredClone(p)))throw new PortError('target_changed','merchant packet changed during policy');
        if(name==='use_entity'){if(!opening||p.target!==target.id||p.mouse!==0)throw new PortError('unsupported','unexpected merchant interaction');return;}
        if(name==='select_trade'){if(!selected||bot.currentWindow!==w||p.slot!==args.index)throw new PortError('target_changed','unexpected offer selection');return;}
        if(name==='window_click'){
          if(!selected||bot.currentWindow!==w||frame?.windowId!==w?.id||p.windowId!==w?.id||!(p.mode===0||p.mode===1&&[0,1].includes(p.slot)&&!frame?.carriedItem?.itemCount)||![0,1].includes(p.mouseButton)||!Number.isInteger(p.slot)||p.slot<0||p.slot>=39)throw new PortError('unsupported','unexpected merchant click');
          const current=merchantOffers(w)[args.index];
          if(!current||!isDeepStrictEqual(current.give,selected.give)||!isDeepStrictEqual(current.get,selected.get)||!frame?.items.every(plain)||!plain(frame.carriedItem))throw new PortError('target_changed','native merchant terms/components changed');
          const allowed=new Set([...selected.give.map(s=>s.item),selected.get.item]);
          for(const s of [frame.items[p.slot],frame.carriedItem])if(s?.itemCount&&!allowed.has(`minecraft:${bot.registry.items[s.itemId]?.name}`))throw new PortError('target_changed','unrelated merchant item');
          if(p.slot===2&&(frame.items[2]?.itemId!==bot.registry.itemsByName[selected.get.item.slice(10)]?.id||frame.items[2]?.itemCount!==selected.get.count))throw new PortError('target_changed','native merchant result changed');
          if(p.slot===2&&++outputClicks!==1)throw new PortError('target_changed','one purchase only');return;
        }
        throw new PortError('unsupported','trade has no world/equipment authority');
      }
    }};
  const native=p=>{if(p.windowId===(bot.currentWindow?.id??0)){frame=structuredClone(p);frames++;}};
  const slot=p=>{if(!frame)return;if(p.windowId===-1&&p.slot===-1)frame.carriedItem=structuredClone(p.item);else if(p.windowId===frame.windowId&&Number.isInteger(p.slot)&&p.slot>=0&&p.slot<frame.items.length)frame.items[p.slot]=structuredClone(p.item);};
  const playerSlot=p=>{
    const s=p.slotId;if(!Number.isInteger(s)||s<0||s>40)return;
    const player=s<9?s+36:s<36?s:s<40?44-s:45;
    if(frame?.windowId===0)slot({windowId:0,slot:player,item:p.contents});
    else if(s<36)slot({windowId:frame?.windowId,slot:player-6,item:p.contents});
    else if(p.contents?.itemCount)error??=new PortError('unsupported','merchant equipment changed');
  };
  kernel.tradeExecution=gate;bot._client.on('window_items',native);bot._client.on('set_slot',slot);bot._client.on('set_player_inventory',playerSlot);
  const sync=async()=>{
    const window=bot.currentWindow??bot.inventory,prior=frames,event=`setWindowItems:${window.id}`,old=new Set(bot.listeners(event));
    let timer;const pending=bot._syncWindow(window),owned=bot.listeners(event).filter(f=>!old.has(f));
    try{await Promise.race([pending,new Promise((_,r)=>{timer=setTimeout(()=>r(new PortError('cleanup_failed','merchant sync timeout')),1500);})]);if(frames===prior||!frame)throw new PortError('cleanup_failed','missing native inventory frame');}
    finally{clearTimeout(timer);for(const f of owned)bot.off(event,f);}
  };
  const frameItems=()=>frame.items.map(s=>s?.itemCount?{name:bot.registry.items[s.itemId]?.name,count:s.itemCount,...(plain(s)?{}:{nbt:true})}:null);
  try {
    check();await sync();check();before=frameItems();
    if(!before.every(plain)||before.slice(0,9).some(Boolean)||before[45]||frame.carriedItem?.itemCount)return reject('unsupported');
    started=true;
    const receipt=await port.run(id,'mc.trade',{mode:args.mode,index:args.index,times:1},options);
    if(port.quarantined||receipt.cleanup!=='released')throw new PortError('cleanup_failed','merchant executor not released');
    if(receipt.status!=='done')return {receipt};
    check();
    if(!offers)throw new PortError('unsupported','missing visible native offers');
    // Upstream closes the real menu before releasing its receipt.
    if(bot.currentWindow)throw new PortError('cleanup_failed','merchant menu remained open');
    await sync();check();
    const delta=tradeDelta(before,frameItems());
    if(frame.carriedItem?.itemCount||frameItems().slice(0,9).some(Boolean)||frameItems()[45]||!isDeepStrictEqual(delta,args.mode==='buy'?offerDelta(selected):[]))return {receipt:{status:'failed',code:'interrupted',cleanup:'released'}};
    complete=true;
    return {receipt,evidence:{mode:args.mode,offers,delta}};
  } finally {
    cleaning=true;gate.rollback();
    if(started&&!complete){
      // Native open/trade loops have private waiters. Do not recycle an actor
      // after any interrupted transaction, even if its current menu is closed.
      kernel.fenced=true;
    }
    bot._client.off('window_items',native);bot._client.off('set_slot',slot);bot._client.off('set_player_inventory',playerSlot);
    if(!kernel.fenced)kernel.tradeExecution=null;
    if(kernel.fenced)throw new PortError('cleanup_failed','interrupted merchant actor retired');
  }
}
