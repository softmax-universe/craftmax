// @ts-check
// Shared live/replay storage orchestration. No IO, model port or effect authority.
import {isDeepStrictEqual} from 'node:util';
import {initialMemory,step} from '../../minds/core/index.js';
export const aliasSaved='I saved that chest name for your next session.';
const clone=structuredClone;
const point=p=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const inside=(p,c)=>point(p)&&['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
export const initialStorageMemory=body=>({body,session:0,closed:true,authority:null,aliases:{places:{}},persisted:null,direct:null,state:{status:'idle',questions:0,jobs:0}});
export function ownerStorageTransition(event,before){
 if(event.body!==before.body)throw Error('invalid storage body');
 const memory=clone(before),actions=[],p=event.payload;
 switch(event.kind){
 case 'storage.open':
  if(!memory.closed||p.context.owner!==memory.authority?.owner&&memory.session>0)throw Error('invalid storage session');
  if(memory.session>0&&!isDeepStrictEqual(p.aliases,memory.persisted))throw Error('restored aliases differ from persisted memory');
  memory.session++;memory.closed=false;memory.authority=clone(p.context);memory.aliases=clone(p.aliases);memory.persisted=clone(p.aliases);
  memory.direct=initialMemory(memory.body);memory.state={status:'idle',questions:0,jobs:0};break;
 case 'storage.close':memory.closed=true;break;
 case 'storage.direct':{
  if(memory.closed||p.event.body!==memory.body)throw Error('closed storage direct input');
  const out=step(p.event,memory.direct);memory.direct=out.memory;actions.push(...out.actions);break;
 }
 case 'storage.persisted':
  if(memory.closed||!isDeepStrictEqual(p.aliases,memory.aliases))throw Error('alias persistence mismatch');
  memory.persisted=clone(p.aliases);break;
 case 'storage.settled':
  if(memory.closed)throw Error('closed storage settlement');
  memory.state.status=p.result.status??p.result.disposition;break;
 case 'storage.receipt':
  if(memory.closed)throw Error('closed storage receipt');
  memory.reply=clone(p);break;
 case 'storage.owner':{
  if(memory.closed)throw Error('closed storage instruction');
  const {line,heard,ids}=p,claim=memory.authority.claim;
  if(/^stop[.!]?$/i.test(line)){memory.state.status='stopping';actions.push({kind:'mc.stop',body:memory.body,correlation_id:ids.stop,payload:{}});break;}
  if(memory.state.status==='stopping')break;
  const remember=line.match(/^that['’]s my ([a-z][a-z0-9_-]{0,47}) chest[.!]?$/i),haul=line.match(/^put it in ([a-z][a-z0-9_-]{0,47})[.!]?$/i);
  const ray=heard.data.looking_at,source=point(ray);
  if(!['minecraft:chest','minecraft:barrel','minecraft:trapped_chest'].includes(ray?.block)||!inside(source,claim)||!inside({...source,y:source.y+1},claim))break;
  if(remember){
   const name=remember[1].toLowerCase(),aliases=memory.aliases.places;
   if(!Object.hasOwn(aliases,name)&&Object.keys(aliases).length>=32)throw Error('alias capacity exhausted');
   aliases[name]=source;memory.state.status='remembered';
   actions.push({kind:'alias.remember',name,pos:source},{kind:'mc.reply',body:memory.body,correlation_id:ids.reply,payload:{text:aliasSaved}});
  }else if(haul){
   const name=haul[1].toLowerCase(),to=Object.hasOwn(memory.aliases.places,name)?memory.aliases.places[name]:null;
   if(!inside(to,claim)||!inside({...to,y:to.y+1},claim)||['x','y','z'].every(k=>source[k]===to[k]))break;
   memory.state.status='running';memory.state.jobs++;
   actions.push({kind:'owner.job',job:{id:ids.job,kind:'haul',params:{from:source,to:clone(to)}}});
  }
  break;
 }
 default:throw Error('unsupported storage input');
 }
 return {actions,memory};
}
// A single timeline spans clean host sessions. Only open resets ephemeral direct
// state; it must follow close and prove exact owner-bound persisted continuity.
export class OwnerStorageTimeline {
 #memory;#observe;#observing=false;#fault;#claimed=false;
 constructor(body,observeTransition){this.#memory=initialStorageMemory(body);this.#observe=observeTransition;Object.freeze(this);}
 static isTimeline(value){return typeof value==='object'&&value!==null&&#memory in value&&Object.getPrototypeOf(value)===OwnerStorageTimeline.prototype;}
 check(reentrantOnly=false){if(this.#observing)this.#fault=Error('reentrant storage observation');if(this.#fault&&(!reentrantOnly||this.#observing))throw this.#fault;}
 snapshot(){this.check();return clone(this.#memory);}
 claimWriter(){
  if(this.#claimed)throw Error('storage timeline writer already claimed');
  this.#claimed=true;
  return (kind,payload)=>this.#advance(kind,payload);
 }
 #advance(kind,payload){
  this.check();const event={kind,body:this.#memory.body,payload},before=this.#memory;
  const out=ownerStorageTransition(event,before);
  try{
   this.#observing=true;
   const result=this.#observe?.(clone(event),clone(before),clone(out));
   if(result&&typeof result.then==='function'){Promise.resolve(result).catch(()=>{});throw Error('storage observer must be synchronous');}
   if(this.#fault)throw this.#fault;
  }catch(error){this.#fault=error;throw error;}finally{this.#observing=false;}
  this.#memory=out.memory;return clone(out);
 }
}
Object.freeze(OwnerStorageTimeline.prototype);
Object.freeze(OwnerStorageTimeline);
