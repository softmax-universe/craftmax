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
  // Bottom-up snakes, starting each layer at the corner nearest the last cell.
  // Sort only the current layer; stable coordinate ties make replay exact.
  const layers=new Map(), ordered=[]; let at=source??{x:0,y:0,z:0};
  for(const p of placements) {
    if(!layers.has(p.y)) layers.set(p.y,[]);
    layers.get(p.y).push(p);
  }
  for(const y of [...layers.keys()].sort((a,b)=>a-b)) {
    const layer=layers.get(y);
    const minX=Math.min(...layer.map(p=>p.x)),maxX=Math.max(...layer.map(p=>p.x));
    const minZ=Math.min(...layer.map(p=>p.z)),maxZ=Math.max(...layer.map(p=>p.z));
    const sparse=layer.length<(maxX-minX+1)*(maxZ-minZ+1);
    const sx=Math.abs(at.x-minX)<=Math.abs(at.x-maxX)?1:-1;
    const sz=Math.abs(at.z-minZ)<=Math.abs(at.z-maxZ)?1:-1;
    layer.sort((a,b)=>sx*(a.x-b.x) || (((sx===1?a.x-minX:maxX-a.x)%2===0)?sz:-sz)*(a.z-b.z));
    // Sparse explicit designs can have holes: prefer the nearest remaining cell
    // at gaps, retaining snake ties and adjacency on complete walls/floors.
    while(layer.length) {
      let best=0;
      if(sparse && distance(layer[0],at)>1) for(let i=1;i<layer.length;i++)
        if(distance(layer[i],at)<distance(layer[best],at)) best=i;
      [at]=layer.splice(best,1); ordered.push(at);
    }
  }
  return ordered;
}
const distance = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y)+Math.abs(a.z-b.z);