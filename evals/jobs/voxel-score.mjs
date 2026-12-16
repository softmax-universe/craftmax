// Pure authored-target vs observed-world comparisons; no planner dependency.
const key=p=>`${p.x},${p.y},${p.z}`;
const air=b=>['air','cave_air','void_air'].includes(b.replace(/^minecraft:/,''));
export function blockState(p) {
  const match=/^([^[]+)(?:\[([^\]]*)\])?$/.exec(p.block);
  if(!match)throw new TypeError('invalid block state');
  const properties={};
  for(const pair of (match[2]??'').split(',').filter(Boolean)){
    const [k,v]=pair.split('=');if(!k||!v)throw new TypeError('invalid block state');properties[k]=v;
  }
  Object.assign(properties,p.properties??{});
  return {block:match[1].startsWith('minecraft:')?match[1]:`minecraft:${match[1]}`,properties};
}
const stateKey=p=>{const s=blockState(p);return s.block+JSON.stringify(Object.entries(s.properties).sort(([a],[b])=>a.localeCompare(b)));};
function voxels(cells){
  if(!Array.isArray(cells)||cells.length>65536)throw new TypeError('invalid voxels');
  const map=new Map();
  for(const p of cells){
    if(!p||!['x','y','z'].every(a=>Number.isSafeInteger(p[a]))||typeof p.block!=='string')throw new TypeError('invalid voxel');
    if(map.has(key(p)))throw new TypeError('duplicate voxel');
    map.set(key(p),p);
  }
  return [...map.values()].filter(p=>!air(blockState(p).block));
}
function rotatedState(p,turn){
  const s=blockState(p),directions=['north','east','south','west'];
  const rotate=v=>directions.includes(v)?directions[(directions.indexOf(v)+turn)%4]:v;
  const properties={};
  for(const [k,v] of Object.entries(s.properties))properties[rotate(k)]=k==='facing'?rotate(v):k==='axis'&&turn%2&&['x','z'].includes(v)?(v==='x'?'z':'x'):k==='rotation'?String((Number(v)+4*turn)%16):v;
  return {...p,...s,properties};
}
function normalized(cells,turn=0){
  if(!cells.length)return [];
  const rotated=cells.map(p=>{
    let {x,z}=p;for(let i=0;i<turn;i++)[x,z]=[-z,x];
    return {...rotatedState(p,turn),x,z};
  });
  const min=Object.fromEntries(['x','y','z'].map(a=>[a,Math.min(...rotated.map(p=>p[a]))]));
  return rotated.map(p=>({...p,x:p.x-min.x,y:p.y-min.y,z:p.z-min.z}));
}
export function voxelIoU(expected,actual) {
  const target=voxels(expected),observed=normalized(voxels(actual)),scores=[];
  const actualMap=new Map(observed.map(p=>[key(p),stateKey(p)]));
  for(let rotation=0;rotation<4;rotation++){
    const wanted=new Map(normalized(target,rotation).map(p=>[key(p),stateKey(p)]));
    const union=new Set([...wanted.keys(),...actualMap.keys()]);
    let matched=0;for(const [k,v] of wanted)if(actualMap.get(k)===v)matched++;
    scores.push({rotation:rotation*90,matched,union:union.size,iou:union.size?matched/union.size:1});
  }
  const best=scores.reduce((a,b)=>b.iou>a.iou?b:a);
  return {voxelIoU:best.iou,exactIoU:scores[0].iou,rotation:best.rotation,rotations:scores};
}
export function layerDiff(expected,actual) {
  const e=new Map(voxels(expected).map(p=>[key(p),stateKey(p)])),a=new Map(voxels(actual).map(p=>[key(p),stateKey(p)]));
  const all=[...new Set([...e.keys(),...a.keys()])].map(k=>{const [x,y,z]=k.split(',').map(Number);return {x,y,z};});
  if(!all.length)return {matched:0,missing:0,extra:0,wrongState:0,ascii:'Nothing built.'};
  const span=axis=>[Math.min(...all.map(p=>p[axis])),Math.max(...all.map(p=>p[axis]))];
  const [[x0,x1],[y0,y1],[z0,z1]]=['x','y','z'].map(span);
  if((x1-x0+1)*(y1-y0+1)*(z1-z0+1)>65536)throw new RangeError('layer diff box too large');
  const result={matched:0,missing:0,extra:0,wrongState:0},lines=['= match, - missing, + extra, ! wrong block/state, . air'];
  for(let y=y0;y<=y1;y++){
    lines.push(`y=${y}`);
    for(let z=z0;z<=z1;z++){
      let row='';for(let x=x0;x<=x1;x++){
        const k=`${x},${y},${z}`,wanted=e.get(k),got=a.get(k);
        const type=wanted?(got?(wanted===got?'matched':'wrongState'):'missing'):(got?'extra':null);
        if(type)result[type]++;row+=({matched:'=',missing:'-',extra:'+',wrongState:'!'}[type]??'.');
      }lines.push(row);
    }
  }
  return {...result,ascii:lines.join('\n')};
}
