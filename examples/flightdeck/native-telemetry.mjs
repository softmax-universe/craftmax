// Host-side projection of live native WASM Coglet telemetry into the Flightdeck
// sidecar. Read-only: it observes committed host events and never grants or
// retries any effect. Field names avoid token/secret/key words because the
// sidecar sanitizer redacts such keys.

import { policyText } from './prompt-text.mjs';
const clip = (value, limit = 160) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
};
// A short "Yes, that's what I meant" reply is never a goal: the Slow Loop keeps
// working on the preceding request. Mirrors `is_confirmation` in minecraft-product.
const FILLER = new Set(('yes yeah yep yup ya ok okay sure correct right exactly absolutely definitely affirmative indeed please do it go ahead ' +
  'that that\'s thats this is was what i meant mean want wanted thanks thank you so just the one sir thing proceed continue of sounds good great fine perfect alright').split(' '));
const CONFIRM = new Set('yes yeah yep yup ya ok okay sure correct right exactly absolutely definitely affirmative indeed meant mean want wanted go do proceed continue good great fine perfect alright'.split(' '));
export const isConfirmation = text => {
  const words = String(text ?? '').toLowerCase().replace(/\u2019/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  return words.length > 0 && words.length <= 12 && words.every(word => FILLER.has(word)) && words.some(word => CONFIRM.has(word));
};
// Only the display title is unwrapped; raw planner context remains intact.
const goalTitle = value => {
  const raw = String(value ?? '');
  const resolved = /(?:^|\n)\[Fast concierge (?:start|steer|cancel)\]([^]*?)(?=\nContext hint:|$)/.exec(raw);
  return (resolved ? resolved[1] : raw.split(/(?:^|\n)Context hint:/)[0]).trim();
};
// Progress such as "2/5 stories complete, starting story 3/5" -> "2/5" (the completed count).
const progressOf = thought => { const m = /(\d{1,3})\s*\/\s*(\d{1,3})/.exec(String(thought ?? '')); return m && +m[2] > 0 && +m[1] <= +m[2] ? `${m[1]}/${m[2]}` : undefined; };
const round = ms => Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : null;
const one = value => Number.isFinite(value) ? Math.round(value * 10) / 10 : null;
const quantile = (samples, q) => {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];
};
const push = (list, item, limit) => { list.push(item); while (list.length > limit) list.shift(); };

export const NATIVE_COGLETS = Object.freeze([
  ['deck', 'Interface', 'Flightdeck edge: owner chat, Face text and SSE projection'],
  ['product', 'Interface', 'Minecraft product policy guest (planner and actuation)'],
  ['fast', 'Interface', 'Fast concierge: tiny owner prompts, immediate Face replies and asynchronous Slow routing'],
  ['slow', 'Interface', 'Slow loop: owner request planning through the model port'],
  ['face', 'Interface', 'Face guest: speech chunks to the owner'],
  ['factory', 'Factory', 'Factory: capability tickets, builds and verifier gates'],
  ['memory', 'Memory', 'Native memory and journal guest'],
  ['model-port', 'Router', 'Host model port (streaming provider)'],
  ['paper', 'Adapter', 'Minecraft adapter route (Connector)'],
].map(([name, kind, role]) => Object.freeze({ name, class: kind, role })));

const FACTORY_PROGRESS = { queued: 0, building: 33, gate_running: 66, done: 100, failed: 100 };
const FACTORY_STATUS = { queued: 'queued', building: 'running', gate_running: 'running', done: 'done', failed: 'failed' };
const FACTORY_PHASE = { queued: 'cond', building: 'work', gate_running: 'verify', done: 'ended', failed: 'ended' };
const CONSENT = 10_000; // Matches the native action deadline_s (10).

