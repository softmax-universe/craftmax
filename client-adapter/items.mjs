// Conservative plain-stack accounting; no Minecraft action implementation.
export const transferItems = new Map([['minecraft:dirt',64],['minecraft:stone',64],['minecraft:cobblestone',64],['minecraft:snowball',16]]);
export function ownSlots(o) {
  if (!Array.isArray(o.inventory)) throw new Error('own inventory not observed; open inventory first');
  const start = o.gui && o.gui.type !== 'player_inventory' ? o.gui.inventoryStart : 9;
  if (!Number.isInteger(start) || start < 0) throw new Error('foreign inventory has no player boundary');
  const seen = new Set();
  return o.inventory.filter(s => Number.isInteger(s.slot) && s.slot >= start && s.slot < start+36).map(s => {
    if (seen.has(s.slot)) throw new Error('duplicate inventory slot');
    if (!Number.isInteger(s.count) || s.count<1 || s.count>64) throw new Error('invalid stack');
    seen.add(s.slot); return s;
  });
}
export const itemName = s => s.name.includes(':') ? s.name : `minecraft:${s.name}`;
export function room(o,item) {
  const slots=ownSlots(o), limit=transferItems.get(item);
  if (!limit) return 0;
  return (36-slots.length)*limit + slots.filter(s=>itemName(s)===item && !s.complex && !(s.components?.length) && !s.nbt).reduce((n,s)=>n+Math.max(0,limit-s.count),0);
}
export function totals(slots) {
  const out={}; for(const s of slots) { const item=s.item??itemName(s); out[item]=(out[item]??0)+s.count; } return out;
}
export function exactDelta(before,after,item,delta) {
  const a=totals(before),b=totals(after);
  return [...new Set([...Object.keys(a),...Object.keys(b),item])].every(k=>(b[k]??0)-(a[k]??0)===(k===item?delta:0));
}
// Upstream auto-selects tools; this narrow profile only admits known bare-hand
// blocks and no carried tools. Unknown drops are unsupported, never guessed.
export function bareDrop(block,o) {
  if (ownSlots(o).some(s=>/_(pickaxe|axe|shovel|hoe|sword)$|^(shears|mace|trident)$/.test(s.name))) return undefined;
  if (block==='minecraft:dirt') return 'minecraft:dirt';
  if (['minecraft:stone','minecraft:cobblestone','minecraft:netherrack'].includes(block)) return null;
  return undefined;
}
