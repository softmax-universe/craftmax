// Retained-goal lifecycle for the observed (never outbox-replaying) host.
import {ObservedJobRuntime} from './recovery.js';
import {randomUUID} from 'node:crypto';
const copy = structuredClone;
const terminal = new Set(['done','unsupported','cancelled']);
const suspended = new Set(['paused','cancelled']);
const validState = p => p && ['x','y','z'].every(k=>Number.isFinite(p.pos?.[k]))
  && p.owner?.online === true;

/** Trusted host API, not a raw owner/model/wire event surface. Same exclusive
 * writer, durable root, authority and old-route retirement contract as recovery.js.
 * Public lifecycle is snapshot().custody; core retains its family-specific ledger. */
export class CustodiedJobRuntime extends ObservedJobRuntime {
  constructor(root,body,options) {
    super(root,body,options);
    this.awaitingState = null;
    const s = this.snapshot();
    if(s.core.job && !s.custody && terminal.has(s.core.job.status)) {
      s.custody={jobId:s.core.job.id,status:s.core.job.status,epoch:0};this.save(s);
    }
    if (s.core.job && !terminal.has(s.custody?.status ?? s.core.job.status)
      && !suspended.has(s.custody?.status)) {
      // Reopening disk is an interruption, not a failed job or permission to send.
      this.save(this.reduce({...s,outbox:[]},{kind:'transport.disconnected',body,payload:{}}));
    }
  }
  reduce(s,e) {
    if (e.kind === 'custody.control') {
      const status = e.payload.status;
      let next = super.reduce({...s,outbox:[]},{kind:'transport.disconnected',body:s.helperId,payload:{}});
      next.custody = {...s.custody,status,epoch:(s.custody?.epoch ?? 0)+1};
      // Keep goal, baselines, carried-item ledger, bans and consumed IDs intact.
      next.core.model = null;
      if(status==='cancelled') {
        next.core.resumeEligible=false;next.core.haulResumeEligible=false;next.core.remainingEligible=false;
      }
      const a = {kind:'mc.stop',body:s.helperId,
        correlation_id:`${s.helperId}:custody:${next.custody.epoch}:${++next.core.sequence}`,payload:{}};
      next.custody.stopId = a.correlation_id;
      next.core.stop = {action:a};
      next.outbox = [a];
      return next;
    }
    if (e.kind === 'mc.result' && e.correlation_id === s.custody?.stopId) {
      const next = copy(s);next.outbox=[];
      if (e.payload?.status === 'done' && e.payload.code === 'stopped') {
        delete next.custody.stopId;next.core.stop=null;
        // A cancelled goal stays terminal, but confirmed quiescence leaves the
        // helper available for a distinct, freshly authorized owner instruction.
        if(next.custody.status==='cancelled')next.core.available=true;
      } else next.custody.reason = {code:'stop_unconfirmed'};
      return next;
    }
    // Confirmed cancellation releases controller ownership for a fresh trusted
    // family context, not the cancelled ledger or consumed IDs. Do not weaken
    // the legacy dispatcher's occupied-job guard for paused or blocked work.
    const released = s.custody?.status==='cancelled' && !s.custody.stopId && !s.outbox.length
      && !s.core.stop && !s.core.inFlight && ['build.context','haul.context','resume.context'].includes(e.kind);
    const next = super.reduce(released ? {...s,core:{...s.core,job:null}} : s,e);
    if(released)next.core.job=copy(s.core.job);
    const j=next.core.job;
    if (!j) return next;
    const old=s.custody;
    if (j.id !== s.core.job?.id) {
      next.custody={jobId:j.id,status:'active',epoch:(old?.epoch ?? 0)+1};
    } else {
      next.custody={...(old ?? {jobId:j.id,epoch:0})};
      if(next.core.remainingReplacement?.job.id && next.core.remainingReplacement.job.id!==s.core.remainingReplacement?.job.id)
        next.custody.epoch++;
    }
    if (e.kind === 'transport.disconnected') {
      next.custody.epoch++;
      if (!terminal.has(old?.status ?? j.status) && !suspended.has(old?.status) && old?.status!=='blocked') next.custody.status='interrupted';
    } else if (j.id!==s.core.job?.id || !suspended.has(old?.status) && !terminal.has(old?.status)) {
      if (j.status === 'done' || j.status === 'unsupported') next.custody.status=j.status;
      else if (['needs-help','waiting-material','stopping-material'].includes(j.status)) {
        next.custody.status='blocked';
        // Closed reason vocabulary; never retain arbitrary wire/model prose.
        next.custody.reason={code:j.status==='needs-help'?'reconciliation_required':'missing_material'};
      } else if (e.kind === 'body.appeared') next.custody.status='reconciling';
      else if (j.status==='running' && !next.core.inFlight?.kind?.startsWith('mc.query')) next.custody.status='active';
    }
    return next;
  }
  connect(admission) {
    this.idle();
    if (this.connected) throw Error('disconnect old route before reconnect');
    const s=this.snapshot();
    if (s.recoveryTerminal) throw Error('terminal helper cannot reconnect');
    if ((!s.core.job && !suspended.has(s.custody?.status))
      || ['done','unsupported'].includes(s.custody?.status)) return super.connect(admission);
    // Fresh state must be observed AFTER this route admission. A saved state or
    // an old receipt is never a restart reconciliation witness.
    this.awaitingState=copy(admission);
    this.connected=true;this.epoch++;
    if (suspended.has(s.custody?.status) || s.custody?.status==='blocked') {
      // The old stop may have been lost with its route. Replace its identity
      // with a fresh persisted barrier, without releasing the retained goal.
      this.awaitingState=null;
      return this.live({kind:'custody.control',body:s.helperId,payload:{status:s.custody.status}});
    }
    // The new route's initial state may precede host binding. Explicitly ask
    // for a newer observation even when the stationary adapter stays silent.
    const next=this.live({kind:'custody.control',body:s.helperId,payload:{status:'interrupted'}});
    this.awaitingState=copy(admission);
    return next;
  }
  observe(payload) {
    const s=this.snapshot();
    if (this.poisoned || !this.connected) throw Error('fresh authenticated route required');
    if (suspended.has(s.custody?.status) || s.custody?.status==='blocked') return s;
    // Owner loss revokes the whole retained-goal host, including families whose
    // legacy reducers do not consume owner presence. Return alone is not resume.
    if (payload?.owner?.online===false && s.core.job && !terminal.has(s.custody?.status)) {
      if(s.custody?.status==='interrupted')return s;
      this.awaitingState=null;
      return this.live({kind:'custody.control',body:s.helperId,payload:{status:'interrupted'}});
    }
    if (this.awaitingState) {
      if (!validState(payload)) return s;
      const admission=this.awaitingState;this.awaitingState=null;
      // A fresh stop requested this observation. It may arrive before its
      // receipt; retire that request before the family's new recovery barrier.
      if(s.custody?.stopId){delete s.custody.stopId;this.save(s);}
      // This is recovery on the already admitted transport, not a new connect.
      // State may arrive during the request's drain: live() retires the awaited
      // ID and dispatches the family's new stop independently of that receipt.
      this.live({kind:'body.appeared',body:s.helperId,
        payload:{...admission,session:randomUUID().replaceAll('-','')}});
    }
    return super.observe(payload);
  }
  accept(event) {
    // Preserve the inherited helper identity fence before observe can persist
    // state or release a pending reconciliation barrier.
    if (event?.kind === 'mc.state') return super.accept(event);
    const s=this.snapshot();
    if(s.custody?.status==='blocked' && !['build.context','haul.context','resume.context','job.start'].includes(event?.kind))
      throw Error('blocked job requires explicit resume');
    const freshIntent=s.custody?.status==='cancelled' && !s.custody.stopId && !s.outbox.length
      && ['build.context','haul.context','resume.context','job.start'].includes(event?.kind);
    if ((suspended.has(s.custody?.status) && !freshIntent) || this.awaitingState) throw Error('job custody is suspended');
    return super.accept(event);
  }
  pause() { return this.control('paused'); }
  cancel() { return this.control('cancelled'); }
  control(status) {
    if (this.poisoned || !this.connected) throw Error('fresh authenticated route required');
    const s=this.snapshot();
    if (terminal.has(s.custody?.status)) {
      return this.save({...s,custody:{...s.custody,epoch:s.custody.epoch+1}});
    }
    this.awaitingState=null;
    // live() checkpoints the stop before sending it independently of an awaited
    // task, and retires the old outbox ID before any late receipt can reduce.
    return this.live({kind:'custody.control',body:s.helperId,payload:{status}});
  }
  resume(admission) {
    this.idle();
    const s=this.snapshot();
    if (!this.connected || this.poisoned) throw Error('fresh authenticated route required');
    if (!['paused','interrupted','blocked'].includes(s.custody?.status)) return s;
    if (s.custody.stopId || s.outbox.length) throw Error('stop must be confirmed before resume');
    if (!s.core.job) return this.save({...s,custody:{...s.custody,status:'idle',epoch:s.custody.epoch+1}});
    // The family reconcilers retain eligibility only for running work. Explicit
    // owner resume can recheck a blocked goal, but never a cancelled one.
    if (s.core.job.kind==='build') s.core.resumeEligible=true;
    else if (s.core.job.kind==='haul') s.core.haulResumeEligible=true;
    else s.core.remainingEligible=true;
    s.custody={...s.custody,status:'interrupted',epoch:s.custody.epoch+1};
    delete s.custody.reason;
    // A stationary adapter need not publish unsolicited state. A new stop is a
    // read-triggering barrier (Paper publishes state after every action result).
    const next=this.reduce(s,{kind:'custody.control',body:s.helperId,payload:{status:'interrupted'}});
    if (s.core.job.kind==='build') next.core.resumeEligible=true;
    else if (s.core.job.kind==='haul') next.core.haulResumeEligible=true;
    else next.core.remainingEligible=true;
    const saved=this.save(next);this.awaitingState=copy(admission);
    return saved;
  }
  interrupt(kind='transport.disconnected') {
    this.awaitingState=null;
    return super.interrupt(kind);
  }
  /** Detached facts only: no reducer event, outbox drain, ID consumption or save. */
  status() {
    const s=this.snapshot();
    return copy({status:s.custody?.status ?? 'idle',epoch:s.custody?.epoch ?? 0,
      goal:s.core.job ? {id:s.core.job.id,kind:s.core.job.kind,params:s.core.job.params} : null,
      reason:s.custody?.reason ?? null});
  }
}
