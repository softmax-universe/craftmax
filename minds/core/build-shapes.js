// Typed plain-block designs only. No world access or player-saved format.
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v,k)) && Object.keys(v).every(k => [...required,...optional].includes(k));
export const buildPosition = p => keys(p,['x','y','z']) && Object.values(p).every(Number.isSafeInteger)
  && Math.abs(p.x)<=29999968 && Math.abs(p.z)<=29999968 && p.y>=-2047 && p.y<=2045;
import {buildBlock} from './build-palette.js';
export {buildBlock} from './build-palette.js';
export const cellKey = p => `${p.x},${p.y},${p.z}`;
export const cell = p => ({x:p.x,y:p.y,z:p.z});
export function expandBuild(params,{creative=false}={}) {
  const sourceOptional=creative===true;
  if(!params || !(buildPosition(params.source)
    || sourceOptional && (!Object.hasOwn(params,'source') || params.source===null))) throw new TypeError('build source must be a block position');
  const source=params.source??null, requiredSource=sourceOptional?[]:['source'];
  let placements=[];
  if(keys(params,[...requiredSource,'placements'],sourceOptional?['source']:[])) {
    if(!Array.isArray(params.placements)) throw new TypeError('placements must be an array');
    placements=params.placements.map(p=>{
      if(!keys(p,['x','y','z','block'])) throw new TypeError('invalid placement');
      return {...p};
    });
  } else {
    if(!keys(params,[...requiredSource,'shape','origin','size','block'],sourceOptional?['source']:[]) || !buildPosition(params.origin) || !buildBlock(params.block)) throw new TypeError('invalid named shape');
    const dimensions={floor:['width','depth'],wall:['width','height'],hut:['width','depth','height'],pillar:['height'],pyramid:['width','depth','height']}[params.shape];
    if(!dimensions || !keys(params.size,dimensions) || !Object.values(params.size).every(n=>Number.isSafeInteger(n)&&n>0&&n<=32)) throw new TypeError('invalid shape size');
    const {width=1,depth=1,height=1}=params.size;
    if(params.shape==='hut' && (width<3||depth<3||height<3)) throw new TypeError('hut needs a 3-cell exterior in every dimension');
    if(params.shape==='pyramid' && (width!==depth || width%2!==1 || height>(width+1)/2)) throw new TypeError('pyramid needs an odd square base and bounded layers');
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) for(let z=0;z<depth;z++) {
      if(params.shape==='pyramid' && (x<y||z<y||x>=width-y||z>=depth-y))continue;
      if(params.shape==='hut' && y>0&&y<height-1&&x>0&&x<width-1&&z>0&&z<depth-1) continue;
      placements.push({x:params.origin.x+x,y:params.origin.y+y,z:params.origin.z+z,block:params.block});
    }
  }
  if(!placements.length || placements.length>4096 || placements.some(p=>!buildPosition(cell(p))||!buildBlock(p.block)||(source && cellKey(p)===cellKey(source)))
    || new Set(placements.map(cellKey)).size!==placements.length) throw new TypeError('invalid, duplicate or oversized build');
  // Bottom-up, then nearest-first within the layer. Stable ties make replay exact.
  // Source-less creative previews use the same zero anchor in GhostPreviews.
  const pending=[...placements], ordered=[]; let at=source??{x:0,y:0,z:0};
  while(pending.length) {
    pending.sort((a,b)=>a.y-b.y || distance(a,at)-distance(b,at) || a.x-b.x || a.z-b.z);
    at=pending.shift(); ordered.push(at);
  }
  return ordered;
}
const distance = (a,b) => (a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2;
