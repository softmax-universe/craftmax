// Complete, bounded world snapshots. Sparse air is an explicit capture contract,
// not permission to interpret unloaded/missing observations as air.
import {createHash} from 'node:crypto';
import {decodeSnapshot} from '../pip-e2e/layout.mjs';
export const axes=['x','y','z'];
export const key=p=>`${p.x},${p.y},${p.z}`;
export const inside=(p,b)=>axes.every(a=>p[a]>=b.min[a]&&p[a]<=b.max[a]);
export const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const digest=v=>`sha256:${createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex')}`;
export const air=b=>['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b);
export function position(p) {
  if(!p||!axes.every(a=>Number.isSafeInteger(p[a])))throw new TypeError('invalid voxel position');
  return Object.fromEntries(axes.map(a=>[a,p[a]]));
}
export function bounds(b) {
  if(!b)throw new TypeError('missing bounds');
  const min=position(b.min),max=position(b.max);
  if(axes.some(a=>min[a]>max[a]))throw new TypeError('reversed bounds');
  const volume=axes.reduce((n,a)=>n*(max[a]-min[a]+1),1);
  if(!Number.isSafeInteger(volume)||volume>10000)throw new RangeError('scan volume exceeds 10000');
  return {min,max};
}
export function block(b) {
  if(typeof b!=='string'||!/^minecraft:[a-z0-9_]+$/.test(b))throw new TypeError('invalid block identifier');
  return b;
}
export function scanToGrid(scan) {
  const b=bounds(scan?.bounds);
  if(!Array.isArray(scan.blocks))throw new TypeError('missing scanned blocks');
  const decoded=decodeSnapshot({...scan,bounds:b});
  const cells=decoded.blocks.map(c=>{
    position(c);block(c.block);
    const properties=c.properties??{};
    if(!properties||Array.isArray(properties)||typeof properties!=='object'
      ||Object.values(properties).some(v=>typeof v!=='string'))throw new TypeError('invalid block properties');
    return {...position(c),block:c.block,properties:canonical(properties)};
  }).sort((a,b)=>a.y-b.y||a.z-b.z||a.x-b.x);
  return {bounds:b,cells,digest:digest({bounds:b,cells})};
}
export function scanDiff(before,after) {
  if(digest(before.bounds)!==digest(after.bounds))throw new TypeError('audit bounds changed');
  return before.cells.flatMap((c,i)=>digest(c)===digest(after.cells[i])?[]:[{pos:position(c),before:c,after:after.cells[i]}]);
}
export const neighbours=p=>axes.flatMap(a=>[-1,1].map(d=>({...position(p),[a]:p[a]+d})));
export function components(cells) {
  const remaining=new Map(cells.map(c=>[key(c),c])),out=[];
  while(remaining.size) {
    const seed=remaining.values().next().value,part=[seed];remaining.delete(key(seed));
    for(let i=0;i<part.length;i++)for(const n of neighbours(part[i])) {
      const c=remaining.get(key(n));if(c){remaining.delete(key(n));part.push(c);}
    }
    out.push(part);
  }
  return out;
}
