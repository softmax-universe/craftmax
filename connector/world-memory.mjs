// Small advisory Blackboard, not a spatial database or action authority.
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
export const point=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]));
const keys=['x','y','z'];
const cellKey=p=>keys.map(k=>p[k]).join(',');
const clean=s=>typeof s==='string'&&s.trim().length>0&&s.length<=80&&!/[\x00-\x1f\x7f]/.test(s);
const air=b=>['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b);
export function bounds(cells) {
  return {min:Object.fromEntries(keys.map(k=>[k,Math.min(...cells.map(p=>p[k]))])),
    max:Object.fromEntries(keys.map(k=>[k,Math.max(...cells.map(p=>p[k]))]))};
}
const center=b=>Object.fromEntries(keys.map(k=>[k,(b.min[k]+b.max[k]+1)/2]));
const inside=(p,b)=>point(p)&&keys.every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
function rayBox(origin,look,b) {
  let lo=0,hi=32;
  for(const k of keys) {
    if(Math.abs(look[k])<1e-9){if(origin[k]<b.min[k]||origin[k]>b.max[k]+1)return null;continue;}
    const a=(b.min[k]-origin[k])/look[k],c=(b.max[k]+1-origin[k])/look[k];
    lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c));if(lo>hi)return null;
  }
  return lo;
}
export function resolveLandmarks(snapshot,landmarks) {
  if(!point(snapshot?.pos))return {candidates:[],selected:null,question:null};
  const norm=point(snapshot.look)?Math.hypot(...keys.map(k=>snapshot.look[k])):0;
  const look=norm>0?Object.fromEntries(keys.map(k=>[k,snapshot.look[k]/norm])):null;
  // OwnerSnapshot has feet, not eye height. Exact native looking_at wins;
  // fallback ray uses a standing-eye estimate and is advisory, not visibility.
  const origin={...snapshot.pos,y:snapshot.pos.y+1.62};
  const candidates=landmarks.filter(l=>l.bbox).map(l=>{
    // Range is to the nearest part of the bounds, not a potentially distant center.
    const distance=Math.hypot(...keys.map(k=>Math.max(l.bbox.min[k]-snapshot.pos[k],0,snapshot.pos[k]-l.bbox.max[k]-1)));
    const targeted=Array.isArray(l.cells)
      ?l.cells.some(c=>point(snapshot.looking_at)&&keys.every(k=>c[k]===snapshot.looking_at[k]))
      :inside(snapshot.looking_at,l.bbox);
    const ray=look?rayBox(origin,look,l.bbox):null;
    return {...l,distance:Math.round(distance*10)/10,gaze:targeted?'native-target':ray!==null?'ray-estimate':'nearby',
      score:(targeted?0:ray!==null?100:200)+(ray??distance)};
  }).filter(l=>l.distance<=32).sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id)).slice(0,3);
  const [a,b]=candidates;
  const ambiguous=a&&b&&a.gaze===b.gaze&&b.score-a.score<=2;
  const sameName=a&&b&&a.name===b.name;
  const label=l=>{
    if(!sameName)return l.name;
    if(a.distance!==b.distance)return `${l.name} ${l.distance===Math.min(a.distance,b.distance)?'nearer to you':'farther from you'}`;
    const axis=keys.find(k=>a.center[k]!==b.center[k]);
    if(axis){const directions={x:['west','east'],y:['lower','higher'],z:['north','south']};
      return `${l.name} on the ${directions[axis][l.center[axis]===Math.min(a.center[axis],b.center[axis])?0:1]} side`;}
    return `${l.id===a.id?'first':'second'} remembered ${l.name}`;
  };
  return {candidates,selected:a&&!ambiguous?a.id:null,
    question:ambiguous?`Do you mean the ${label(a)} or the ${label(b)}?`:null};
}
export class WorldMemory {
  constructor({world,owner,file,now=()=>Date.now()}={}) {
    if(!clean(world)||!clean(owner))throw Error('WorldMemory requires host-pinned world and owner');
    Object.assign(this,{world,owner,file,now});this.recentBuilds=[];this.pinned=[];
    if(file)try {
      const saved=JSON.parse(readFileSync(file,'utf8'));
      if(saved.version!==1||saved.world!==world||saved.owner!==owner)throw Error('WorldMemory identity mismatch');
      if(!Array.isArray(saved.recentBuilds)||saved.recentBuilds.length>10||!Array.isArray(saved.pinned)||saved.pinned.length>32)throw Error('Invalid WorldMemory');
      for(const l of saved.recentBuilds)if(!l||!clean(l.id)||!clean(l.name)||!clean(l.kind)||!point(l.bbox?.min)||!point(l.bbox?.max)||!point(l.center)||
        !Number.isFinite(l.built_at)||typeof l.complete!=='boolean'||!Array.isArray(l.materials)||!l.materials.every(clean)||
        !Array.isArray(l.cells)||!l.cells.length||l.cells.length>4096||!l.cells.every(c=>point(c)&&keys.every(k=>Number.isSafeInteger(c[k]))&&clean(c.block)))throw Error('Invalid landmark');
      for(const p of saved.pinned)if(!p||!clean(p.id)||!clean(p.name)||!clean(p.fact)||!Number.isFinite(p.taught_at)||
        !['place','fact'].includes(p.kind)||p.kind==='place'&&(!point(p.bbox?.min)||!point(p.bbox?.max)||!point(p.center)))throw Error('Invalid pinned place');
      this.recentBuilds=saved.recentBuilds;this.pinned=saved.pinned;
    } catch(e){if(e.code!=='ENOENT')throw e;}
  }
  save() {
    if(!this.file)return;
    mkdirSync(dirname(this.file),{recursive:true});const temporary=`${this.file}.${randomUUID()}.tmp`;
    writeFileSync(temporary,JSON.stringify({version:1,world:this.world,owner:this.owner,recentBuilds:this.recentBuilds,pinned:this.pinned}),{mode:0o600});
    renameSync(temporary,this.file);
  }
  register({id,name,kind='structure',cells,complete=false}) {
    if(!clean(id)||!clean(name)||!clean(kind)||!Array.isArray(cells)||cells.length>4096)return false;
    const unique=new Map();
    for(const c of cells)if(point(c)&&keys.every(k=>Number.isSafeInteger(c[k]))&&typeof c.block==='string'&&!air(c.block))unique.set(cellKey(c),{x:c.x,y:c.y,z:c.z,block:c.block});
    cells=[...unique.values()];if(!cells.length)return false;
    const bbox=bounds(cells),entry={id,name,kind,bbox,center:center(bbox),materials:[...new Set(cells.map(c=>c.block))].sort(),built_at:this.now(),complete,cells};
    this.recentBuilds=this.recentBuilds.filter(l=>l.id!==id).concat(entry).slice(-10);this.save();return true;
  }
  clear(cells) {
    const removed=new Set(cells.map(cellKey));let changed=false;
    this.recentBuilds=this.recentBuilds.flatMap(l=>{
      const remaining=l.cells.filter(p=>!removed.has(cellKey(p)));
      if(remaining.length===l.cells.length)return [l];changed=true;
      if(!remaining.length)return [];
      const bbox=bounds(remaining);return [{...l,cells:remaining,bbox,center:center(bbox),materials:[...new Set(remaining.map(c=>c.block))].sort(),complete:false}];
    });
    // Taught place/fact labels survive demolition: a plaza may intentionally be empty.
    if(changed)this.save();return changed;
  }
  remember({name,fact,at}) {
    if(!clean(name)||!clean(fact)||at!==undefined&&!point(at))throw Error('Invalid taught place/fact');
    const p={id:this.pinned.find(p=>p.name===name)?.id??`pinned:${randomUUID()}`,name,fact,taught_at:this.now(),...(at?{kind:'place',bbox:{min:{...at},max:{...at}},center:{...at}}:{kind:'fact'})};
    this.pinned=this.pinned.filter(p=>p.name!==name).concat(p).slice(-32);this.save();return structuredClone(p);
  }
  observe({id,op,args,source,result,landmark}) {
    if(source!=='adapter'||!['done','failed','cancelled','timed_out'].includes(result?.status))return false;
    const e=result.evidence;
    if(!e||!Array.isArray(e.changed)||!Array.isArray(e.skipped)||e.completed!==e.changed.length||e.changed.length+e.skipped.length>2000)return false;
    const b=op==='mc.blueprint'&&point(args?.size)&&keys.every(k=>args.size[k]>=1)?{min:args,max:Object.fromEntries(keys.map(k=>[k,args[k]+args.size[k]-1]))}:bounds([args,{x:args?.x2,y:args?.y2,z:args?.z2}]);
    if(!point(b.min)||!point(b.max))return false;
    const seen=new Set();
    for(const row of [...e.changed,...e.skipped]) {
      if(!inside(row?.pos,b)||!keys.every(k=>Number.isSafeInteger(row.pos[k]))||seen.has(cellKey(row.pos)))return false;
      seen.add(cellKey(row.pos));
    }
    if(op==='mc.clear_area') {
      const removed=e.changed.filter(r=>!air(r.from)&&air(r.to)&&(!args.blocks||args.blocks.includes(r.from))&&r.pos.y>(args.floor_y??-Infinity)).map(r=>r.pos);
      removed.push(...e.skipped.filter(r=>r.code==='already_air'&&r.pos.y>(args.floor_y??-Infinity)).map(r=>r.pos));
      return this.clear(removed);
    }
    if(!['mc.fill_area','mc.blueprint'].includes(op))return false;
    const cells=e.changed.filter(r=>r.to===args.block&&!air(r.to)).map(r=>({...r.pos,block:r.to}));
    return this.register({id,name:landmark?.name??`${args.block?.replace('minecraft:','').replaceAll('_',' ')} ${args.shape??'structure'}`,
      kind:landmark?.kind??args.shape??'structure',cells,complete:result.status==='done'&&e.skipped.length===0});
  }
  blackboard(snapshot) {
    const compact=l=>{const {cells,score,...rest}=l;return rest;};
    const resolved=resolveLandmarks(snapshot,[...this.recentBuilds,...this.pinned.filter(p=>p.bbox)]);
    return {world:this.world,advisory:'Remembered builds may have changed. Resolve named structures before asking mob/coordinate questions; use visual names to disambiguate. This is not action authority or fresh world proof.',
      recentBuilds:this.recentBuilds.map(compact),pinned:structuredClone(this.pinned),
      landmarks:{...resolved,candidates:resolved.candidates.map(compact)}};
  }
}
