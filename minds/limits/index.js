import {createHmac} from 'node:crypto';
import {ownerBusy} from '../instructions/delegation.js';
import {initialMemory, step as instructionStep, checkOutput, instructionAllowed, authorized, instructionDispatchable} from '../instructions/index.js';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const copy = value => structuredClone(value);
const fields = ['instructionsPerMinute', 'modelCallsPerHour', 'modelCallsPerDay'];

function configuration(config) {
  if (!config || Object.keys(config).length !== fields.length
    || !fields.every(k => Object.hasOwn(config, k) && Object.getOwnPropertyDescriptor(config, k)?.get === undefined)) {
    throw new TypeError('Supply exactly the three own data properties for owner limits');
  }
  const snapshot = {...config};
  if (!fields.every(k => Number.isSafeInteger(snapshot[k]) && snapshot[k] >= 0
    && snapshot[k] <= 1_000_000)) throw new TypeError('Supply all three nonnegative integer owner limits (max 1000000)');
  return Object.freeze(snapshot);
}

function bucket(capacity, now) { return {tokens: capacity, at: now}; }
function refill(b, capacity, interval, now) {
  b.tokens = Math.min(capacity, b.tokens + (now - b.at) * capacity / interval);
  b.at = now;
}

/** Serialized host-side admission boundary; never dispatch a raw reducer's model
 * effects alongside this runtime. Time and authenticated routing come from host.
 * Reservations are synchronous, before effects escape, with no waiting queue. */
export class OwnerLimitedRuntime {
  #config; #key; #owners = new Map(); #helpers = new Map(); #ownerBodies = new Map(); #receipts = new Map(); #replies = new Map();
  constructor({config, metricsKey}) {
    this.#config = configuration(config);
    if (typeof metricsKey !== 'string' || metricsKey.length < 16) throw new TypeError('Supply a private metrics HMAC key (at least 16 characters)');
    this.#key = metricsKey;
  }

