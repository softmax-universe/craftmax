// Read-only native projection. Never opens menus, moves, respawns or mutates.
import {ownSlots,itemName} from './items.mjs';
import {point} from '../minds/survival/verify.js';
const pos=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
const dimension=bot=>({overworld:'minecraft:overworld',the_nether:'minecraft:the_nether'}[bot.game?.dimension]??bot.game?.dimension);
export function createSurvivalObserver(bot,getBridge,bodyId) {
  let sequence=0;
  return function observe(cells=[],{custodyOnly=false}={}) {
    if(!Array.isArray(cells)||cells.length>1024||!cells.every(point))throw new Error('invalid_survival_read');
    const bridge=getBridge();if(!bridge)throw new Error('survival_bridge_unavailable');
    const o=bridge.observe(),feet=bot.entity.position,eye=feet.offset(0,1.62,0);
    const visible=p=>{
      if(!bot.blockAt(p))return false;
      const d=p.minus(eye),length=d.norm();if(length>24)return false;
      const hit=length?bot.world.raycast(eye,d.scaled(1/length),length):null;
      return !hit || hit.position.equals(p.floored());
    };
    const blocks=cells.flatMap(p=>{
      const v=new feet.constructor(p.x,p.y,p.z),b=bot.blockAt(v);
      if(!b||!visible(v.offset(.5,.5,.5)))return [];
      return [{pos:{...p},block:`minecraft:${b.name}`,visible:true,solid:b.boundingBox==='block',
        hazard:/lava|fire|magma|cactus|campfire|powder_snow|berry|wither_rose|dripstone/.test(b.name),
        ...(typeof b.getProperties?.().open==='boolean'?{open:b.getProperties().open,facing:b.getProperties().facing}:{})}];
    });
    const animals=custodyOnly?[]:Object.values(bot.entities??{}).filter(e=>['cow','sheep','chicken'].includes(e.name))
      .filter(e=>feet.distanceTo(e.position)<=24).map(e=>({id:e.id,mob:e.name,pos:pos(e.position),visible:visible(e.position.offset(0,.5,0))}));
    if(animals.length>64)throw new Error('population_unconfirmed');
    const drops=custodyOnly?[]:bridge.inspectDrops?.();if(!Array.isArray(drops))throw new Error('drops_unconfirmed');
    // Player storage alone is not the complete death custody. Preserve occupied
    // armor/offhand/grid and cursor holdings, even though this profile cannot
    // recover them. Never silently turn an unsupported capture into dirt-only.
    const stack=s=>({item:itemName(s),count:s.count,complex:s.complex===true||!!s.nbt||!!s.components?.length});
    const unsupported=(bot.inventory?.slots??[]).flatMap((s,slot)=>s&&(slot<9||slot>44)?[{slot,...stack(s)}]:[]);
    const cursor=bot.currentWindow?.selectedItem??bot.inventory?.selectedItem;
    return {body:typeof bodyId==='function'?bodyId():bodyId,sequence:++sequence,live:o.connected===true&&!o.own.dead&&bot.health>0,
      pos:pos(feet),dimension:dimension(bot),grounded:bot.entity.onGround===true,
      inventory:ownSlots(o).map(stack),custody:{confirmed:Array.isArray(bot.inventory?.slots),unsupported,cursor:cursor?stack(cursor):null},
      blocks,animals,drops:drops.map(d=>({id:d.id,pos:pos(d.pos),item:d.name.includes(':')?d.name:`minecraft:${d.name}`,count:d.count,visible:d.visible===true}))};
  };
}
