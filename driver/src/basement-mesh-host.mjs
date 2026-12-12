// @ts-check
// Private product bridge for the existing two-endpoint basement reducer.
// Only AgentSession supplies authenticated observations and socket commitments.
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {initialMemory,step,dispatchable} from '../../minds/basement-mesh/index.js';
import {heard,lines} from '../../minds/basement-owner/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const cp=structuredClone;
export class BasementMeshHost {
 #body;#routes;#context;#memory;#port;#closed=false;#fault;#busy=false;
 #tasks=new Set();#text=Promise.resolve();#calls=0;#cancellation;#observe;#bindings=new Map();#arrivals=new Map();
 constructor({body,routes,source,port,claim,params,reach=4,observeTransition}){
  const c=routes[source]?.context(body);
  if(Object.keys(routes).length!==2||!c?.custody||c.villager||c.capabilities?.moves!=='walk'||!c.pos||!port?.dispatch)
   throw Error('two product endpoints, walking body and recorded/scripted port required');
  this.#body=body;this.#routes=routes;this.#port=port;this.#observe=observeTransition;
  this.#context={session:randomUUID().slice(0,8),helper_name:c.name,ops:cp(c.ops),params:cp(params),
   basement:{claim:cp(claim),pos:cp(c.pos),capabilities:{moves:c.capabilities.moves,inventory_stacks:c.capabilities.inventory_stacks,reach}}};
  this.#memory=initialMemory(body,c.owner,this.#context,c.policy,{run:randomUUID().slice(0,8),source,
   endpoints:Object.fromEntries(Object.entries(routes).map(([s,r])=>[s,r.session]))});
  this.#bindings.set(source,{custody:c.custody,generation:routes[source].physical(body)?.generation,owner:c.owner,name:c.name,capabilities:cp(c.capabilities)});
 }
 #advance(event,server,seq){
  if(this.#closed)return;
  if(this.#busy){this.#fault??=Error('mesh transition reentry');this.close();throw this.#fault;}
  this.#busy=true;
  try{
   const before=this.#memory,out=step({event,server,session:this.#routes[server].session,...(seq?{seq}:{})},before);
   const observed=this.#observe?.(cp(event),cp(before),cp(out));
   if(observed?.then){Promise.resolve(observed).catch(()=>{});throw Error('mesh observer must be synchronous');}
   if(this.#fault||this.#closed)return;
   this.#memory=out.memory;
   for(const effect of out.actions){
    const run=()=>this.#effect(effect),pending=effect.action.kind==='mc.reply'?this.#text.then(run):Promise.resolve().then(run);
    if(effect.action.kind==='mc.reply')this.#text=pending.catch(()=>{});
    const task=pending.catch(e=>{this.#fault??=e;this.cancel();}).finally(()=>this.#tasks.delete(task));this.#tasks.add(task);
   }
  }catch(e){this.#fault??=e;this.cancel();throw e;}finally{this.#busy=false;}
 }
 #event(kind,payload={},correlation_id){return {kind,body:this.#body,payload:cp(payload),...(correlation_id?{correlation_id}:{})};}
 #valid(server){
  const b=this.#bindings.get(server),c=this.#routes[server].context(this.#body);
  return !!b&&!!c&&b.custody===c.custody&&same(c.policy,this.#memory.inner.policy)
   &&c.owner===this.#memory.owner&&same(c.capabilities,b.capabilities);
 }
 #ready(server){
  const t=this.#memory.transit,c=this.#routes[server].context(this.#body),arrival=this.#arrivals.get(server);
  if(this.#memory.phase!=='transit'||server!==t.destination||!t.arrived||!t.ownerOnline||!c||!arrival)return;
  const original=[...this.#bindings.values()][0];
  if(c.owner!==original.owner||c.name!==original.name||!same(c.capabilities,original.capabilities)||!same(c.policy,this.#memory.inner.policy)){
   this.cancel();return;
  }
  this.#bindings.set(server,{...original,custody:c.custody,generation:this.#routes[server].physical(this.#body)?.generation});
  this.#advance(this.#event('mesh.ready',{context:this.#context,policy:c.policy}),server);
 }
 receive(server,message,custody){
  if(this.#closed)return;
  // Owner/class revocation may be announced through another helper.
  if(message.params?.body!==this.#body){
   if(this.#memory.phase==='active'&&!this.#valid(this.#memory.server))this.cancel();
   return;
  }
  const {method,params:p}=message,m=this.#memory;
  if(method==='body.stopped'){this.cancel();return;}
  if(method==='body.appeared'){
   if(server===m.server&&m.phase==='active'){this.cancel();return;}
   this.#arrivals.set(server,cp(p.data));this.#ready(server);return;
  }
  if(method==='body.departed'||method==='body.arrived'){
   this.#advance(this.#event(method,p.data),server,p.seq);this.#ready(server);return;
  }
  if(method==='body.gone'){this.#advance(this.#event(method,p.data),server,p.seq);return;}
  if(method==='mc.state'){
   // Only the expected destination may acquire new custody during transit.
   if(m.phase==='active'&&server===m.server&&!this.#valid(server)){this.cancel();return;}
   this.#advance(this.#event(method,p.data),server,p.seq);this.#ready(server);return;
  }
  if(method==='mc.heard'){
   const c=this.#routes[server].context(this.#body);
   if(c?.owner!==m.owner||p.data.player!==m.owner||p.data.data_class!==m.inner.policy.data_class)return;
   if(m.phase==='active'&&!this.#valid(server)){this.cancel();return;}
   this.#advance(heard(message,`heard:${server}:${p.seq}`),server,p.seq);
  }
 }
 async #effect(effect){
  const {server,action:a}=cp(effect),route=this.#routes[server];
  const admit=()=>!this.#closed&&this.#valid(server)&&dispatchable(effect,this.#memory);
  const unsent=()=>{if(a.kind==='mc.reply')this.#advance(this.#event('reply.unsent',{text:a.payload.text},a.correlation_id),server);};
  if(!admit()){unsent();return;}
  if(a.kind==='llm.complete'){
   if(this.#calls++)throw Error('mesh model request budget exhausted');
   // Local dispatch commitment, not a wire commitment or remote receipt.
   this.#advance(this.#event('effect.sent',effect),server);
   let timer;
   try{
    const e=await Promise.race([this.#port.dispatch(cp(a)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('mesh recorded port timeout')),2000);})]);
    if(!this.#closed&&this.#valid(server)&&e?.kind==='llm.reply'&&e.correlation_id===a.correlation_id)this.#advance({...cp(e),body:this.#body},server);
   }finally{clearTimeout(timer);}return;
  }
  if(a.kind==='mc.reply'){
   const inner=this.#memory.inner,j=inner.core.job,moved=inner.core.haul?.job?.moved??0;
   const reviewed=a.payload.text===lines.ack&&inner.started||a.payload.text===lines.done&&j?.status==='done'&&j.cleared===138&&moved===138
    ||a.payload.text===lines.help&&inner.status==='needs-help'||a.payload.text===lines.stop&&inner.cancelled
    ||a.payload.text===(j?`Basement blocks cleared: ${j.cleared}/138; dirt delivered: ${moved}/138.`:'No game job is running.');
   if(!reviewed||filterLine(a.payload.text,this.#memory.inner.policy,[],'template').text!==a.payload.text){unsent();return;}
  }
  const custody=this.#bindings.get(server).custody;
  const event=await route.deliver(a,custody,admit,
   ()=>this.#advance(this.#event('effect.sent',effect),server),
   (e,seq)=>this.#advance(e,server,seq),
   ()=>!this.#closed&&this.#valid(server)&&this.#memory.phase==='active'
    &&this.#memory.pending[a.correlation_id]?.sent===true
    &&same(this.#memory.pending[a.correlation_id].effect,effect));
  // Retained source terminal is required even after its body has departed.
  if(!this.#closed&&event.kind==='mc.result')this.#advance(event,server);
  else if(event.kind==='host.suppressed')unsent();
 }
 snapshot(){if(this.#fault)throw this.#fault;return cp(this.#memory);}
 async flush(){while(this.#tasks.size)await Promise.all([...this.#tasks]);if(this.#fault)throw this.#fault;}
 cancel(){
  if(this.#cancellation)return this.#cancellation;
  this.#closed=true;
  this.#cancellation=Promise.all([...this.#bindings].map(async([server,b])=>({server,
   result:await this.#routes[server].stop(this.#body,b.generation)})));
  // Observation-triggered cancellation has no awaiting caller; retain its fault.
  this.#cancellation.catch(e=>{this.#fault??=e;});
  return this.#cancellation;
 }
 close(){this.cancel();}
}
