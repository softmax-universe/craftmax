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
import {OwnerStorageTimeline,aliasSaved} from './owner-storage-transition.mjs';
export {aliasSaved};
const clone=structuredClone;
// The reusable timeline exposes no writer after the first host takes custody.
// Keep that capability module-private across clean-session host replacements.
const storageWriters=new WeakMap();
const point=p=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const inside=(p,c)=>point(p)&&['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
const chest=p=>point(p)&&['minecraft:chest','minecraft:barrel','minecraft:trapped_chest'].includes(p.block);
export class OwnerJobsHost {
 #body;#context;#deliver;#custody;#owner;#claim;#mode;#memory;#direct;#storage;#storageAdvance;
 #wall;#observeTransition;#observing=false;
 #closed=false;#tail=Promise.resolve();#fault;#state={status:'idle',questions:0,jobs:0};#seen=new Set();
 constructor({body,context,deliver,root,claim,allowed_blocks=['minecraft:stone'],mode,observeTransition=undefined,storageTimeline=undefined}){
  if(observeTransition!==undefined&&typeof observeTransition!=='function')throw Error('invalid owner jobs observer');
  if(storageTimeline!==undefined&&(mode!=='storage'||!OwnerStorageTimeline.isTimeline(storageTimeline)))throw Error('invalid storage timeline');
  this.#observeTransition=observeTransition;
  const c=context(body);
  if(!c?.custody||!c.owner||c.villager||!['wall','storage'].includes(mode)||!point(claim?.min)||!point(claim?.max)
   ||!inside(claim.min,claim)||!inside(claim.max,claim))throw Error('invalid owner job authority');
  const needed=mode==='wall'?['mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply']:['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.reply'];
  if(needed.some(op=>!c.ops.includes(op)))throw Error('owner job capability not advertised');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;this.#owner=c.owner;
  this.#claim=clone(claim);this.#mode=mode;
  if(mode==='storage'){
   this.#memory=new AliasStore(root,c.owner,body);
   this.#storage=storageTimeline??new OwnerStorageTimeline(body,observeTransition);
   this.#storageAdvance=storageWriters.get(this.#storage);
   if(!this.#storageAdvance){this.#storageAdvance=this.#storage.claimWriter();storageWriters.set(this.#storage,this.#storageAdvance);}
   this.#storageAdvance('storage.open',{context:{owner:c.owner,custody:c.custody,name:c.name,policy:clone(c.policy),ops:clone(c.ops),claim:clone(claim)},aliases:JSON.parse(JSON.stringify(this.#memory.snapshot()))});
  }
  if(mode==='wall')this.#wall=initialOwnerWallMemory(body,claim,allowed_blocks);
  this.#direct=new DirectMindHost({body,context,deliver,claim,
   observeTransition:mode==='wall'?(event,before,actual)=>{
    if(!this.#current())throw Error('owner-wall controller unavailable');
    if(!isDeepStrictEqual(before,this.#wall.core))throw this.#poison(Error('owner-wall core checkpoint mismatch'));
    this.#advance('owner-wall.core',event,actual);
   }:(event,before,actual)=>{
    try{
     if(!isDeepStrictEqual(this.#storage.snapshot().direct,before))throw Error('direct checkpoint mismatch');
     const out=this.#storageAdvance('storage.direct',{event});
     if(!isDeepStrictEqual({actions:out.actions,memory:out.memory.direct},actual))throw Error('direct storage parity mismatch');
     if(!this.#current())throw Error('storage authority closed during observation');
    }catch(error){throw this.#poison(error);}
   }});
 }
 #poison(error){this.#fault=error;this.#closed=true;this.#direct?.close();return error;}
 #guard(){if(this.#observing)throw this.#poison(Error('reentrant owner-wall observation'));this.#storage?.check(true);}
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
  if(this.#mode==='storage'){
   if(/^stop[.!]?$/i.test(line)){
    const task=this.#storageHandle(line,p).catch(e=>{this.#fault=e;this.#closed=true;this.#direct?.close();});
    this.#tail=Promise.all([this.#tail,task]).then(()=>{});
   }else if(this.#storage.snapshot().state.status!=='stopping'){
    this.#tail=this.#tail.then(()=>this.#storageHandle(line,p)).catch(e=>{
     this.#fault=e;
     try{if(this.#storage.snapshot().state.status==='stopping')return;}catch{}
     this.#closed=true;this.#direct?.close();
    });
   }
   return;
  }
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
 }
 async #storageHandle(line,heard){
  if(!this.#current())return;
  const out=this.#storageAdvance('storage.owner',{line,heard,ids:{reply:`owner-job-${randomUUID()}`,job:randomUUID(),stop:`owner-stop-${randomUUID()}`}});
  for(const action of out.actions){
   if(!this.#current())return;
   if(action.kind==='alias.remember'){
    this.#memory.rememberInstruction(action.name,action.pos);
    this.#storageAdvance('storage.persisted',{aliases:JSON.parse(JSON.stringify(this.#memory.snapshot()))});
   }else if(action.kind==='owner.job'){
    const result=await this.#direct.start(action.job);
    if(this.#current()&&this.#storage.snapshot().state.status!=='stopping')this.#storageAdvance('storage.settled',{result});
   }else{
    if(action.kind==='mc.stop')this.#direct.close();
    const c=this.#context(this.#body);
    if(action.kind==='mc.reply'&&filterLine(action.payload.text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')throw Error('unreviewed owner job line');
    const result=await this.#deliver(action,this.#custody,()=>this.#current());
    if(this.#current())this.#storageAdvance('storage.receipt',{action,result});
    if(action.kind==='mc.stop')this.close();
   }
  }
 }
 snapshot(){this.#guard();if(this.#fault)throw this.#fault;return this.#storage?this.#storage.snapshot().state:clone(this.#state);}
 flush(){this.#guard();return this.#flush();}
 async #flush(){await this.#tail;if(this.#fault)throw this.#fault;}
 close(){
  this.#guard();
  if(this.#closed)return;
  try{this.#storageAdvance?.('storage.close',{});}catch(error){this.#fault=error;}
  this.#closed=true;this.#direct?.close();
 }
}
