// Pure, conservative checks for the opt-in client-player survival host.
export const copy = value => JSON.parse(JSON.stringify(value));
export const point = p => p && ['x','y','z'].every(k => Number.isSafeInteger(p[k]))
  && Math.abs(p.x)<=30000000 && Math.abs(p.z)<=30000000 && p.y>=-2047 && p.y<=2046;
export const same = (a,b) => !!a && !!b && ['x','y','z'].every(k=>a[k]===b[k]);
export const inside = (p,b) => point(p) && b && point(b.min) && point(b.max)
  && ['x','y','z'].every(k=>p[k]>=b.min[k] && p[k]<=b.max[k]);
export function manifest(items) {
  if(!Array.isArray(items)||items.length>36)throw new Error('inventory_unconfirmed');
  const totals={};
  for(const s of items) {
    if(!s || typeof s.item!=='string' || !/^minecraft:[a-z0-9_]+$/.test(s.item)
      || !Number.isSafeInteger(s.count)||s.count<1||s.count>64||s.complex
      || s.components?.length || s.nbt)throw new Error('inventory_unconfirmed');
    totals[s.item]=(totals[s.item]??0)+s.count;
  }
  return Object.fromEntries(Object.entries(totals).sort(([a],[b])=>a.localeCompare(b)));
}
export const equalManifest = (a,b) => JSON.stringify(a)===JSON.stringify(b);
export function recoveryDrops(death,frame,exclusive,complete=true) {
  // No item/location inference. The only supported provenance is a host-owned
  // exclusive area lease covering death, respawn, route and pickup throughout.
  if(!death || !exclusive || exclusive.id!==death.fence || exclusive.dimension!==death.dimension
    || frame.dimension!==death.dimension || !inside(death.pos,exclusive.bounds)
    || !inside(frame.pos,exclusive.bounds) || !Array.isArray(frame.drops)||frame.drops.length>64)throw new Error('ownership_unconfirmed');
  const available={};
  for(const d of frame.drops) {
    if(d.visible!==true || !inside(d.pos,exclusive.bounds) || d.mixed===true
      || typeof d.id!=='number' || !Number.isSafeInteger(d.id) || d.count<1 || !Number.isSafeInteger(d.count)
      || !Object.hasOwn(death.manifest,d.item))throw new Error('ownership_unconfirmed');
    available[d.item]=(available[d.item]??0)+d.count;
  }
  if(new Set(frame.drops.map(d=>d.id)).size!==frame.drops.length)throw new Error('ownership_unconfirmed');
  const held=manifest(frame.inventory);
  for(const item of new Set([...Object.keys(held),...Object.keys(available),...Object.keys(death.manifest)])) {
    const observed=(held[item]??0)+(available[item]??0),expected=death.manifest[item]??0;
    if(observed>expected || complete&&observed!==expected)throw new Error('recovery_unreconciled');
  }
  return copy(frame.drops);
}
export function penCells(pen) {
  if(!pen || !point(pen.min)||!point(pen.max)||pen.min.y!==pen.max.y
    || pen.max.x-pen.min.x<2||pen.max.z-pen.min.z<2
    || pen.max.x-pen.min.x>12||pen.max.z-pen.min.z>12)throw new Error('invalid_pen');
  const cells=[];
  for(let x=pen.min.x;x<=pen.max.x;x++)for(let z=pen.min.z;z<=pen.max.z;z++) {
    cells.push({x,y:pen.min.y-1,z});
    cells.push({x,y:pen.min.y,z});
    cells.push({x,y:pen.min.y+1,z});
  }
  return cells;
}
export function verifyPen(pen,frame,cap,{closed=true}={}) {
  penCells(pen);
  if(!Number.isSafeInteger(cap)||cap<2||cap>32||!inside(frame.pos,pen))throw new Error('invalid_pen');
  const at=p=>frame.blocks?.find(b=>same(b.pos,p));
  const gates=[];
  for(let x=pen.min.x;x<=pen.max.x;x++)for(let z=pen.min.z;z<=pen.max.z;z++) {
    const p={x,y:pen.min.y,z},wall=x===pen.min.x||x===pen.max.x||z===pen.min.z||z===pen.max.z;
    const floor=at({...p,y:p.y-1}),foot=at(p),head=at({...p,y:p.y+1});
    if(floor?.visible!==true || floor.solid!==true || floor.hazard || !foot?.visible || !head?.visible || head.block!=='minecraft:air')throw new Error('pen_unconfirmed');
    if(wall) {
      if(/^minecraft:(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped)_fence_gate$/.test(foot.block)) {
        if(typeof foot.open!=='boolean'||closed&&foot.open)throw new Error('gate_open');
        const xEdge=x===pen.min.x||x===pen.max.x,zEdge=z===pen.min.z||z===pen.max.z;
        if(xEdge&&zEdge||!(xEdge?['east','west']:['north','south']).includes(foot.facing))throw new Error('gate_orientation_unconfirmed');
        gates.push(p);
      } else if(!/^minecraft:(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped)_fence$/.test(foot.block))throw new Error('pen_unconfirmed');
    } else if(foot.block!=='minecraft:air')throw new Error('pen_unconfirmed');
  }
  if(!gates.length || gates.length>4 || !Array.isArray(frame.animals))throw new Error('pen_unconfirmed');
  const animals=frame.animals.filter(e=>inside(e.pos,pen));
  if(animals.length>cap || frame.animals.some(e=>!inside(e.pos,pen)||!['cow','sheep','chicken'].includes(e.mob)||!e.visible))throw new Error('population_unconfirmed');
  return {gates,animals};
}
export function selectOffer(offers,request,inventory) {
  if(!Array.isArray(offers)||offers.length>64 || !request || !Array.isArray(request.give)
    || request.give.length<1||request.give.length>2 || !request.get)throw new Error('offer_unconfirmed');
  manifest(request.give);manifest([request.get]);
  const stack=s=>({item:s.item,count:s.count});
  const stock=manifest(inventory),terms=o=>JSON.stringify({give:o.give.map(stack),get:stack(o.get)});
  const found=offers.find(o=>Number.isSafeInteger(o.index)&&o.index>=0&&o.index<64
    &&Number.isSafeInteger(o.remaining)&&o.remaining>0&&terms(o)===terms(request));
  if(!found)throw new Error('offer_missing');
  const cost=manifest(found.give);
  manifest([found.get]);
  if(Object.entries(cost).some(([item,count])=>(stock[item]??0)<count))throw new Error('missing_materials');
  return copy(found);
}
export function verifyTrade(before,after,offer,delta) {
  const a=manifest(before),b=manifest(after),cost=manifest(offer.give),gain=manifest([offer.get]);
  const expected=Object.fromEntries([...new Set([...Object.keys(cost),...Object.keys(gain)])].sort()
    .map(k=>[k,(gain[k]??0)-(cost[k]??0)]).filter(([,v])=>v));
  const actual=Object.fromEntries([...new Set([...Object.keys(a),...Object.keys(b)])].sort()
    .map(k=>[k,(b[k]??0)-(a[k]??0)]).filter(([,v])=>v));
  const reported=Array.isArray(delta)?Object.fromEntries(delta.map(s=>[s.item,s.count])):null;
  if(!equalManifest(expected,actual)||!equalManifest(expected,reported))throw new Error('trade_unreconciled');
}
export function portalCells(origin,axis) {
  if(!point(origin)||!['x','z'].includes(axis)||origin.y>2043)throw new Error('invalid_portal');
  const cell=(u,v)=>({...origin,[axis]:origin[axis]+u,y:origin.y+v});
  // Include the four corners: every placement has a supported frontier without
  // inventing temporary scaffolding or a private placement primitive.
  const frame=[];for(let u=-1;u<=2;u++)frame.push(cell(u,-1));
  for(let v=0;v<3;v++)for(const u of [-1,2])frame.push(cell(u,v));
  for(let u=-1;u<=2;u++)frame.push(cell(u,3));
  return {frame,interior:[0,1].flatMap(u=>[0,1,2].map(v=>cell(u,v)))};
}
export function supportedExit(frame) {
  if(!point(frame?.pos)||!Array.isArray(frame.blocks))return false;
  const at=p=>frame.blocks.find(b=>same(b.pos,p));
  const floor=at({...frame.pos,y:frame.pos.y-1});
  const free=p=>at(p)?.visible===true&&!at(p).hazard&&['minecraft:air','minecraft:cave_air','minecraft:nether_portal'].includes(at(p)?.block);
  return frame.grounded===true && floor?.visible===true && floor.solid===true && !floor.hazard
    && free(frame.pos) && free({...frame.pos,y:frame.pos.y+1});
}
