// Narrow native-component profile. No metadata is manufactured for the server:
// these fields originate in decoded Item instances and are retained in prediction.
import { isDeepStrictEqual } from 'node:util';
export function componentData(s) {
  return {components:structuredClone(s?.components??[]),removedComponents:structuredClone(s?.removedComponents??[])};
}
export function supportedComponents(s) {
  if(s?.nbt || s?.complex) return false;
  const {components,removedComponents}=componentData(s);
  if(!Array.isArray(components) || !Array.isArray(removedComponents) || removedComponents.length || components.length>1) return false;
  return components.every(c=>{
    if(c?.type!=='custom_name' || Object.keys(c).some(k=>!['type','data'].includes(k))) return false;
    const d=c.data;
    // Admit literal text only, not arbitrary executable/registry-dependent NBT.
    if(d?.type==='string') return typeof d.value==='string' && d.value.length<=1024;
    return d?.type==='compound' && d.value && Object.keys(d.value).length===1 &&
      d.value.text?.type==='string' && typeof d.value.text.value==='string' && d.value.text.value.length<=1024;
  });
}
const name=s=>s.item??(s.name.includes(':')?s.name:`minecraft:${s.name}`);
export function uniformComponents(slots) {
  const seen=new Map();
  for(const s of slots.filter(Boolean)) {
    if(!supportedComponents(s)) return false;
    const key=name(s),data=componentData(s);
    if(seen.has(key) && !isDeepStrictEqual(seen.get(key),data)) return false;
    seen.set(key,data);
  }
  return true;
}
export function componentDelta(before,after,item,delta,source) {
  const key=s=>JSON.stringify([name(s),componentData(s)]),expected=key({...source,item});
  const totals=new Map();
  for(const [slots,sign] of [[before,-1],[after,1]]) for(const s of slots) {
    const k=key(s);totals.set(k,(totals.get(k)??0)+sign*s.count);
  }
  totals.set(expected,(totals.get(expected)??0)-delta);
  return [...totals.values()].every(n=>n===0);
}
// prismarine-windows constructs bare Items when splitting or right-clicking an
// empty slot. Repair only those newly constructed prediction objects, using the
// genuine source item. No global Item/dependency changes and no incoming events.
export function preserveWindowComponents(window) {
  if(window.componentPredictionInstalled || typeof window.mouseClick!=='function') return;
  const original=window.mouseClick;
  window.mouseClick=function(click) {
    const cursor=this.selectedItem,slot=this.slots[click.slot];
    const fromCursor=cursor&&componentData(cursor),fromSlot=slot&&componentData(slot);
    const result=original.call(this,click);
    const target=this.slots[click.slot];
    if(click.mouseButton===1 && !slot && cursor && target && target!==cursor) {
      Object.assign(target,fromCursor);target.componentMap=new Map(target.components.map(c=>[c.type,c]));
    }
    if(click.mouseButton===1 && !cursor && slot && this.selectedItem && this.selectedItem!==slot) {
      Object.assign(this.selectedItem,fromSlot);this.selectedItem.componentMap=new Map(this.selectedItem.components.map(c=>[c.type,c]));
    }
    return result;
  };
  window.componentPredictionInstalled=true;
}