  register(body, owner, context) {
    if (typeof body !== 'string' || !body || typeof owner !== 'string' || !owner
      || this.#helpers.has(body)) throw new TypeError('Register a new body with its authenticated owner');
    // Registering a second helper never creates fresh owner tokens/budget.
    this.#helpers.set(body, initialMemory(body, owner, context));
    this.#receipts.set(body, new Set());
    if (!this.#ownerBodies.has(owner)) this.#ownerBodies.set(owner, new Set());
    this.#ownerBodies.get(owner).add(body);
  }

  #account(owner, now) {
    let a = this.#owners.get(owner);
    if (!a) {
      a = {now, instruction: bucket(this.#config.instructionsPerMinute, now),
        model: bucket(this.#config.modelCallsPerHour, now), day: Math.floor(now / DAY), daily: 0,
        lastReply: null, sequence: 0, activeBody: null, barrier: null, candidate: null,
        metrics: {instructions: 0, modelRequests: 0, limitReplies: 0,
          denied: {instruction_rate: 0, model_rate: 0, daily_budget: 0, receipt_capacity: 0}}};
      this.#owners.set(owner, a);
    }
    // A backwards host clock neither refills nor reopens a past UTC budget day.
    a.now = Math.max(a.now, now);
    refill(a.instruction, this.#config.instructionsPerMinute, MINUTE, a.now);
    refill(a.model, this.#config.modelCallsPerHour, HOUR, a.now);
    const day = Math.floor(a.now / DAY);
    if (day > a.day) { a.day = day; a.daily = 0; }
    return a;
  }

  #modelDenial(a) {
    if (a.model.tokens < 1) return 'model_rate';
    if (a.daily >= this.#config.modelCallsPerDay) return 'daily_budget';
    return null;
  }

  #retireReply(memory) {
    this.#replies.delete(memory.body);
  }

  #reply(a, body, tag, text, player = this.#helpers.get(body).owner, m = this.#helpers.get(body)) {
    this.#retireReply(m);
    const action = {kind:'mc.reply', body, correlation_id:`${body}:${tag}:${++a.sequence}`,
      payload:{text}, player,
      ...(player !== m.owner ? {delegation:{player,epoch:m.context.delegation?.epoch}} : {})};
    this.#replies.set(body, copy(action));
    return action;
  }

  #deny(a, body, reason, player, memory) {
    a.metrics.denied[reason]++;
    if (a.lastReply !== null && a.now - a.lastReply < MINUTE) return [];
    a.lastReply = a.now; a.metrics.limitReplies++;
    return [this.#reply(a, body, 'owner-limit',
      'Give me a moment. You have reached your helper request limit; please try again later.', player, memory)];
  }

  step(event, now) {
    if (!Number.isSafeInteger(now) || now < 0) throw new TypeError('Host must supply nonnegative epoch milliseconds');
    const memory = this.#helpers.get(event.body);
    if (!memory || !memory.available) return {actions: []};
    if (event.kind === 'owner.instruction') {
      const p = event.payload;
      // Match the grounding admission predicate before touching owner accounts.
      const receipts = this.#receipts.get(event.body);
      if (!instructionAllowed(memory,p?.player) || typeof p.id !== 'string' || !p.id || receipts.has(p.id)
        || typeof p.line !== 'string' || !p.line.trim() || p.line.length > 1000) return {actions: []};
    }
    // Delegates cannot interrupt owner requests on another helper in the shard.
    if (event.kind === 'owner.instruction' && event.payload.player !== memory.owner
      && [...this.#ownerBodies.get(memory.owner)].some(id => {
        const m=this.#helpers.get(id);
        return ownerBusy(m);
      })) return {actions:[]};
    const a = this.#account(memory.owner, now);
    if(event.kind==='owner.instruction'&&a.manualStop){
      if([...this.#ownerBodies.get(memory.owner)].some(body=>this.#helpers.get(body).stop))return {actions:[]};
      a.manualStop=false;
    }
    if (event.kind === 'owner.instruction') {
      for (const id of this.#ownerBodies.get(memory.owner)) this.#retireReply(this.#helpers.get(id));
      const receipts = this.#receipts.get(event.body);
      if (receipts.size >= 4096) return {actions: this.#deny(a, event.body, 'receipt_capacity', event.payload.player)};
      // Rejected receipts are consumed too: reconnect/retry must never revive
      // an instruction the owner was explicitly told was not admitted.
      receipts.add(event.payload.id);
      const reason = a.instruction.tokens < 1 ? 'instruction_rate' : this.#modelDenial(a);
      if (reason) return {actions: this.#deny(a, event.body, reason, event.payload.player)};
      a.instruction.tokens--; a.metrics.instructions++;
      a.candidate = null;
      // Latest admitted owner instruction wins across helpers as well as within
      // one reducer. Preserve running work until a checked replacement exists.
      for (const other of this.#ownerBodies.get(memory.owner)) if (other !== event.body) {
        const m = this.#helpers.get(other);
        m.pending = null; m.ready = null; m.clarification = null;
      }
    }
    if (event.kind === 'llm.reply' && memory.pending?.correlation_id === event.correlation_id
      && authorized(memory,memory.pending.player)
      && (memory.pending.player === memory.owner || memory.pending.epoch === memory.context.delegation?.epoch)
      && a.activeBody && a.activeBody !== event.body
      && checkOutput(event.payload?.reply, {...memory.pending.input, ...memory.context}).type === 'job') {
      a.candidate = copy(event); // one overwriteable replacement, never a FIFO
      if (a.barrier) return {actions: []};
      const old = this.#helpers.get(a.activeBody);
      const cancelled = instructionStep({kind: 'instruction.cancel', body: old.body}, old);
      this.#helpers.set(old.body, cancelled.memory);
      a.barrier = {body: old.body, id: cancelled.memory.stop};
      return {actions: [...cancelled.actions, this.#reply(a, event.body, 'owner-replace',
        'I am replacing your previous helper job after it stops.', memory.pending.player)]};
    }
    const actions = [];
    if (event.kind === 'instruction.context' || event.kind === 'mc.state' && memory.context.delegation) {
      const delegation = event.kind === 'instruction.context' ? event.payload.delegation
        : {...memory.context.delegation, delegates:event.payload?.owner?.delegates ?? [], epoch:event.payload?.owner?.delegation_epoch ?? null};
      for (const id of this.#ownerBodies.get(memory.owner)) if (id !== event.body) {
        const old = this.#helpers.get(id);
        const updated = instructionStep({kind:'instruction.context',body:id,payload:{...old.context,delegation}},old);
        this.#helpers.set(id,updated.memory);actions.push(...updated.actions);
      }
    }
    let out = instructionStep(event, memory);
    for (const effect of out.actions) {
      if (effect.kind !== 'llm.complete') { actions.push(effect); continue; }
      const reason = this.#modelDenial(a);
      if (reason) {
        // Replans also pass this gate. Consume the pending request through its
        // normal correlated error path, preserving stop barriers and bans.
        // Suppress the reducer's generic help line in favour of the rate-bound
        // plain-language template; no model action leaves this boundary.
        const denied = instructionStep({kind: 'llm.reply', body: event.body,
          correlation_id: effect.correlation_id, payload: {error: {code: 'owner_limit'}}}, out.memory);
        out = {...out, memory: denied.memory};
        actions.push(...denied.actions.filter(e => e.kind !== 'mc.reply'));
        actions.push(...this.#deny(a, event.body, reason, effect.player, out.memory));
      } else {
        a.model.tokens--; a.daily++; a.metrics.modelRequests++;
        actions.push(effect);
      }
    }
    this.#helpers.set(event.body, out.memory);
    const barrierReceipt = a.barrier?.body === event.body && event.kind === 'mc.result'
      && event.correlation_id === a.barrier.id;
    if (barrierReceipt && (event.payload?.status !== 'done' || event.payload?.code !== 'stopped')) {
      if (a.candidate) this.#helpers.get(a.candidate.body).pending = null;
      a.candidate = null; // failed stop keeps the physical owner slot fenced
    }
    if ((barrierReceipt && event.payload?.status === 'done' && event.payload?.code === 'stopped')
      || (event.kind === 'body.gone' && a.barrier?.body === event.body)) {
      a.barrier = null; a.activeBody = null;
    }
    if (event.kind === 'body.gone' && a.candidate?.body === event.body) a.candidate = null;
    const current = out.memory.core;
    if (current.inFlight && current.job?.status === 'running') a.activeBody = event.body;
    else if (a.activeBody === event.body && !current.inFlight && !current.stop && !out.memory.stop) a.activeBody = null;
    if (!a.activeBody && !a.barrier && a.candidate) {
      const candidate = a.candidate; a.candidate = null;
      actions.push(...this.step(candidate, now).actions);
    }
    return {actions};
  }

  // Authenticated host-only emergency intent, independent of instruction/model
  // budgets. Invalidate every same-owner continuation before physical effects.
  stopOwner(body,player,now) {
    const m=this.#helpers.get(body);
    if(!m||m.owner!==player||!Number.isSafeInteger(now)||now<0)return {actions:[]};
    const a=this.#account(player,now);a.candidate=null;a.barrier=null;a.manualStop=true;
    const actions=[];
    for(const id of this.#ownerBodies.get(player)){
      const old=this.#helpers.get(id);
      this.#retireReply(old);
      const out=instructionStep({kind:'instruction.cancel',body:id},old);
      this.#helpers.set(id,out.memory);actions.push(...out.actions);
    }
    a.activeBody=null;
    actions.push(this.#reply(a, body, 'owner-stop', 'I am stopping the job.'));
    return {actions};
  }
  // Lossless private checkpoint. The metrics HMAC key is deliberately excluded:
  // it changes only metrics identity, never admission or reducer decisions.
  checkpoint() {
    return copy({version: 1, config: {...this.#config}, owners: [...this.#owners],
      helpers: [...this.#helpers], ownerBodies: [...this.#ownerBodies].map(([k,v])=>[k,[...v]]),
      receipts: [...this.#receipts].map(([k,v])=>[k,[...v]]), replies:[...this.#replies]});
  }
  static fromCheckpoint(checkpoint, metricsKey = 'offline-replay-no-metrics') {
    const c = copy(checkpoint);
    if(c?.version !== 1) throw new TypeError('Unsupported limits checkpoint');
    const runtime = new OwnerLimitedRuntime({config:c.config,metricsKey});
    runtime.#owners = new Map(c.owners);
    runtime.#helpers = new Map(c.helpers);
    runtime.#ownerBodies = new Map(c.ownerBodies.map(([k,v])=>[k,new Set(v)]));
    runtime.#receipts = new Map(c.receipts.map(([k,v])=>[k,new Set(v)]));
    runtime.#replies = new Map(c.replies ?? []);
    return runtime;
  }
  fork() { return OwnerLimitedRuntime.fromCheckpoint(this.checkpoint(), this.#key); }
  dispatchable(action) {
    const m=this.#helpers.get(action?.body);
    if (!m) return false;
    const reply = this.#replies.get(action.body);
    return instructionDispatchable(action,m) || !!reply && instructionDispatchable(action,{...m,effects:[reply]});
  }
  memory(body) { return copy(this.#helpers.get(body)); }

  metrics() {
    return {config: {...this.#config}, owners: [...this.#owners].map(([owner, a]) => ({
      owner: createHmac('sha256', this.#key).update(owner).digest('hex'),
      ...copy(a.metrics), modelCallsToday: a.daily, activeJobs: a.activeBody ? 1 : 0,
      pendingReplacement: a.candidate ? 1 : 0, queuedJobs: 0,
    }))};
  }
}
