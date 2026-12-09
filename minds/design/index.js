import {createHash} from 'node:crypto';
import {buildBlock,buildPosition,expandBuild} from '../core/build-shapes.js';
import {interpret,fields,blockName,bounded,key,order,LIMITS} from './geometry.js';
export {LIMITS};
const digest = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const canonical = v => Array.isArray(v)?v.map(canonical):v&&typeof v==='object'
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;

// Relative grid import boundary, also shared by future local mesh/critique ports.
// Parts are semantic labels, never permission grants. External duplicate cells fail.
export function createArtifact(input) {
  if(!Array.isArray(input)||!input.length||input.length>LIMITS.cells)throw new RangeError('design requires 1..4096 cells');
  const seen=new Set();
  const cells=bounded(input.map(c=>{
    fields(c,['x','y','z','block'],['part']); blockName(c.block);
    if(c.part!==undefined&&(typeof c.part!=='string'||!/^[-a-zA-Z0-9_]{1,48}$/.test(c.part)))throw new TypeError('invalid cell part');
    if(seen.has(key(c)))throw new TypeError('duplicate design cell');seen.add(key(c));
    return {x:c.x,y:c.y,z:c.z,block:c.block,...(c.part===undefined?{}:{part:c.part})};
  })).sort(order);
  const axes=['x','y','z'], min={},max={},dimensions={};
  for(const axis of axes) {
    min[axis]=Math.min(...cells.map(c=>c[axis]));max[axis]=Math.max(...cells.map(c=>c[axis]));
    dimensions[axis]=max[axis]-min[axis]+1;
    if(dimensions[axis]>LIMITS.dimension)throw new RangeError('design dimension cap exceeded');
  }
  const counts=new Map();for(const c of cells)counts.set(c.block,(counts.get(c.block)||0)+1);
  const materials=Object.fromEntries([...counts].sort(([a],[b])=>a<b?-1:a>b?1:0));
  return {version:1,revision:`sha256:${digest({version:1,cells})}`,cells,bounds:{min,max},dimensions,materials};
}
export const compileDesign = program => createArtifact(interpret(program));
// Model-facing entry point: data only, with a byte-equivalent ASCII upper bound
// before parsing (UTF-16 length cap also bounds worst-case UTF-8 to 512 KiB).
export function parseDesign(text) {
  if(typeof text!=='string'||text.length>131072)throw new RangeError('design JSON cap exceeded');
  return compileDesign(JSON.parse(text));
}
export function validateArtifact(artifact) {
  fields(artifact,['version','revision','cells','bounds','dimensions','materials']);
  const expected=createArtifact(artifact.cells);
  if(JSON.stringify(canonical(artifact))!==JSON.stringify(canonical(expected)))throw new TypeError('design metadata/revision mismatch');
  return expected;
}
// A draft is not an approval or proof of support/reach/stock. The existing typed
// controller and adapter retain all authority; only supported blocks may cross.
export function toBuildParams(artifact, context) {
  const a=validateArtifact(artifact);fields(context,['origin','source'],['claim']);
  if(!buildPosition(context.origin)||!buildPosition(context.source))throw new TypeError('invalid build origin/source');
  if(context.claim!==undefined) {
    fields(context.claim,['min','max']);
    if(!buildPosition(context.claim.min)||!buildPosition(context.claim.max)
      ||['x','y','z'].some(k=>context.claim.min[k]>context.claim.max[k]))throw new TypeError('invalid claim');
  }
  const placements=a.cells.map(c=>{
    const p={x:c.x+context.origin.x,y:c.y+context.origin.y,z:c.z+context.origin.z,block:c.block};
    if(!buildBlock(p.block))throw new TypeError('unsupported build palette; draft only');
    if(context.claim&&['x','y','z'].some(k=>p[k]<context.claim.min[k]||p[k]>context.claim.max[k]))throw new TypeError('design outside claim');
    return p;
  });
  // Reuse the executor's actual validation/order, including height and source overlap.
  const source={...context.source};
  return {source,placements:expandBuild({source,placements})};
}