export class NativeTelemetry {
  constructor({ emit, outcome = () => ({ status: 'unknown' }), body = () => undefined, scope = () => undefined, xray = () => null, factoryTickets = () => [],
    skills = [], patchSnapshot = () => undefined, clock = Date.now, limit = 8 } = {}) {
    if (typeof emit !== 'function') throw new TypeError('NativeTelemetry requires emit');
    Object.assign(this, { emit, outcome, body, scope, xray, factoryTickets, patchSnapshot, clock, limit });
    // Installed skill catalog the Factory observes: [{ id, op }]. Usage/failures accumulate per skill/op.
    this.skillCatalog = skills.filter(skill => typeof skill?.id === 'string').map(skill => ({ id: skill.id, op: skill.op }));
    this.skillUse = new Map();
    this.skillFailures = new Map();
    this.attributed = new Map();
    this.seq = 0;
    this.epoch = clock().toString(36);
    this.coglets = new Map(NATIVE_COGLETS.map(def => [def.name, { ...def, health: 'starting', status: 'starting',
      calls: 0, errors: 0, samples: [], inbox: [], recent: [], context: {}, last_error: null, code_revision: undefined }]));
    this.bodies = new Map();
    this.workers = new Map();
    this.factory = new Map();
    this.results = [];
    this.stamps = new Map();
    this.contextStamp = this.tasksStamp = undefined;
    this.gaps = [];
  }
  roster(entries) {
    const stamp = JSON.stringify(entries.map(({ body, name, assignment }) => [body, name, assignment]));
    if (stamp === this.rosterStamp) return;
    this.rosterStamp = stamp;
    const next = new Map();
    for (const { body, name, assignment } of entries) {
      const label = typeof name === 'string' ? name.replace(/^\[AI\]\s*/i, '').trim().slice(0, 64) : '';
      const node = 'body/' + (label || body);
      const unique = [...next.values()].includes(node) ? node + '/' + body : node;
      next.set(body, unique);
      if (!this.coglets.has(unique))
        this.coglets.set(unique, { name: unique, class: 'Adapter', role: 'Minecraft body worker',
          health: 'healthy', calls: 0, errors: 0, samples: [], inbox: [], recent: [], context: {} });
      this.set(unique, { status: assignment, health: 'healthy' });
      this.setContext(unique, { body, upstream: ['fast', 'slow', 'face', 'factory', 'memory'] });
    }
    const liveNodes = new Set(next.values());
    for (const node of this.workers.values()) if (!liveNodes.has(node)) {
      this.set(node, { health: 'stopped', status: 'stopped' });
      this.setContext(node, { upstream: [] });
    }
    this.workers = next;
    this.publish();
  }
  ctx(body = this.body()) {
    const key = body ?? '_';
    const scope = this.scope(body);
    const existing = this.bodies.get(key);
    if (existing && existing.scope === scope) return existing;
    this.bodies.set(key, { scope, goal: null, goals: [], plan: null, active_op: null,
      receipts: [], observations: [], motion: null, prompt: null, xray: null });
    return this.bodies.get(key);
  }
  retire(body) { this.bodies.delete(body ?? '_'); }
  start() { this.set('deck', { health: 'healthy', status: 'serving' }); this.publish(); }
  set(name, patch) { Object.assign(this.coglets.get(name) ?? {}, patch); }
  setContext(name, context) { const item = this.coglets.get(name); if (item) item.context = { ...item.context, ...context }; }
  ready(revision) {
    for (const name of ['product', 'fast', 'slow', 'face', 'memory', 'factory', 'model-port', 'paper'])
      this.set(name, { health: 'healthy', status: 'ready', ...(name === 'product' && revision ? { code_revision: revision } : {}) });
    if (revision) for (const name of ['fast', 'slow', 'face', 'memory', 'factory']) this.set(name, { code_revision: revision });
    try { this.ctx().xray = this.xrayLayers(); } catch { /* X-ray is best effort */ }
    this.publish();
  }
  closed() {
    for (const name of ['product', 'fast', 'slow', 'face', 'memory', 'factory']) this.set(name, { health: 'stopped', status: 'stopped' });
    this.publish();
  }
  // One message between two coglets. `ms` is the callee's committed latency.
  hop(from, to, kind, summary, { ms, correlation_id, ok = true, tags = [], error } = {}) {
    const latency = round(ms), at = this.clock();
    const target = this.coglets.get(to), source = this.coglets.get(from);
    if (target) {
      target.calls++;
      if (latency !== null) { push(target.samples, latency, 200); target.last_ms = latency; }
      if (!ok) { target.errors++; target.last_error = clip(error ?? kind, 120); target.health = 'degraded'; }
      else if (['degraded', 'starting', 'failed'].includes(target.health)) { target.health = 'healthy'; target.status = 'ready'; }
      push(target.inbox, { at, from, kind, summary: clip(summary, 120), ms: latency }, this.limit);
    }
    if (source) push(source.recent, { at, to, kind, summary: clip(summary, 120), ms: latency, ok }, this.limit);
    const event = { id: `nh-${this.epoch}-${++this.seq}`, type: kind, from, to, summary: clip(summary, 160),
      ms: latency, ok, ...(correlation_id ? { correlation_id } : {}), ...(tags.length ? { tags } : {}) };
    this.emit('bus', { publisher: from, event, direction: `${from} -> ${to}` });
    this.publish();
    return event;
  }
  // A committed guest event delivered by the host.
  guestEvent({ guest, from, kind, ms, ok = true, error, correlation_id, summary }) {
    const tags = /^(user\.request|model\.result|host\.cancel)$/.test(kind) ? ['intent']
      : /^(body\.receipt|world\.observation)$/.test(kind) ? ['adapter'] : [];
    this.hop(from, guest, kind, summary ?? kind, { ms, ok, error, correlation_id, tags: ok ? tags : [...tags, 'errors'] });
    if (!ok) { this.set(guest, { health: 'failed', status: 'failed' }); this.publish(); }
  }
  observation(body, wire) {
    const ctx = this.ctx(body);
    let data; try { data = JSON.parse(wire)?.params?.data; } catch { return; }
    if (!data || typeof data !== 'object') return;
    const at = this.clock(), pos = data.pos ?? data.position, owner = data.owner?.pos;
    const axis = point => point && ['x', 'y', 'z'].every(k => Number.isFinite(point[k]))
      ? { x: one(point.x), y: one(point.y), z: one(point.z) } : undefined;
    const here = axis(pos), you = axis(owner);
    const distance = here && you ? one(Math.hypot(here.x - you.x, here.y - you.y, here.z - you.z)) : undefined;
    ctx.motion = { position: here, owner_position: you, owner_distance: distance,
      health: Number.isFinite(data.hp) ? data.hp : undefined, activity: typeof data.activity === 'string' ? data.activity : undefined,
      reach: data.reach ?? undefined, at };
    push(ctx.observations, { at, summary: clip([here ? `at ${here.x},${here.y},${here.z}` : null,
      Number.isFinite(data.hp) ? `hp ${data.hp}` : null, distance !== undefined ? `${distance} from owner` : null]
      .filter(Boolean).join(' · ') || 'state observed', 120) }, this.limit);
    this.publish();
  }
  goal(body, text, correlation_id) {
    const ctx = this.ctx(body), previous = ctx.goal;
    text = goalTitle(text);
    // Never show a raw confirmation as the goal: keep the request it confirms.
    const carried = isConfirmation(text) && previous?.title ? previous : undefined;
    ctx.goal = { id: `goal-${correlation_id ?? ++this.seq}`, title: carried ? carried.title : isConfirmation(text) ? 'Awaiting goal context' : clip(text, 240), status: 'active', at: this.clock(),
      ...(carried?.synthesized && { synthesized: true }), ...(carried?.progress && { progress: carried.progress }) };
    ctx.goals = [ctx.goal];
    ctx.plan = null;
    this.publish();
  }
  cancelGoal(body) {
    const ctx = this.ctx(body);
    ctx.goal = null; ctx.goals = [];
    this.publish();
  }
  goalLabel(goal) { return goal.progress ? `${goal.title} (${goal.progress})` : goal.title; }
  modelUsage(body, usage) {
    if (!usage) return;
    this.ctx(body).model_usage = { calls: usage.calls, input_count: usage.prompt_tokens, cached_count: usage.cached_tokens };
    this.publish();
  }
  plannerRequest(body, prompt) {
    const ctx = this.ctx(body), bytes = Buffer.byteLength(String(prompt));
    ctx.prompt = { bytes, size_est: Math.ceil(bytes / 4), excerpt: clip(String(prompt).slice(-400), 400), at: this.clock() };
    // Inspect the actual native planner input, not an optional workspace.
    // Native product policy serializes these five sections in its llm.complete prompt.
    let input; try { input = JSON.parse(String(prompt)); } catch { /* Non-JSON/custom model input. */ }
    // The guest pins the original request across confirmations; show that as the goal.
    const pinned = typeof input?.active_request === 'string' ? goalTitle(input.active_request) : '';
    if (pinned && ctx.goal?.status === 'active' && !ctx.goal.synthesized && ctx.goal.title !== clip(pinned, 240) && !isConfirmation(pinned)) {
      ctx.goal = { ...ctx.goal, title: clip(pinned, 240) };
    }
    // Raw planner input feeds the Slow Prompt panel (sanitized there); it is never part of snapshot().
    ctx.input = input && typeof input === 'object' ? input : null;
    const sections = [
      ['L1', 'Standing policy & output contract', input ? policyText({ instruction: input.instruction, output: input.output, finish: input.finish }) : undefined],
      ['L2', 'Installed skill catalog', input?.catalog],
      ['L3', 'Owner request', input?.active_request ? {
        active_request: input.active_request, owner_request: input.owner_request,
        recent_user_requests: input.recent_user_requests,
      } : input?.owner_request],
      ['L4', 'World observation, remembered builds & recent requests', input ? {body_kind:input.body_kind, moves:input.moves, observation:input.observation_wire_json, memory_world:input.world_memory, recent_requests:input.recent_requests??[]} : undefined],
      ['L5', 'Adapter receipts', input?.adapter_receipts_json],
    ];
    ctx.xray = { source: 'native planner input', total_est: Math.ceil(bytes / 4), layers: sections.map(([id, title, content]) => ({
      id, title, available: content !== undefined, size_est: content === undefined ? null : Math.ceil(Buffer.byteLength(JSON.stringify(content)) / 4),
      content: content === undefined ? null : clip(content, 1200),
    })) };
    this.hop('product', 'slow', 'plan.request', `planner prompt ${bytes} bytes`, { correlation_id: undefined });
  }
  // Latest live planner input for a body, or null before its first planner request.
  plannerInput(body = this.body()) {
    const ctx = this.bodies.get(body ?? '_');
    return ctx?.scope === this.scope(body) ? ctx?.input ?? null : null;
  }
  clearPlannerInput(body) { const ctx = this.bodies.get(body ?? '_'); if (ctx) ctx.input = null; }
  xrayLayers() {
    const view = this.xray();
    if (!Array.isArray(view?.layers)) return null;
    return { total_est: view.total?.estimate?.count, layers: view.layers.slice(0, 5).map(layer => ({
      id: layer.id, title: layer.title, available: layer.available !== false, size_est: layer.size?.estimate?.count })) };
  }
  planned(body, decision_json, ms) {
    const ctx = this.ctx(body);
    let decision; try { decision = JSON.parse(decision_json ?? 'null'); } catch { decision = null; }
    ctx.plan = { reply: clip(decision?.reply ?? '', 160), action: decision?.action
      ? { skill: decision.action.skill, args: clip(decision.action.args_json ?? '', 120) } : null,
    model_ms: round(ms), at: this.clock(), step: (ctx.plan?.step ?? 0) + 1 };
    this.hop('slow', 'product', 'plan.decision', ctx.plan.action ? `${ctx.plan.action.skill} ${ctx.plan.action.args}` : clip(ctx.plan.reply, 80), { ms });
  }
  // Only the guest's validated, committed event can change goal/progress.
  acceptedGoal(body, decision, correlation_id) {
    const ctx = this.ctx(body);
    if (ctx.goal?.id !== `goal-${correlation_id}`) return;
    const progress = progressOf(decision?.text);
    const resolved = goalTitle(decision?.goal_title);
    const title = resolved && !isConfirmation(resolved) ? clip(resolved, 240) : undefined;
    if (ctx.goal?.status === 'active' && (title || progress)) {
      ctx.goal = { ...ctx.goal, ...(title && { title, synthesized: true }), ...(progress && { progress }) };
    }
    this.publish();
  }
  actionStart(body, { id, op, args }) {
    const ctx = this.ctx(body);
    const skill = this.skillCatalog.find(item => item.id === ctx.plan?.action?.skill && item.op === op);
    if (skill) this.skillUsed(skill.id);
    ctx.active_op = { id, op, args: clip(args ?? {}, 120), started_at: this.clock(), deadline_ms: CONSENT };
    // Attribute the eventual receipt to the same planned skill that was counted as used,
    // not to every installed skill sharing the primitive op.
    if (skill) this.attributed.set(String(id), skill.id);
    this.hop(this.workers.has(body) ? 'slow' : 'product', this.workers.get(body) ?? 'fast', 'primitive.start', `${op} ${clip(args ?? {}, 80)}`, { correlation_id: String(id) });
  }
  actionResult(body, { id, op, receipt, ms }) {
    const ctx = this.ctx(body), outcome = this.outcome(receipt);
    const skillId = this.attributed.get(String(id));
    this.attributed.delete(String(id));
    push(ctx.receipts, { id: String(id).slice(0, 12), op, status: outcome.status, code: outcome.code, ms: round(ms),
      at: this.clock() }, this.limit);
    if (ctx.active_op?.id === id) ctx.active_op = null;
    if (['failed', 'timed_out', 'refused'].includes(outcome.status)) {
      if (skillId) this.skillFailures.set(skillId, (this.skillFailures.get(skillId) ?? 0) + 1);
      this.factoryChanged();
    }
    ctx.last_budget = { deadline_ms: CONSENT, used_ms: round(ms), pct: Number.isFinite(ms) ? Math.min(100, Math.round(ms / CONSENT * 100)) : null };
    this.hop(this.workers.get(body) ?? 'fast', this.workers.has(body) ? 'slow' : 'paper', op, `${op} -> ${outcome.status}${outcome.code ? ' (' + outcome.code + ')' : ''}`,
      { ms, correlation_id: String(id), ok: !['failed', 'timed_out'].includes(outcome.status), error: outcome.code ?? outcome.status });
    return outcome;
  }
  turnEnded(body, correlationId, outcome) {
    const ctx = this.ctx(body), goal = ctx.goal;
    if (goal?.id !== `goal-${correlationId}` || goal.status !== 'active' ||
      !['done', 'failed', 'aborted', 'paused', 'interrupted'].includes(outcome)) return;
    ctx.goal = { ...goal, status: outcome };
    this.publish();
  }
  factoryRecord(ticket, record, ms) {
    this.gapsAt = undefined;
    const request = record?.request ?? {};
    const state = record?.state ?? 'queued';
    let details; try { details = JSON.parse(request.goal); } catch { /* operator prose */ }
    const task = { id: ticket, outcome_summary: clip(record.failure ?? (record.completion ? 'skill_ready' : ''), 240), title: clip(details?.title ?? request.goal ?? `Factory ticket ${ticket.slice(0, 8)}`, 100), state,
      status: FACTORY_STATUS[state] ?? 'queued', phase: FACTORY_PHASE[state] ?? 'cond',
      progress: { percent: FACTORY_PROGRESS[state] ?? 0 }, target: clip(request.target ?? '', 24), updated_at: this.clock() };
    const previous = this.factory.get(ticket);
    this.factory.set(ticket, task);
    if (this.factory.size > 64) this.factory.delete(this.factory.keys().next().value);
    if (previous?.state !== state) {
      if (state === 'gate_running') this.result({ kind: 'verifier', ticket, outcome: 'running', summary: task.title });
      if (state === 'done') this.result({ kind: 'verifier', ticket, outcome: 'passed', summary: task.title },
        { kind: 'output', ticket, outcome: 'delivered', summary: clip(record.completion ?? 'completed', 120) });
      if (state === 'failed') this.result({ kind: 'verifier', ticket, outcome: 'failed',
        summary: clip(record.failure ?? task.title, 120) });
    }
    // A committed verifier rejection is a successful Factory command, not a
    // runtime failure. Keep the task/result failed without poisoning coglet health.
    this.hop('product', 'factory', 'factory.' + state, task.title, { ms, correlation_id: ticket });
  }
  // Count installed skills that reached committed primitive dispatch.
  skillUsed(skill) {
    const previous = this.skillUse.get(skill) ?? { count: 0 };
    this.skillUse.set(skill, { count: previous.count + 1, last_at: this.clock() });
    this.factoryChanged();
  }
  factoryChanged() { this.publish(); }
  patchEvent(type, patch, receipt) {
    if (!['proposed', 'settled'].includes(type)) { this.publish(); return; }
    const id = patch.id;
    if (type === 'proposed') {
      this.hop('factory', 'fast', 'patch.proposal', `${patch.kind}:${patch.target} ${patch.summary}`, { correlation_id: id });
      return;
    }
    const ok = receipt.status === 'applied';
    this.result({ kind: 'patch', ticket: id, outcome: receipt.status, summary: patch.summary, op: patch.target, code: receipt.code });
    this.hop('fast', 'factory', 'patch.receipt', `${patch.kind}:${patch.target} -> ${receipt.status}`,
      { ms: receipt.ms, correlation_id: id, ok, error: receipt.code });
  }
  // Observed skill library: installed, used, failing, plus gaps/candidates the Factory could patch.
  skillsSnapshot(gaps) {
    const installed = this.skillCatalog.map(skill => ({ id: skill.id, op: skill.op, uses: this.skillUse.get(skill.id)?.count ?? 0,
      failures: this.skillFailures.get(skill.id) ?? 0 }));
    const candidates = [];
    for (const gap of gaps) candidates.push({ id: gap.id, kind: 'skill', op: 'add', target: gap.capability_gap.op,
      reason: `missing primitive ${gap.capability_gap.op}`, code: gap.capability_gap.code });
    for (const skill of installed) if (skill.failures >= 2) candidates.push({ id: 'fix-' + skill.id, kind: 'skill', op: 'update',
      target: skill.id, reason: `${skill.failures} failed ${skill.op} receipts` });
    for (const skill of installed) if (installed.length > 3 && skill.uses === 0 && this.skillUse.size >= 3) candidates.push({ id: 'unused-' + skill.id,
      kind: 'skill', op: 'update', target: skill.id, reason: 'installed but never planned' });
    return { installed, used: installed.filter(skill => skill.uses).length, candidates: candidates.slice(0, 16) };
  }
  result(...entries) {
    for (const entry of entries) push(this.results, { ...entry, at: this.clock() }, 32);
  }
  factorySnapshot() {
    const now = this.clock();
    if (this.gapsAt === undefined || now - this.gapsAt > 2000 || now < this.gapsAt) {
      this.gapsAt = now;
      try { this.gaps = this.factoryTickets() ?? []; } catch { this.gaps = []; }
    }
    const gaps = this.gaps ?? [];
    const tasks = [...this.factory.values()];
    const requested = gaps.slice(0, 16).map(ticket => ({ id: ticket.id, title: ticket.title ?? `Add capability ${ticket.op}`,
      state: 'queued', status: 'queued', phase: 'cond', progress: { percent: 0 }, target: ticket.body,
      capability_gap: { op: ticket.op, code: ticket.missing_primitive?.code } }));
    const all = [...tasks, ...requested];
    const counts = { queued: 0, running: 0, done: 0, failed: 0 };
    for (const task of all) counts[task.status]++;
    const results = [...this.results].reverse().slice(0, 16);
    for (const gap of requested) results.push({ kind: 'capability_gap', ticket: gap.id, outcome: 'requested',
      summary: gap.title, op: gap.capability_gap.op, code: gap.capability_gap.code });
    return { counts, tasks: all.slice(0, 48), results, skills: this.skillsSnapshot(requested), patches: this.patchSnapshot() };
  }
  snapshot() {
    const ctx = this.ctx();
    const last = [...ctx.receipts].reverse();
    return {
      body: this.body() ?? null,
      fast_loop: { concierge: this.cogletContext(this.coglets.get('fast')), active_op: ctx.active_op ? { op: ctx.active_op.op, args: ctx.active_op.args } : null,
        motion: ctx.motion ? { ...ctx.motion, at: undefined } : null,
        tick_budget: ctx.active_op ? { deadline_ms: ctx.active_op.deadline_ms, state: 'running' }
          : { ...(ctx.last_budget ?? { deadline_ms: CONSENT }), state: 'idle' },
        receipts: last },
      slow_loop: { active_goal: ctx.goal ? { title: this.goalLabel(ctx.goal), status: ctx.goal.status,
        ...(ctx.goal.progress && { progress: ctx.goal.progress }) } : null,
        model_usage: ctx.model_usage, prompt_xray: ctx.xray, planner_prompt: ctx.prompt ? { ...ctx.prompt, at: undefined } : null,
        observations: [...ctx.observations].reverse(), plan: ctx.plan ? { ...ctx.plan, at: undefined } : null },
      factory: this.factorySnapshot(),
    };
  }
  cogletContext(item) {
    const ctx = this.ctx();
    if (item.name === 'product') return { ...item.context, active_goal: ctx.goal?.status === 'active' ? this.goalLabel(ctx.goal) : null };
    if (item.name === 'slow' && ctx.plan) return { ...item.context, plan: ctx.plan.action ? `${ctx.plan.action.skill} ${ctx.plan.action.args}` : 'reply only' };
    if (item.name === 'fast') return { ...item.context, ...ctx.concierge, active_op: ctx.active_op?.op ?? null, last_status: ctx.receipts.at(-1)?.status };
    return item.context;
  }
  coglet(item) {
    const p95 = quantile(item.samples, .95), p50 = quantile(item.samples, .5);
    return { name: item.name, class: item.class, role: item.role, health: item.health, status: item.status,
      calls: item.calls, errors: item.errors, p50_ms: p50, p95_ms: p95, code_revision: item.code_revision,
      internal: { state: { health: item.health, status: item.status, calls: item.calls, errors: item.errors,
        last_ms: item.last_ms ?? null, last_error: item.last_error },
      inbox: [...item.inbox].reverse().map(m => ({ ...m, at: new Date(m.at).toISOString() })),
      outbox: [...item.recent].reverse().map(m => ({ ...m, at: new Date(m.at).toISOString() })),
      context: this.cogletContext(item) } };
  }
  // Emit only changed projections; safe to call after every mutation.
  publish() {
    const scope = this.scope(this.body());
    for (const item of this.coglets.values()) {
      const view = this.coglet(item), stamp = JSON.stringify(view);
      if (this.stamps.get(item.name) !== stamp) { this.stamps.set(item.name, stamp); this.emit('coglet.status', view); }
    }
    const snapshot = this.snapshot(), stamp = JSON.stringify([scope, snapshot]);
    if (stamp !== this.contextStamp) { this.contextStamp = stamp; this.emit('native.context', snapshot, scope); }
    const ctx = this.ctx();
    const tasks = snapshot.factory.tasks.map(task => ({ id: task.id, title: task.title, status: task.status,
      goal_id: ctx.goal?.id, depends_on: [], progress: task.progress, loop: { phase: task.phase, worker: 'factory' } }));
    const goals = ctx.goal ? [ctx.goal].map(goal => ({ id: goal.id, title: this.goalLabel(goal), status: goal.status })) : [];
    const tasksStamp = JSON.stringify([scope, snapshot.body, tasks, goals]);
    if (tasksStamp !== this.tasksStamp) { this.tasksStamp = tasksStamp; this.emit('task.update', { body:snapshot.body, tasks, goals }, scope); }
  }
}
