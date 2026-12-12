// Pure, additive-only planning from fresh host-supplied visible block facts.
// Missing cells are UNKNOWN, not air. The adapter remains final authority.
import {buildPosition,buildBlock,cell,cellKey,expandBuild} from './build-shapes.js';
import {inClaim} from './build-access.js';
const exact=(v,fields,optional=[])=>v&&typeof v==='object'&&!Array.isArray(v)
  && fields.every(k=>Object.hasOwn(v,k)) && Object.keys(v).every(k=>[...fields,...optional].includes(k));
const natural=new Set(['stone','dirt','grass_block','deepslate','bedrock','sandstone','red_sandstone','granite','diorite','andesite','tuff','calcite','end_stone','netherrack','basalt','blackstone','terracotta','clay'].map(n=>`minecraft:${n}`));
export const buildDefaults=Object.freeze({
  floor:Object.freeze({width:5,depth:5}), wall:Object.freeze({width:5,height:3}),
  pillar:Object.freeze({height:3}), hut:Object.freeze({width:5,depth:5,height:3}),
  pyramid:Object.freeze({width:5,depth:5,height:3}),
});
export function validSurvey(s) {
  return exact(s,['jobId','claim','blocks','protected']) && typeof s.jobId==='string' && s.jobId.length>0 && s.jobId.length<=128
    && exact(s.claim,['min','max']) && buildPosition(s.claim.min) && buildPosition(s.claim.max)
    && ['x','y','z'].every(k=>s.claim.min[k]<=s.claim.max[k])
    && Array.isArray(s.blocks) && s.blocks.length>0 && s.blocks.length<=32768
    && s.blocks.every(b=>exact(b,['pos','block'],['state']) && buildPosition(b.pos) && inClaim(b.pos,s.claim)
      && typeof b.block==='string' && /^minecraft:[a-z0-9_]{1,128}$/.test(b.block)
      && (!Object.hasOwn(b,'state') || typeof b.state==='string' && b.state.length>=1 && b.state.length<=512))
    && new Set(s.blocks.map(b=>cellKey(b.pos))).size===s.blocks.length
    && Array.isArray(s.protected) && s.protected.length<=32768
    && s.protected.every(p=>buildPosition(p) && inClaim(p,s.claim))
    && new Set(s.protected.map(cellKey)).size===s.protected.length;
}
function evidence(s) {
  if(!validSurvey(s))throw new TypeError('invalid survey');
  const blocks=new Map(s.blocks.map(b=>[cellKey(b.pos),b.block]));
  const protectedCells=new Set(s.protected.map(cellKey));
  const safe=p=>buildPosition(p)&&inClaim(p,s.claim)&&!protectedCells.has(cellKey(p));
  return {safe,air:p=>safe(p)&&blocks.get(cellKey(p))==='minecraft:air',
    ground:p=>safe(p)&&natural.has(blocks.get(cellKey(p)))};
}
const volume=(params)=>{
  const {width=1,depth=1,height=1}=params.size, out=[];
  if(width*depth*height>4096)throw new TypeError('survey volume too large');
  for(let x=0;x<width;x++)for(let z=0;z<depth;z++)for(let y=0;y<height;y++)
    out.push({x:params.origin.x+x,y:params.origin.y+y,z:params.origin.z+z});
  return out;
};
/** First caller-ordered candidate whose entire bounding volume is empty and
 * every footprint column has known natural, unprotected support. Hollow builds
 * reserve their interiors too. protected includes player-built terrain blocks. */
export function surveyFootprint(params,origins,survey) {
  const e=evidence(survey);
  if(!Array.isArray(origins)||!origins.length||origins.length>64||!origins.every(buildPosition))throw new TypeError('invalid candidate origins');
  for(const origin of origins) {
    const candidate={...params,origin};
    const {width=1,depth=1,height=1}=params.size??{};
    if(params.source && params.source.x>=origin.x && params.source.x<origin.x+width
      && params.source.z>=origin.z && params.source.z<origin.z+depth
      && params.source.y>=origin.y && params.source.y<origin.y+height)continue;
    const placements=expandBuild(candidate); // Validate size/palette before loops.
    const cells=volume(candidate), base=cells.filter(p=>p.y===origin.y);
    if(cells.every(p=>e.air(p)&&cellKey(p)!==cellKey(params.source))
      && base.every(p=>e.ground({...p,y:p.y-1})))return {origin:cell(origin),placements};
  }
  return null;
}
/** One-block-wide full-block road. BFS only on supported empty columns;
 * no excavation, floating fill, diagonal jumps, gaps or out-of-claim shortcuts.
 * Coordinates denote the new road's solid floor, not the walker's feet. */
export function planRoad({source,start,end,block},survey) {
  const e=evidence(survey);
  if(!buildPosition(source)||!buildPosition(start)||!buildPosition(end)||!buildBlock(block)
    || !inClaim(source,survey.claim))throw new TypeError('invalid road');
  const nodes=new Map();
  for(const b of survey.blocks) {
    const p=b.pos;
    if(b.block!=='minecraft:air'||cellKey(p)===cellKey(source))continue;
    if(e.ground({...p,y:p.y-1}) && [0,1,2,3].every(d=>e.air({...p,y:p.y+d})))nodes.set(cellKey(p),cell(p));
    if(nodes.size>4096)throw new TypeError('road search too large');
  }
  const first=cellKey(start),last=cellKey(end);
  if(!nodes.has(first)||!nodes.has(last))return null;
  const queue=[first], parents=new Map([[first,null]]);
  for(let i=0;i<queue.length&&!parents.has(last);i++) {
    const p=nodes.get(queue[i]);
    for(const [dx,dz] of [[1,0],[0,1],[-1,0],[0,-1]])for(const dy of [0,1,-1]) {
      const k=cellKey({x:p.x+dx,y:p.y+dy,z:p.z+dz});
      if(nodes.has(k)&&!parents.has(k)){parents.set(k,queue[i]);queue.push(k);}
    }
  }
  if(!parents.has(last))return null;
  const path=[];for(let k=last;k!==null;k=parents.get(k))path.push(nodes.get(k));
  path.reverse();
  return {path,placements:path.map(p=>({...p,block}))};
}
/** Opt-in surveyed forms compile into the existing required-act executor. */
export function prepareSurveyBuild(params,survey) {
  if(!validSurvey(survey)||!buildPosition(params?.source)||!inClaim(params.source,survey.claim))throw new TypeError('survey required');
  if(params.shape==='road') {
    if(!exact(params,['source','shape','start','end','block']))throw new TypeError('invalid road fields');
    const road=planRoad(params,survey);
    if(!road)throw new TypeError('no walkable road');
    return {...road,announcement:null};
  }
  const fields=['source','shape','block',Object.hasOwn(params,'origins')?'origins':'origin'];
  const defaults=!Object.hasOwn(params,'size');
  if(!defaults)fields.push('size');
  if(!exact(params,fields)||!Object.hasOwn(buildDefaults,params.shape))throw new TypeError('invalid survey build');
  const size=defaults?buildDefaults[params.shape]:params.size;
  const {origins, ...rest}=params;
  const selected=surveyFootprint({...rest,size},origins??[params.origin],survey);
  if(!selected)throw new TypeError('no empty supported footprint');
  const dimensions=Object.entries(size).map(([k,v])=>`${k} ${v}`).join(', ');
  return {...selected,announcement:defaults?`Build defaults: ${params.shape}; ${dimensions} blocks.`:null};
}
