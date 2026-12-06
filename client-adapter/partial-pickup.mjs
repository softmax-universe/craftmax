// Paper can omit collect/metadata on a capacity-limited partial pickup. Do not
// invent either. Accept only the exact admitted capacity in an authoritative
// player slot update, an unchanged set of other slots, and one admitted source.
import {ownSlots,room,exactDelta,itemName} from './items.mjs';
export function partialPickupCount(before,after,candidates,updates,item) {
  const capacity=room(before,item);
  if(candidates.length!==1 || !(capacity>0) || !(capacity<candidates[0].count) || room(after,item)!==0) return 0;
  const a=ownSlots(before),b=ownSlots(after);
  if(!exactDelta(a,b,item,capacity)) return 0;
  const changed=b.filter(s=>itemName(s)===item && s.count!==(a.find(p=>p.slot===s.slot)?.count??0));
  if(!changed.length || changed.some(s=>!updates.some(p=>p.slot===s.slot && `minecraft:${p.item}`===item && p.count===s.count))) return 0;
  return capacity;
}
