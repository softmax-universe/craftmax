// Bounded authenticated owner vocabulary. No model/world prose chooses effects.
// Alias memory contains only owner-bound positions; no speech or action outbox.
import {randomUUID} from 'node:crypto';
import {DirectMindHost} from './mind-hosts.mjs';
import {AliasStore} from './alias-store.mjs';
import {expandBuild} from '../../minds/core/build-shapes.js';
import {filterLine} from '../../minds/reply-filter/index.js';
export const wallQuestion='Where is the source chest and wall origin, and what width, height and material should I use?';
export const aliasSaved='I saved that chest name for your next session.';
const clone=structuredClone;
const point=p=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const inside=(p,c)=>point(p)&&['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
const chest=p=>point(p)&&['minecraft:chest','minecraft:barrel','minecraft:trapped_chest'].includes(p.block);
export function checkedWall(line,claim,blocks){
 const m=line.match(/^source \((-?\d+),\s*(-?\d+),\s*(-?\d+)\), wall at \((-?\d+),\s*(-?\d+),\s*(-?\d+)\), width (\d+) height (\d+) (minecraft:[a-z_]+)[.!]?$/i);
 if(!m)return null;
 const n=m.slice(1,9).map(Number),block=m[9].toLowerCase();
 if(!blocks.includes(block))return null;
 const params={source:{x:n[0],y:n[1],z:n[2]},shape:'wall',origin:{x:n[3],y:n[4],z:n[5]},size:{width:n[6],height:n[7]},block};
 let cells;try{cells=expandBuild(params);}catch{return null;}
 if(!inside(params.source,claim)||!inside({...params.source,y:params.source.y+1},claim)||cells.some(p=>!inside(p,claim))
   ||cells.some(p=>['x','y','z'].every(k=>p[k]===params.source[k])))return null;
 return params;
}
export class OwnerJobsHost {
 #body;#context;#deliver;#custody;#owner;#claim;#blocks;#mode;#memory;#direct;
 #closed=false;#tail=Promise.resolve();#fault;#state={status:'idle',questions:0,jobs:0};#seen=new Set();#epoch=randomUUID();
 constructor({body,context,deliver,root,claim,allowed_blocks=['minecraft:stone'],mode}){
  const c=context(body);
  if(!c?.custody||!c.owner||c.villager||!['wall','storage'].includes(mode)||!point(claim?.min)||!point(claim?.max)
   ||!inside(claim.min,claim)||!inside(claim.max,claim))throw Error('invalid owner job authority');
  const needed=mode==='wall'?['mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply']:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.reply'];
  if(needed.some(op=>!c.ops.includes(op)))throw Error('owner job capability not advertised');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;this.#owner=c.owner;
  this.#claim=clone(claim);this.#blocks=[...allowed_blocks];this.#mode=mode;
  if(mode==='storage')this.#memory=new AliasStore(root,c.owner,body);
  this.#direct=new DirectMindHost({body,context,deliver,claim});
 }
 #current(){return !this.#closed&&this.#context(this.#body)?.custody===this.#custody;}
 receive(message,custody){
  if(message.params?.body!==this.#body||this.#closed)return;
  if(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
  this.#direct.receive(message);
  if(message.method!=='mc.heard')return;
  const p=clone(message.params),c=this.#context(this.#body);
  if(p.data.player!==this.#owner||p.data.data_class!==c?.policy.data_class||!this.#current())return;
  if(this.#seen.has(p.seq))return;
  if(this.#seen.size>=128){this.close();return;}this.#seen.add(p.seq);
  const name=c.name?.replace(/^\[AI\] /,'');
  if(!name||p.data.text.slice(0,name.length).toLowerCase()!==name.toLowerCase()||!/^[:,]\s*/.test(p.data.text.slice(name.length)))return;
  const line=p.data.text.slice(name.length).replace(/^[:,]\s*/,'').trim();
  if(/^stop[.!]?$/i.test(line)){
   this.#direct.close();this.#state.status='stopping';
   const task=this.#deliver({kind:'mc.stop',body:this.#body,correlation_id:`owner-stop-${randomUUID()}`,payload:{}},this.#custody,()=>this.#current())
    .catch(e=>{this.#fault=e;}).finally(()=>this.close());
   this.#tail=Promise.all([this.#tail,task]).then(()=>{});return;
  }
  if(this.#state.status==='stopping')return;
  this.#tail=this.#tail.then(()=>this.#handle(line,p)).catch(e=>{this.#fault=e;this.close();});
 }
 async #say(text){
  if(!this.#current())return;
  const c=this.#context(this.#body);
  if(filterLine(text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')throw Error('unreviewed owner job line');
  return this.#deliver({kind:'mc.reply',body:this.#body,correlation_id:`owner-job-${randomUUID()}`,payload:{text}},this.#custody,()=>this.#current());
 }
 async #handle(line,p){
  if(!this.#current()||this.#state.status==='stopping')return;
  if(this.#mode==='wall'){
   if(this.#state.status==='idle'&&/^build a wall[.!]?$/i.test(line)){
    this.#state={...this.#state,status:'clarifying',questions:this.#state.questions+1};await this.#say(wallQuestion);return;
   }
   if(this.#state.status!=='clarifying')return;
   const params=checkedWall(line,this.#claim,this.#blocks);
   this.#state.status=params?'running':'invalid-answer';
   if(!params){await this.#say('That material or count is not supported.');return;}
   this.#state.params=clone(params);this.#state.jobs++;
   const result=await this.#direct.start({id:randomUUID(),kind:'build',params});
   this.#state.status=result.status??result.disposition;return;
  }
  const remember=line.match(/^that['’]s my ([a-z][a-z0-9_-]{0,47}) chest[.!]?$/i);
  const haul=line.match(/^put it in ([a-z][a-z0-9_-]{0,47})[.!]?$/i);
  const ray=p.data.looking_at,source=point(ray);
  if(!chest(ray)||!inside(source,this.#claim)||!inside({...source,y:source.y+1},this.#claim))return;
  if(remember){
   const aliases=this.#memory.snapshot().places,name=remember[1].toLowerCase();
   if(!Object.hasOwn(aliases,name)&&Object.keys(aliases).length>=32)throw Error('alias capacity exhausted');
   // No await between current-authority check and the atomic fsynced update.
   if(!this.#current())return;
   this.#memory.rememberInstruction(name,source,`${this.#epoch}:${p.seq}`);
   this.#state.status='remembered';await this.#say(aliasSaved);return;
  }
  if(haul){
   const aliases=this.#memory.snapshot().places,name=haul[1].toLowerCase();
   const to=Object.hasOwn(aliases,name)?aliases[name]:null;
   if(!inside(to,this.#claim)||!inside({...to,y:to.y+1},this.#claim)||['x','y','z'].every(k=>source[k]===to[k]))return;
   this.#state.status='running';this.#state.jobs++;
   const result=await this.#direct.start({id:randomUUID(),kind:'haul',params:{from:source,to:clone(to)}});
   this.#state.status=result.status??result.disposition;
  }
 }
 snapshot(){if(this.#fault)throw this.#fault;return clone(this.#state);}
 async flush(){await this.#tail;if(this.#fault)throw this.#fault;}
 close(){this.#closed=true;this.#direct?.close();}
}
