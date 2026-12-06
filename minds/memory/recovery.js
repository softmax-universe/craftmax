// Trusted host I/O seam, deliberately separate from HelperRuntime's replay policy.
import { randomUUID } from 'node:crypto';
import { HelperMemory } from './index.js';
import { step } from '../core/index.js';
const copy = v => JSON.parse(JSON.stringify(v));
const kinds = ['build','haul','mine','move-block','collect','come','follow','wait','give'];
const contexts = ['build.context','haul.context','resume.context'];
const codes = new Set(['queried','arrived','container_viewed','taken','stored','broken','placed','stopped','shown',
  'deadline','deadline_reached','interrupted','cancelled','disconnected','target_changed','no_item','inventory_full',
  'not_in_claim','out_of_reach','killed','unsupported','blocked','stuck','no_path','moderation_dropped',
  'owner_away','away_cap','no_owner_online']);
const pick = (v, fields) => Object.fromEntries(fields.filter(k => Object.hasOwn(v ?? {}, k)).map(k => [k, copy(v[k])]));
const stopId = m => m.stop?.action?.correlation_id ?? m.stop?.correlation_id;
// Do not retain player names, arbitrary result prose, item components or tasks.
function observation(p) {
  const out = pick(p, ['pos']);
  if (p?.owner) out.owner = pick(p.owner, ['online','pos']);
  if (Array.isArray(p?.scan)) {
    if (p.scan.length > 256) throw new Error('oversized recovery observation');
    out.scan = p.scan.map(b => pick(b, ['pos','block']));
  }
  return out;
}
function receipt(p) {
  const e = p?.evidence, out = {status:['done','failed','rejected','cancelled','timed_out'].includes(p?.status) ? p.status : 'failed',
    code: codes.has(p?.code) ? p.code : 'unknown', evidence:pick(e,['what','pos','item','count'])};
  if (Object.hasOwn(e ?? {},'held')) out.evidence.held = e.held === null ? null : pick(e.held,['item','count']);
  for (const [key,fields,max] of [['inventory',['item','count'],64],['items',['item','count','slot'],54],
    ['blocks',['pos','block'],256],['changed',['pos','from','to'],96]]) {
    if (Array.isArray(e?.[key])) {
      // Never truncate a too-large authoritative observation into a valid one.
      if (e[key].length > max) throw new Error('oversized recovery evidence');
      out.evidence[key] = e[key].map(row => pick(row,fields));
    }
  }
  return out;
}

/** One exclusive host writer/dispatcher per helper. All inputs are authenticated,
 * host-normalized events, NOT raw RPC, model output or owner text. */
