// Opt-in reference callback host. NOT a production route/text/custody authority.
import {randomUUID} from 'node:crypto';
import {ObservedJobRuntime} from '../memory/recovery.js';
import {awayStep,initialAwayMemory} from './index.js';
const copy = v => JSON.parse(JSON.stringify(v));
const queuePolicy = Symbol('away queue policy');
const presence = p => typeof p?.online === 'boolean' && ['on','off'].includes(p.away_work);
const text = a => a.kind === 'mc.reply' || !a.kind.startsWith('mc.');
export class AwayBuildRuntime extends ObservedJobRuntime {
  #observeStep;
  constructor(root,body,{authorize,observeStep}={}) {
    super(root,body,{authorize});
    if(observeStep!==undefined && typeof observeStep!=='function')throw new TypeError('invalid away observer');
    this.#observeStep=observeStep;
    const s=this.snapshot();
    if(!s.awayPolicy && (s.core.job || s.core.seenJobs.length || s.outbox.length))
      throw new Error('existing checkpoint requires explicit away migration');
    // The callback still owns real route/permission/text checks. Policy can only
    // restrict it, never promote its answer or an asynchronous promise to true.
    this.authorize=(a,snapshot)=>{
      if(authorize(copy(a),copy(snapshot))!==true)return false;
      const current=this.snapshot().awayPolicy;
      return !!current?.bound && (current.online || current.away_work==='on' && !text(a));
    };
  }
  reduce(s,event) {
    const before={core:s.core,policy:s.awayPolicy ?? initialAwayMemory(s.helperId).policy};
    const out=awayStep(event,before);
    // Detached normalized reducer boundary, before memory/outbox commits or effects.
    // A failed recorder fences this runtime; drain must not interrupt/reduce again.
    try {this.#observeStep?.(structuredClone(event),structuredClone(before),structuredClone(out));}
    catch(error) {
      this.poisoned=true;this.connected=false;this.epoch++;
      this.rejectFailure?.(error);throw error;
    }
    const next={...s,core:out.memory.core,awayPolicy:out.memory.policy,outbox:out.actions};
    next[queuePolicy]={discard:out.discard,dropText:out.dropText};
    if(next.outcome?.jobId!==next.core.job?.id)delete next.outcome;
    if(['job.start','job.tick','mc.state','mc.result'].includes(event.kind) && !next.outcome
      && ['done','needs-help','stopped'].includes(next.core.job?.status))
      next.outcome={jobId:next.core.job.id,status:next.core.job.status};
    return next;
  }
  mergePending(previous,next,pending) {
    const policy=next[queuePolicy];
    next.outbox=[...(policy?.discard?[]:pending.filter(a=>!policy?.dropText || !text(a))),...next.outbox];
    delete next[queuePolicy];
  }
  urgentAction(previous,next) {
    return super.urgentAction(previous,next) ?? next.outbox.find(a=>a.kind==='mc.reply'
      && a.correlation_id===next.awayPolicy.summary?.correlation_id
      && a.correlation_id!==previous.awayPolicy?.summary?.correlation_id);
  }
  /** Fresh authenticated route and current owner snapshot, NOT saved presence.
   * No old outbox is replayed, even when it only contained an unsent summary. */
  connect(admission,currentOwner) {
    this.idle();
    if(!presence(currentOwner))throw new Error('current owner presence and away setting required');
    if(this.connected)throw new Error('disconnect old route before reconnect');
    const s=this.snapshot();
    if(!s.awayPolicy?.bound)this.save(this.reduce(s,{kind:'away.context',body:s.helperId,payload:copy(currentOwner)}));
    // Base connect abandons all pending work and establishes a host-owned epoch.
    // It cannot dispatch anything before the fresh presence below is committed.
    super.connect(admission);
    return this.observe({owner:currentOwner});
  }
  observe(payload) {
    if(this.poisoned || !this.connected)throw new Error('fresh authenticated route required');
    // Match the existing bounded recovery observation without persisting player
    // prose, tasks or world metadata. Missing setting is conservatively off.
    const out={};
    if(payload?.pos)out.pos=copy(payload.pos);
    if(typeof payload?.owner?.online==='boolean')out.owner={online:payload.owner.online,
      away_work:payload.owner.away_work==='on'?'on':'off',...(payload.owner.pos?{pos:copy(payload.owner.pos)}:{})};
    if(Array.isArray(payload?.scan)) {
      if(payload.scan.length>256)throw new Error('oversized recovery observation');
      out.scan=payload.scan.map(b=>({pos:copy(b.pos),block:b.block}));
    }
    return this.live({kind:'mc.state',body:this.store.helperId,payload:out});
  }
  /** Only trusted host events. No raw mc.result or caller-selected epoch. */
  accept(event) {
    if(event?.body!==this.store.helperId)throw new Error('wrong helper event');
    if(event.kind==='mc.state')return this.observe(event.payload);
    if(event.kind==='mc.stuck') {
      if(this.poisoned || !this.connected)throw new Error('fresh authenticated route required');
      return this.live({kind:event.kind,body:event.body,correlation_id:event.correlation_id,payload:{}});
    }
    if(event.kind==='away.resume') {
      this.idle();
      if(!this.connected)throw new Error('fresh authenticated route required');
      if(this.snapshot().outbox.length)throw new Error('drain pending actions before return admission');
      return this.save(this.reduce(this.snapshot(),{kind:event.kind,body:event.body,
        payload:{...copy(event.payload),session:randomUUID().replaceAll('-','')}}));
    }
    if(!['build.context','job.start','job.tick'].includes(event.kind))throw new Error('unsupported away event');
    if(event.kind==='job.start' && event.payload?.kind!=='build')throw new Error('away host supports typed builds only');
    return super.accept(event);
  }
}
