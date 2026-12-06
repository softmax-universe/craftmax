// Fixed disjoint operator footprints, including comparison clones. No wire authority.
export const MAX_SLOTS=4;
export function plot(slot){
  if(!Number.isInteger(slot)||slot<0||slot>=MAX_SLOTS)throw Error('plot slot must be 0..3');
  const x=96*(slot+1),z=0;
  return {slot,x,z,ownerName:`JobOwner${slot}`,name:`JobPip${slot}`,
    min:{x:x-24,y:77,z:-24},max:{x:x+24,y:89,z:24},copy:{x:x-24,y:110,z:-24},
    claim:{min:{x:x-8,y:-64,z:-8},max:{x:x+7,y:319,z:7}}};
}
export function relocate(value,p,direction=1){
  if(Array.isArray(value))return value.map(v=>relocate(v,p,direction));
  if(!value||typeof value!=='object')return value;
  const out=Object.fromEntries(Object.entries(value).map(([k,v])=>[k,relocate(v,p,direction)]));
  if(['x','y','z'].every(k=>typeof value[k]==='number')){out.x+=direction*p.x;out.z+=direction*p.z;}
  return out;
}
export const contains=(box,p)=>['x','y','z'].every(k=>Number.isFinite(p[k])&&p[k]>=box.min[k]&&p[k]<=box.max[k]);
