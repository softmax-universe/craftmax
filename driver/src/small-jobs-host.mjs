// @ts-check
// Product-only typed small-job controller. No raw events/results/template grants
// escape AgentSession; no model is needed for these deterministic jobs.
import {randomUUID} from 'node:crypto';
import {smallJobsTransition} from './small-jobs-transition.mjs';
import {initialSmallJobsMemory,smallJobsStep} from '../../minds/core/small-jobs.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const clone=structuredClone;
const help=new Set([
  'This helper cannot do that job with its reported actions.',
  'That action failed before. Please help me choose a safe job.',
  'I need trusted claim bounds before collecting.',
  'I am stuck. Please help me choose a clear route.',
  'I could not confirm stopping. Please stop the helper.',
  'The job did not finish safely. I stopped; please help me.',
  'I could not confirm where I arrived. Please help me.',
  'The carried items do not match the collection. Please help me.',
  'I could not read the visible blocks safely.',
  'I did not reach the collection target.',
  'I could not confirm the collected block. Please help me.'
]);
function reviewed(a,m) {
  const j=m.job,text=a.payload?.text;
  if(j?.kind==='wait'&&j.status==='done'&&text==='I will wait here.')return text;
  if(j?.kind==='come'&&j.status==='done'&&text==='I am here.')return text;
  if(j?.kind==='follow'&&j.status==='running'&&text==='I will follow you at a distance of 3 blocks.')return text;
  if((j?.status==='needs-help'||m.stopFailed)&&help.has(text))return text;
  // Closed material vocabulary: do not let a custom block ID become prose.
  if(j?.kind==='collect'&&j.status==='done'&&j.params.block==='minecraft:oak_log'
    && Number.isSafeInteger(j.collected)&&j.collected>=0&&j.collected<=j.params.count){
    const expected=`I collected ${j.collected} of ${j.params.count} oak_log.`
      +(j.collected<j.params.count?' That is all I could collect from the visible blocks in your claim.':'');
    if(text===expected)return text;
  }
  return null;
}
export class SmallJobsHost {
  #body;#context;#deliver;#custody;#memory;#closed=false;#tasks=new Set();#fault;#bounded=false;#initialStop=null;
  #observeTransition;#observing=false;
  constructor({body,context,deliver,claim=[],observeTransition}) {
    this.#observeTransition=observeTransition;
    const c=context(body);if(!c?.custody||c.villager)throw Error('missing small-job authority');
    this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;
    this.#memory=initialSmallJobsMemory(body,{owner:c.owner,ops:c.ops,claim:clone(claim),deadline_s_max:c.deadline_s_max,ownerDelivery:true});
    // Product setup never implicitly starts idle following. Only explicit typed
    // admission may enable it; this does not claim any completed physical work.
    this.#memory.idle=false;
    this.#memory=smallJobsStep({kind:'mc.state',body,payload:{pos:c.pos,owner:{online:true}}},this.#memory).memory;
  }
  receive(message,custody) {
    if(message.params?.body!==this.#body||this.#closed)return;
    if(custody!==this.#custody||['body.gone','body.appeared'].includes(message.method)){this.close();return;}
    // Receive runs inside the transport callback. Own observer failures here;
    // flush()/snapshot() report the latched fault without escaping the socket.
    if(message.method==='mc.state')try{this.#feed({kind:'mc.state',body:this.#body,payload:clone(message.params.data)});}
    catch(error){this.#fault=error;this.close();}
    // Raw task IDs are wire IDs, not private reducer correlations. Stuck task
    // notifications cannot advance private state; correlated terminal results do.
  }
  start(job) {
    this.#check();
    if(this.#memory.seenJobs.length>=128)throw Error('small-job admission capacity exhausted');
    if(this.#observeTransition&&!['follow','collect','give'].includes(job?.kind))throw Error('small-job capture supports follow, collect and give only');
    if(!['follow','collect','give','come','wait'].includes(job?.kind))throw Error('unsupported small job');
    if(job.kind==='collect'&&job.params?.block!=='minecraft:oak_log')throw Error('no reviewed collection material');
    if(job.kind==='give'&&!['minecraft:cobblestone','minecraft:oak_log'].includes(job.params?.item))throw Error('no reviewed transfer material');
    // Delivery is part of product collection, not an optional post-mutation step.
    const required=job.kind==='collect'?['mc.query','mc.goto','mc.dig','mc.give','mc.reply','mc.stop']
      :job.kind==='give'?['mc.goto','mc.give','mc.stop']:[];
    const ops=this.#context(this.#body)?.ops??[];
    if(required.some(op=>!ops.includes(op)))throw Error('missing required small-job capability');
    const input=clone(job);input.id??=randomUUID();
    if(this.#initialStop)throw Error('initial wait stop is unresolved');
    if(input.kind==='wait'&&!this.#memory.pending&&!this.#memory.stop){
      const id=`initial-wait-${randomUUID()}`;this.#initialStop=id;
      const admit=()=>!this.#closed&&this.#initialStop===id&&this.#context(this.#body)?.custody===this.#custody;
      const task=this.#deliver({kind:'mc.stop',body:this.#body,correlation_id:id,payload:{}},this.#custody,admit)
        .then(e=>{
          if(!admit())return;
          if(e.kind!=='mc.result'||e.payload?.status!=='done'||e.payload.code!=='stopped')throw Error('initial wait stop unconfirmed');
          this.#initialStop=null;this.#feed({kind:'job.start',body:this.#body,payload:input});
        }).catch(e=>{this.#fault=e;this.close();}).finally(()=>this.#tasks.delete(task));
      this.#tasks.add(task);return {disposition:'admitted'};
    }
    const before=this.#memory.seenJobs.length;
    this.#feed({kind:'job.start',body:this.#body,payload:input},input.kind==='follow');
    return {disposition:this.#memory.seenJobs.length>before?'admitted':'suppressed'};
  }
  #check(){if(this.#observing){this.#fault=Error('reentrant small-job observation');this.close();}if(this.#fault)throw this.#fault;if(this.#closed)throw Error('small-job controller unavailable');}
  #feed(event,ack=false) {
    if(this.#observing)this.#check();
    if(this.#closed)return;
    const input={kind:'small-jobs.input',body:this.#body,payload:{event,ack:ack?`small-ack-${randomUUID()}`:null}};
    const out=smallJobsTransition(input,this.#memory);
    try{
      this.#observing=true;
      const observed=this.#observeTransition?.(clone(input),clone(this.#memory),clone(out));
      if(observed&&typeof observed.then==='function'){
        Promise.resolve(observed).catch(()=>{});
        throw Error('small-job observer must be synchronous');
      }
      if(this.#fault)throw this.#fault;
    }catch(error){this.#fault=error;this.close();throw error;}
    finally{this.#observing=false;}
    if(this.#closed||this.#context(this.#body)?.custody!==this.#custody){this.close();return;}
    this.#memory=out.memory;
    if(out.actions.length){
      const task=this.#effects(out.actions,this.#memory.job?.id).catch(e=>{this.#fault=e;this.close();})
        .finally(()=>this.#tasks.delete(task));this.#tasks.add(task);
    }
    if(this.#memory.history.length>=4096&&!this.#bounded){
      this.#bounded=true;
      this.#feed({kind:'job.start',body:this.#body,payload:{id:`bounded-wait-${randomUUID()}`,kind:'wait',params:{}}});
    }
  }
  async #effects(actions,jobId) {
    for(const original of actions){
      if(this.#closed)return;
      const a=clone(original),c=this.#context(this.#body);
      if(c?.custody!==this.#custody){this.close();return;}
      if(a.kind==='mc.reply'){
        const text=reviewed(a,this.#memory);
        if(!text||filterLine(text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')continue;
        a.payload={text};
      }
      const admit=()=>{
        if(this.#closed||this.#context(this.#body)?.custody!==this.#custody)return false;
        if(a.kind==='mc.stop')return this.#memory.stop===a.correlation_id;
        if(this.#memory.stop)return false;
        if(a.kind==='mc.reply')return this.#memory.job?.id===jobId;
        return this.#memory.pending?.action.correlation_id===a.correlation_id;
      };
      if(!admit())continue;
      const event=await this.#deliver(a,this.#custody,admit);
      if(event.kind==='mc.result')this.#feed(event);
    }
  }
  // Snapshot is detached diagnostic state, not an event or send capability.
  snapshot(){this.#check();return clone(this.#memory);}
  async flush(){await Promise.resolve();return this.snapshot();}
  close(){this.#closed=true;}
}