export class ObservedJobRuntime {
  constructor(root, body, {authorize} = {}) {
    if (typeof authorize !== 'function') throw new TypeError('current authority callback required');
    this.store = new HelperMemory(root,body);
    this.authorize = authorize;
    this.connected = false;
    this.draining = false;
    this.epoch = 0;
    this.poisoned = false;
    const s = this.snapshot();
    if (s.core.job && !(s.core.job.kind === 'build' && s.core.job.recoveryBinding
      || s.core.job.kind === 'haul' && s.core.haulObserved || s.core.remainingObserved)) {
      throw new Error('legacy checkpoint requires explicit migration');
    }
  }
  snapshot() { return this.store.load(); }
  idle() {
    if (this.poisoned) throw new Error('persistence failed; stop route and reopen host');
    if (this.draining) throw new Error('helper delivery in progress');
  }
  save(s) {
    try { return this.store.save(s); }
    catch (error) {
      this.poisoned = true; this.connected = false; this.epoch++;
      this.rejectFailure?.(error); throw error;
    }
  }
  reduce(s,e) {
    // A replacement awaiting its stop has not started. Route loss cancels it,
    // but its consumed ID must retain a durable, caller-visible disposition.
    if (['transport.disconnected','body.gone'].includes(e.kind) && s.core.remainingReplacement) {
      s = {...s,cancelledIntent:{jobId:s.core.remainingReplacement.job.id,status:'stopped',reason:e.kind}};
    }
    const out = step(e,s.core);
    const next = {...s,core:out.memory,outbox:out.actions};
    if (next.outcome?.jobId !== out.memory.job?.id) delete next.outcome;
    // Controller lifecycle becomes stopped on a later route; preserve the last
    // settled outcome separately. Disconnect never implies completion.
    if (['job.start','job.tick','mc.state','mc.result'].includes(e.kind) && !next.outcome
      && ['done','unsupported','needs-help','stopped'].includes(out.memory.job?.status)) {
      next.outcome = {jobId:out.memory.job.id,status:out.memory.job.status};
    }
    return next;
  }
  /** Call only AFTER the old dispatcher is dead and a fresh authenticated route
   * has appeared. Session entropy belongs to this host, never the caller. */
  connect(admission) {
    this.idle();
    if (this.connected) throw new Error('disconnect old route before reconnect');
    let s = this.snapshot();
    if (s.recoveryTerminal) throw new Error('terminal helper cannot reconnect');
    s = this.reduce({...s,outbox:[]},{kind:'transport.disconnected',body:s.helperId,payload:{}});
    const session = randomUUID().replaceAll('-','');
    s = this.reduce({...s,outbox:[]},{kind:'body.appeared',body:s.helperId,payload:{...copy(admission),session}});
    s.routeSession = session;
    const committed = this.save(s);
    this.epoch++; this.connected = true;
    return committed;
  }
  /** Safety events may interrupt an awaited delivery. Caller closes/fences the
   * transport synchronously; a late receipt cannot resurrect its outbox. */
  interrupt(kind = 'transport.disconnected') {
    if (!['transport.disconnected','body.gone'].includes(kind)) throw new Error('invalid safety event');
    this.connected = false; this.epoch++;
    this.rejectFailure?.(new Error('route interrupted'));
    if (this.poisoned) throw new Error('persistence failed; stop route and reopen host');
    const s = this.snapshot();
    return this.save(this.reduce({...s,outbox:[],recoveryTerminal:s.recoveryTerminal || kind === 'body.gone'},
      {kind,body:s.helperId,payload:{}}));
  }
  /** Current normalized state can arrive while a delivery is awaited. A newly
   * emitted stop supersedes unsent work; the late receipt is then discarded. */
  observe(payload) {
    if (this.poisoned || !this.connected) throw new Error('fresh authenticated route required');
    return this.live({kind:'mc.state',body:this.store.helperId,payload:observation(payload)});
  }
  live(e) {
    const s = this.snapshot();
    const next = this.reduce({...s,outbox:[]},e);
    const urgent = this.urgentAction(s,next);
    this.mergePending(s,next,s.outbox);
    const committed = this.save(next);
    if (urgent && this.draining) {
      // Urgent effects are independent of the original unresolved task.
      const epoch = this.epoch;
      const active=this.urgents;
      let retire;
      const retired=new Promise(resolve=>{retire=resolve;});
      // Reserve the ID before invoking any possibly reentrant host callback.
      const promise=Promise.race([Promise.resolve().then(()=>this.deliverUrgent(urgent,epoch)),retired]);
      active.set(urgent.correlation_id,{promise,retire});
      promise.then(()=>active.delete(urgent.correlation_id),error=>{
        active.delete(urgent.correlation_id);
        if (epoch !== this.epoch) return;
        this.rejectFailure?.(error);
        try { if(this.connected&&!this.poisoned)this.interrupt(); }
        catch(writeError) { this.rejectFailure?.(writeError); }
      });
    }
    // A discard retires scheduling custody, not a wire result. Late callbacks
    // still have to pass the persisted outbox-ID fence before reducing receipts.
    for(const [id,entry] of this.urgents??[])if(!next.outbox.some(a=>a.correlation_id===id))entry.retire();
    // Policy may revoke the pending action without emitting another wire stop
    // (the reference adapter cancels synchronously at owner logout).
    if (this.draining && this.awaitedId && !next.outbox.some(a=>a.correlation_id===this.awaitedId)) this.wake?.();
    return committed;
  }
  urgentAction(previous,next) {
    return next.outbox.find(a=>a.kind==='mc.stop' && !previous.outbox.some(p=>p.correlation_id===a.correlation_id));
  }
  async waitUrgent() {
    while(this.urgents.size)await Promise.all([...this.urgents.values()].map(e=>e.promise));
  }
  mergePending(previous,next,pending) {
    const newStop = stopId(next.core) && stopId(next.core) !== stopId(previous.core);
    next.outbox = [...(newStop ? [] : pending),...next.outbox];
  }
  async deliverUrgent(a,epoch) {
    if (!a || this.authorize(copy(a),this.snapshot()) !== true) throw new Error('urgent authorization revoked');
    if (!this.connected || epoch !== this.epoch) throw new Error('route interrupted');
    if (!this.snapshot().outbox.some(p=>p.correlation_id===a.correlation_id)) return;
    const e = await Promise.race([this.deliver(copy(a)),this.failure]);
    if (!this.connected || epoch !== this.epoch) throw new Error('route interrupted');
    if (e?.body !== a.body || e?.kind !== 'mc.result' || e?.correlation_id !== a.correlation_id) throw new Error('invalid stop receipt');
    const s = this.snapshot();
    if (!s.outbox.some(p=>p.correlation_id===a.correlation_id)) return;
    const next = this.reduce({...s,outbox:[]},{...e,payload:receipt(e.payload)});
    this.mergePending(s,next,s.outbox.filter(p=>p.correlation_id!==a.correlation_id));
    this.save(next);
  }
  accept(event) {
    if (event?.kind === 'mc.state') {
      if (event.body !== this.store.helperId) throw new Error('wrong helper event');
      return this.observe(event.payload);
    }
    if (event?.kind !== 'job.start') this.idle();
    else if (this.poisoned) throw new Error('persistence failed; stop route and reopen host');
    if (!this.connected) throw new Error('fresh authenticated route required');
    const s = this.snapshot(), e = copy(event);
    if (e.body !== s.helperId) throw new Error('wrong helper event');
    if (!['job.start','job.tick','mc.state','mc.stuck',...contexts].includes(e.kind)) throw new Error('unsupported recovery event');
    if (s.outbox.length && e.kind !== 'job.start') throw new Error('drain pending actions before accepting another event');
    if (e.kind === 'job.start') {
      const kind = e.payload?.kind;
      if (!kinds.includes(kind)) throw new Error('unsupported recovery job');
      const bound = kind === 'build' ? s.core.buildRecoveryContext : kind === 'haul' ? s.core.haulContext : s.core.remainingContext;
      if (!bound) throw new Error('observed recovery context required');
      return this.live(e);
    }
    // Context admission is a new host-owned epoch, not the already-consumed
    // route-recovery epoch. Never accept a caller-selected/replayed session.
    if (['haul.context','resume.context'].includes(e.kind)) e.payload.session = randomUUID().replaceAll('-','');
    if (e.kind === 'haul.context' && Object.hasOwn(e.payload ?? {},'capabilities')) throw new Error('walking haul is not observed haul');
    if (e.kind === 'mc.state') e.payload = observation(e.payload);
    if (e.kind === 'mc.stuck') e.payload = {};
    return this.save(this.reduce(s,e));
  }
  /** No automatic retries, including within the same route. Delivery rejection,
   * invalid receipt or write failure fences this runtime until fresh connect. */
  async drain(deliver) {
    this.idle();
    if (!this.connected) throw new Error('fresh authenticated route required');
    this.draining = true;
    this.deliver = deliver;
    this.urgents = new Map();
    this.failure = new Promise((_,reject)=>{this.rejectFailure=reject;});
    this.failure.catch(()=>{}); // may fail before the first delivery/race is armed
    const epoch = this.epoch;
    try {
      let s = this.snapshot();
      while (s.outbox.length) {
        if (!this.connected || epoch !== this.epoch) throw new Error('route interrupted');
        const a = s.outbox[0];
        if (!a.kind.startsWith('mc.')) throw new Error('observed jobs cannot dispatch model requests');
        if (this.authorize(copy(a),copy(s)) !== true) throw new Error('delivery authorization revoked');
        if (!this.connected || epoch !== this.epoch || this.poisoned) throw new Error('route interrupted');
        s = this.snapshot();
        if (!s.outbox.some(p=>p.correlation_id===a.correlation_id)) {
          await this.waitUrgent();
          s = this.snapshot(); continue;
        }
        const superseded = new Promise(resolve=>{this.wake=resolve;});
        this.awaitedId = a.correlation_id;
        const e = await Promise.race([deliver(copy(a)),this.failure,superseded]);
        this.awaitedId = null;
        this.wake = null;
        await this.waitUrgent();
        if (!this.connected || epoch !== this.epoch) throw new Error('route interrupted');
        // Observations/safety may have superseded this action during the await.
        s = this.snapshot();
        if (!s.outbox.some(p => p.correlation_id === a.correlation_id)) continue;
        if (e?.body !== s.helperId || e?.kind !== 'mc.result' || e?.correlation_id !== a.correlation_id) throw new Error('invalid delivery receipt');
        const next = this.reduce({...s,outbox:[]},{kind:e.kind,body:e.body,correlation_id:e.correlation_id,payload:receipt(e.payload)});
        this.mergePending(s,next,s.outbox.filter(p => p.correlation_id !== a.correlation_id));
        s = this.save(next);
      }
      return s;
    } catch (error) {
      if (epoch === this.epoch && !this.poisoned) this.interrupt();
      throw error;
    } finally { this.draining = false; this.deliver = null; this.rejectFailure = null; this.wake = null; this.awaitedId = null; }
  }
}
