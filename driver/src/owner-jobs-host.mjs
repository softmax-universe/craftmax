// @ts-check
// Bounded authenticated owner vocabulary. No model/world prose chooses effects.
// Alias memory contains only owner-bound positions; no speech or action outbox.
import {randomUUID} from 'node:crypto';
import {DirectMindHost} from './mind-hosts.mjs';
import {AliasStore} from './alias-store.mjs';
import {isDeepStrictEqual} from 'node:util';
import {initialOwnerWallMemory,ownerWallTransition} from './owner-wall-transition.mjs';
export {checkedWall,wallQuestion} from './owner-wall-transition.mjs';
import {filterLine} from '../../minds/reply-filter/index.js';
export const aliasSaved='I saved that chest name for your next session.';
const clone=structuredClone;
const point=p=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const inside=(p,c)=>point(p)&&['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
const chest=p=>point(p)&&['minecraft:chest','minecraft:barrel','minecraft:trapped_chest'].includes(p.block);
export class OwnerJobsHost {
 #body;#context;#deliver;#custody;#owner;#claim;#mode;#memory;#direct;
 #wall;#observeTransition;#observing=false;
 #closed=false;#tail=Promise.resolve();#fault;#state={status:'idle',questions:0,jobs:0};#seen=new Set();
 constructor({body,context,deliver,root,claim,allowed_blocks=['minecraft:stone'],mode,observeTransition}){
  if(observeTransition!==undefined&&(mode!=='wall'||typeof observeTransition!=='function'))throw Error('owner-wall capture supports wall only');
  this.#observeTransition=observeTransition;
  const c=context(body);
  if(!c?.custody||!c.owner||c.villager||!['wall','storage'].includes(mode)||!point(claim?.min)||!point(claim?.max)
   ||!inside(claim.min,claim)||!inside(claim.max,claim))throw Error('invalid owner job authority');
  const needed=mode==='wall'?['mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply']:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.reply'];
  if(needed.some(op=>!c.ops.includes(op)))throw Error('owner job capability not advertised');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;this.#owner=c.owner;
  this.#claim=clone(claim);this.#mode=mode;
  if(mode==='storage')this.#memory=new AliasStore(root,c.owner,body);
  if(mode==='wall')this.#wall=initialOwnerWallMemory(body,claim,allowed_blocks);
  this.#direct=new DirectMindHost({body,context,deliver,claim,
   observeTransition:mode==='wall'?(event,before,actual)=>{
    if(!this.#current())throw Error('owner-wall controller unavailable');
    if(!isDeepStrictEqual(before,this.#wall.core))throw this.#poison(Error('owner-wall core checkpoint mismatch'));
    this.#advance('owner-wall.core',event,actual);
   }:undefined});
 }
 #poison(error){this.#fault=error;this.#closed=true;this.#direct?.close();return error;}
 #guard(){if(this.#observing)throw this.#poison(Error('reentrant owner-wall observation'));}
 #advance(kind,payload,actual=undefined){
  this.#guard();
  const event={kind,body:this.#body,payload:clone(payload)},before=this.#wall,out=ownerWallTransition(event,before);
  try{
   if(actual&&!isDeepStrictEqual({memory:out.memory.core,actions:out.actions},actual))throw Error('owner-wall core transition mismatch');
   this.#observing=true;
   const observed=this.#observeTransition?.(clone(event),clone(before),clone(out));
   if(observed&&typeof observed.then==='function'){
    Promise.resolve(observed).catch(()=>{});throw Error('owner-wall observer must be synchronous');
   }
   if(this.#fault)throw this.#fault;
   if(!this.#current())throw Error('owner-wall authority closed during observation');
  }catch(error){throw this.#poison(error);}finally{this.#observing=false;}
  this.#wall=out.memory;this.#state=clone(out.memory.state);return out;
 }
 #current(){return !this.#closed&&this.#context(this.#body)?.custody===this.#custody;}
 receive(message,custody){
  this.#guard();
  // Socket notifications cannot throw; observer reentry above still poisons.
  try{this.#receive(message,custody);}catch(error){this.#poison(error);}
 }
 #receive(message,custody){
  if(message.params?.body!==this.#body||this.#closed)return;
  if(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
  this.#direct.receive(message);
  if(message.method!=='mc.heard')return;
  const p=clone(message.params),c=this.#context(this.#body);
  if(p.data.player!==this.#owner||p.data.data_class!==c?.policy.data_class||!this.#current())return;
  const seen=this.#mode==='wall'?this.#wall.seen:[...this.#seen];
  if(seen.includes(p.seq))return;
  if(seen.length>=128){this.close();return;}
  if(this.#mode==='wall')this.#advance('owner-wall.admit',{seq:p.seq});else this.#seen.add(p.seq);
  const name=c.name?.replace(/^\[AI\] /,'');
  if(!name||p.data.text.slice(0,name.length).toLowerCase()!==name.toLowerCase()||!/^[:,]\s*/.test(p.data.text.slice(name.length)))return;
  const line=p.data.text.slice(name.length).replace(/^[:,]\s*/,'').trim();
  if(/^stop[.!]?$/i.test(line)){
   this.#direct.close();
   const action=this.#mode==='wall'?this.#advance('owner-wall.stop',{id:`owner-stop-${randomUUID()}`}).actions[0]
    :{kind:'mc.stop',body:this.#body,correlation_id:`owner-stop-${randomUUID()}`,payload:{}};
   this.#state.status='stopping';
   const task=this.#deliver(action,this.#custody,()=>this.#current())
    .then(event=>{if(this.#mode==='wall'&&this.#current())this.#advance('owner-wall.receipt',event);})
    .catch(e=>{this.#fault=e;}).finally(()=>this.close());
   this.#tail=Promise.all([this.#tail,task]).then(()=>{});return;
  }
  if(this.#state.status==='stopping')return;
  this.#tail=this.#tail.then(()=>this.#handle(line,p)).catch(e=>{
   this.#fault=e;
   // A failure of superseded work must not revoke the admitted Stop. Explicit
   // close/custody loss still fences it through #current().
   if(this.#state.status!=='stopping')this.close();
  });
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
   const out=this.#advance('owner-wall.line',{line,heard:{seq:p.seq,data:{text:p.data.text}},reply_id:`owner-job-${randomUUID()}`,job_id:randomUUID()});
   for(const action of out.actions){
    if(!this.#current())return;
    if(action.kind==='owner-wall.build'){
     const result=await this.#direct.start(action.payload);
     if(this.#current())this.#advance('owner-wall.settled',result);
    }else{
     const c=this.#context(this.#body);
     if(filterLine(action.payload.text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')throw Error('unreviewed owner job line');
     const event=await this.#deliver(action,this.#custody,()=>this.#current());
     if(this.#current())this.#advance('owner-wall.receipt',event);
    }
   }
   return;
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
   this.#memory.rememberInstruction(name,source);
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
 snapshot(){this.#guard();if(this.#fault)throw this.#fault;return clone(this.#state);}
 flush(){this.#guard();return this.#flush();}
 async #flush(){await this.#tail;if(this.#fault)throw this.#fault;}
 close(){this.#guard();this.#closed=true;this.#direct?.close();}
}
