// @ts-check
// Single-session product coordinator; ordinary per-member receipts remain private.
import {randomUUID} from 'node:crypto';
import {initialTeamMemory,teamStep,expandBuild} from '../../minds/core/index.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const clone=structuredClone;
export class TeamMindHost {
 #context;#deliver;#custodies=new Map();#memory;#session=randomUUID();#tasks=new Set();#closed=false;#started=false;#fault;
 #wake;#restockReported=false;#text=new Map();
 constructor({context,deliver,params,helpers}){
  this.#context=context;this.#deliver=deliver;
  if(!Array.isArray(helpers)||!helpers.length||helpers.length>2)throw Error('one or two team helpers required');
  const reserved=expandBuild(params).map(({x,y,z})=>({x,y,z}));let owner,dataClass;
  const members=helpers.map(binding=>{
   const c=context(binding.body);
   if(!c?.custody||c.villager||!c.pos||['mc.goto','mc.query','mc.view_container','mc.take','mc.place','mc.stop','mc.reply'].some(op=>!c.ops.includes(op)))throw Error('missing authenticated team authority/capabilities');
   owner??=c.owner;dataClass??=c.policy.data_class;
   if(c.owner!==owner||c.policy.data_class!==dataClass)throw Error('team requires one current owner/class');
   this.#custodies.set(binding.body,c.custody);
   return {body:binding.body,context:{moves:c.capabilities.moves,inventory_stacks:c.capabilities.inventory_stacks,
    pos:clone(c.pos),claim:clone(binding.claim),reach:binding.reach,reserved}};
  });
  this.#memory=initialTeamMemory({id:randomUUID(),session:this.#session,owner,params:clone(params),helpers:members});
 }
 receive(message,custody){
  const body=message.params?.body;if(!this.#custodies.has(body)||this.#closed)return;
  if(custody!==this.#custodies.get(body)||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
  if(message.method==='mc.state')this.#feed({kind:'mc.state',body,payload:clone(message.params.data)});
 }
 async start(){
  if(this.#closed||this.#started)throw Error('team controller unavailable');this.#started=true;
  this.#feed({kind:'team.tick'});
  do {
   while(this.#tasks.size)await Promise.all([...this.#tasks]);
   if(this.#closed||this.#memory.status!=='running')break;
   const waiting=this.#memory.members.filter(h=>h.memory.job?.status==='waiting-material');
   if(!waiting.length)throw Error('shared build settled without a terminal or material wait');
   // Keep the body-group slot while waiting. Poll only read-only source
   // admission; never replay the old failed take/place or reallocate a region.
   await new Promise(resolve=>{const timer=setTimeout(()=>{this.#wake=undefined;resolve(undefined);},1000);
    this.#wake=()=>{clearTimeout(timer);this.#wake=undefined;resolve(undefined);};});
   if(this.#closed)break;
   if([...this.#custodies].some(([body,custody])=>this.#context(body)?.custody!==custody)){this.close();break;}
   for(const h of waiting)this.#feed({kind:'job.tick',body:h.body});
  }while(!this.#closed);
  if(this.#fault)throw this.#fault;return {disposition:'settled',status:this.#memory.status};
 }
 #feed(event){
  if(this.#closed)return;
  const before=this.#memory.status,out=teamStep({...event,session:this.#session},this.#memory);this.#memory=out.memory;
  // A member's completion is NOT a completed shared design. Only the aggregate
  // coordinator may emit the total, after every region's validated completion.
  out.actions=out.actions.filter(a=>a.kind!=='mc.reply');
  if(this.#memory.status!==before&&['done','needs-help'].includes(this.#memory.status)){
   const total=this.#memory.regions.reduce((n,r)=>n+r.cells.length,0),body=this.#memory.members[0].body;
   out.actions.push({kind:'mc.reply',body,correlation_id:`team-summary-${randomUUID()}`,payload:{text:this.#memory.status==='done'
    ?`Shared build complete: ${total} / ${total} cells verified.`:'The shared build needs help. Please check the helpers and materials.'}});
  }
  if(this.#memory.status==='running'&&!this.#restockReported&&this.#memory.members.some(h=>h.memory.job?.status==='waiting-material')){
   this.#restockReported=true;
   out.actions.push({kind:'mc.reply',body:this.#memory.members[0].body,correlation_id:`team-restock-${randomUUID()}`,
    payload:{text:'Shared build is waiting for materials. Restock the source chest; the helpers will continue.'}});
  }
  for(const a of out.actions)if(a.kind==='mc.reply')this.#text.set(a.correlation_id,{text:a.payload.text,status:this.#memory.status});
  const byBody=new Map();for(const a of out.actions){if(!byBody.has(a.body))byBody.set(a.body,[]);byBody.get(a.body).push(a);}
  for(const actions of byBody.values()){
   const task=this.#effects(actions).catch(e=>{this.#fault=e;this.close();}).finally(()=>this.#tasks.delete(task));this.#tasks.add(task);
  }
 }
 async #effects(actions){
  for(const a of actions){
   const c=this.#context(a.body),custody=this.#custodies.get(a.body);
   if(this.#closed||c?.custody!==custody){this.close();return;}
   const admit=()=>{
    if(this.#closed||this.#context(a.body)?.custody!==custody)return false;
    if(a.kind==='mc.reply'){
     const intended=this.#text.get(a.correlation_id);
     return intended?.text===a.payload.text&&intended.status===this.#memory.status
      &&(intended.status!=='running'||this.#memory.members.some(h=>h.memory.job?.status==='waiting-material'));
    }
    if(a.kind==='mc.stop')return this.#memory.pendingStops?.some(s=>s.body===a.body&&s.id===a.correlation_id)===true;
    if(this.#memory.status!=='running')return false;
    const member=this.#memory.members.find(h=>h.body===a.body),pending=member?.memory.inFlight;
    return (pending?.action??pending)?.correlation_id===a.correlation_id;
   };
   if(!admit()){this.#text.delete(a.correlation_id);continue;}
   if(a.kind==='mc.reply'&&filterLine(a.payload.text,c.policy,[],'template').text!==a.payload.text)throw Error('unreviewed team summary');
   const event=await this.#deliver(a,custody,admit);this.#text.delete(a.correlation_id);
   if(event.kind==='mc.result')this.#feed(event);
  }
 }
 snapshot(){if(this.#fault)throw this.#fault;return clone(this.#memory);}
 close(){this.#closed=true;this.#text.clear();this.#wake?.();}
}
