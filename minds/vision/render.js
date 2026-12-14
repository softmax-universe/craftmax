import {BUILD_PALETTE} from '../core/build-palette.js';
import {cameraView,screenRay,vector} from './camera.js';

export const RENDER_LIMITS=Object.freeze({cells:10000,distance:128,steps:512,work:10000000});
const axes=['x','y','z'],key=c=>`${c.x},${c.y},${c.z}`;
const air=new Set(['minecraft:air','minecraft:cave_air','minecraft:void_air']);
const background=[0,0,0],unmapped=[255,0,255];
function bounds(options={}) {
  const {maxDistance=64,maxSteps=128}=options;
  if (!Number.isFinite(maxDistance)||maxDistance<=0||maxDistance>RENDER_LIMITS.distance
    ||!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>RENDER_LIMITS.steps)
    throw new RangeError('ray distance/step cap');
  return {maxDistance,maxSteps};
}
function snapshotIndex(snapshot) {
  if (!snapshot||!Array.isArray(snapshot.blocks)) throw new TypeError('snapshot.blocks required');
  if (snapshot.blocks.length>RENDER_LIMITS.cells) throw new RangeError('snapshot cell cap');
  const cells=new Map();
  for (const c of snapshot.blocks) {
    if (!c||!axes.every(a=>Number.isSafeInteger(c[a])&&Math.abs(c[a])<=30000000)
      ||typeof c.block!=='string'||!/^minecraft:[a-z0-9_]+$/.test(c.block))
      throw new TypeError('invalid snapshot voxel');
    const k=key(c),previous=cells.get(k);
    if (previous&&previous.block!==c.block) throw new TypeError('conflicting snapshot voxels');
    cells.set(k,{x:c.x,y:c.y,z:c.z,block:c.block});
  }
  return cells;
}
function directionVector(direction) {
  const d=vector(direction,'direction'),length=Math.hypot(d.x,d.y,d.z);
  if (!length) throw new TypeError('zero direction');
  // Remove numerical residue of sin/cos at exact axis angles.
  for (const a of axes) d[a]=Math.abs(d[a]/length)<1e-14?0:d[a]/length;
  const norm=Math.hypot(d.x,d.y,d.z);
  for (const a of axes) d[a]/=norm;
  return d;
}
// Distances accumulate rounding error; treat sub-nanometre gaps as exact ties.
const TIE_EPS=1e-9;
function trace(cells,origin,d,limits) {
  // At an integer boundary, a negative ray immediately enters the lower
  // voxel. Do not report the voxel behind the ray as a zero-distance hit.
  const cell=Object.fromEntries(axes.map(a=>[a,
    Math.floor(origin[a])-(d[a]<0&&Number.isInteger(origin[a])?1:0)]));
  const step={},delta={},next={};
  for (const a of axes) {
    step[a]=Math.sign(d[a]);delta[a]=d[a]===0?Infinity:1/Math.abs(d[a]);
    next[a]=d[a]===0?Infinity:((d[a]>0?cell[a]+1:cell[a])-origin[a])/d[a];
  }
  let distance=0;
  for (let i=0;i<limits.maxSteps&&distance<=limits.maxDistance;i++) {
    const c=cells.get(key(cell));
    if (c&&!air.has(c.block)) return {...c,distance};
    distance=Math.max(0,Math.min(next.x,next.y,next.z));
    // Half-open voxels: advance every tied axis. Cells touched only at an
    // edge/corner are not occupied by the ray (no arbitrary axis-order hits).
    for (const a of axes) if (next[a]-distance<=TIE_EPS) {
      cell[a]+=step[a];next[a]+=delta[a];
    }
  }
  return null;
}
// All geometry comes exclusively from this snapshot; missing cells are never
// synthesized, and observed air never occludes. No cache or live-world lookup.
export function traceSnapshot(snapshot,origin,direction,options={}) {
  const limits=bounds(options),eye=vector(origin,'origin'),d=directionVector(direction);
  return trace(snapshotIndex(snapshot),eye,d,limits);
}
export function targetScreen(snapshot,camera,screen,options={}) {
  const c=cameraView(camera);
  return traceSnapshot(snapshot,c.eye,screenRay(c,screen),options);
}
export function renderSnapshot(snapshot,camera,options={}) {
  const c=cameraView(camera),limits=bounds(options);
  if (c.width*c.height*limits.maxSteps>RENDER_LIMITS.work) throw new RangeError('render work cap');
  const cells=snapshotIndex(snapshot),rgb=new Uint8Array(c.width*c.height*3);
  for (let y=0;y<c.height;y++) for (let x=0;x<c.width;x++) {
    const d=directionVector(screenRay(c,{x:(x+.5)/c.width,y:(y+.5)/c.height}));
    const hit=trace(cells,c.eye,d,limits);
    rgb.set(hit?(BUILD_PALETTE[hit.block]??unmapped):background,3*(y*c.width+x));
  }
  return {width:c.width,height:c.height,rgb};
}
