// Factory patch ledger: the Factory observes skills and PRODUCES patch proposals
// (skill library, other memories, other coglets); the Fast Loop APPLIES them.
// Pure and host-side: it records proposals and an audit trail, never applies
// anything itself and never implies a patch landed before a Fast Loop receipt.
//
// Patch lifecycle (status → stage):
//   queued  → generating     Factory has the task, no patch body yet
//   queued  → awaiting_fast  Patch generated, routed to the Fast Loop queue
//   running → applying       Fast Loop is applying it to the target
//   done    → applied        Fast Loop receipt: applied
//   failed  → rejected       Fast Loop receipt: refused/failed, or Factory failed

export const PATCH_KINDS = Object.freeze(['skill', 'memory', 'coglet']);
export const PATCH_OPS = Object.freeze(['add', 'update', 'remove']);
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const clip = (value, limit) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? '';
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
};
const STAGES = {
  generating: 'queued', awaiting_fast: 'queued', applying: 'running', applied: 'done', rejected: 'failed',
};

/**
 * Validate an untrusted/structured patch proposal into an allowlisted shape.
 * kind=skill   → target is a skill id in the skill library
 * kind=memory  → target is a memory namespace
 * kind=coglet  → target is a coglet name (must be in `coglets` when provided)
 */
export function normalizePatch(input, { coglets, skills } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Patch proposal must be an object');
  const kind = input.kind;
  if (!PATCH_KINDS.includes(kind)) throw new TypeError('Invalid patch kind');
  const target = input.target;
  if (typeof target !== 'string' || !ID.test(target)) throw new TypeError('Invalid patch target');
  if (kind === 'coglet' && coglets && !coglets.includes(target)) throw new TypeError('Unknown target coglet');
  const op = input.op ?? 'update';
  if (!PATCH_OPS.includes(op)) throw new TypeError('Invalid patch op');
  // A skill update/remove needs an installed skill; add may introduce a new id.
  if (kind === 'skill' && op !== 'add' && skills && !skills.includes(target)) throw new TypeError('Unknown target skill');
  if (typeof input.summary !== 'string' || !input.summary.trim()) throw new TypeError('Patch summary required');
  let payload;
  if (input.payload !== undefined) {
    if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload))
      throw new TypeError('Patch payload must be an object');
    const json = JSON.stringify(input.payload);
    if (Buffer.byteLength(json) > 8192) throw new TypeError('Patch payload too large');
    payload = JSON.parse(json);
  }
  return { kind, target, op, ...(payload && { payload }), summary: clip(input.summary.trim(), 160),
    ...(typeof input.reason === 'string' && input.reason ? { reason: clip(input.reason, 160) } : {}),
    ...(typeof input.gap === 'string' && input.gap ? { gap: clip(input.gap, 80) } : {}) };
}

export class PatchLedger {
  constructor({ clock = Date.now, limit = 32, auditLimit = 64, coglets, skills } = {}) {
    Object.assign(this, { clock, limit, auditLimit, coglets, skills });
    this.patches = new Map();
    this.receipts = [];
    this.audit = [];
  }
  record(patch, event, actor, detail) {
    this.audit.push({ at: this.clock(), patch, event, actor, ...(detail ? { detail: clip(detail, 120) } : {}) });
    while (this.audit.length > this.auditLimit) this.audit.shift();
  }
  set(id, patch, stage) {
    const next = { ...patch, stage, status: STAGES[stage], updated_at: this.clock() };
    this.patches.set(id, next);
    while (this.patches.size > this.limit) this.patches.delete(this.patches.keys().next().value);
    return next;
  }
  // Factory begins a patch task. `proposal` may be partial until generated.
  propose(id, input, { generated = true, source = 'factory', observation, body } = {}) {
    if (typeof id !== 'string' || !id) throw new TypeError('Patch id required');
    if (this.patches.has(id)) throw new Error('Patch already proposed');
    const proposal = normalizePatch(input, this);
    const patch = { id, ...proposal, source, ...(body && { body }), ...(observation && { observation }), proposed_at: this.clock() };
    this.record(id, 'proposed', 'factory', `${proposal.kind}:${proposal.target} ${proposal.summary}`);
    if (generated) {
      this.record(id, 'routed', 'factory', 'queued for Fast Loop application');
      return this.set(id, patch, 'awaiting_fast');
    }
    return this.set(id, patch, 'generating');
  }
  // Factory finished generating a patch that was first tracked as a task.
  generated(id, payload) {
    const patch = this.patches.get(id);
    if (!patch || patch.stage !== 'generating') return patch;
    this.record(id, 'routed', 'factory', 'queued for Fast Loop application');
    return this.set(id, payload ? { ...patch, payload } : patch, 'awaiting_fast');
  }
  // Fast Loop picked the patch up.
  applying(id) {
    const patch = this.patches.get(id);
    if (!patch || patch.stage !== 'awaiting_fast') return undefined;
    this.record(id, 'applying', 'fast', `target ${patch.kind}:${patch.target}`);
    return this.set(id, patch, 'applying');
  }
  // Fast Loop receipt. Only a receipt moves a patch to applied/rejected.
  receipt(id, { status, code, record_hash, ms } = {}) {
    const patch = this.patches.get(id);
    if (!patch || !['awaiting_fast', 'applying'].includes(patch.stage)) return undefined;
    const ok = status === 'applied';
    const entry = { patch: id, kind: patch.kind, target: patch.target, ...(patch.body && { body: patch.body }), status: ok ? 'applied' : 'rejected',
      ...(code ? { code: clip(code, 40) } : {}), ...(record_hash && { record_hash }),
      ms: Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : null, at: this.clock() };
    this.receipts.push(entry);
    while (this.receipts.length > this.limit) this.receipts.shift();
    this.record(id, entry.status, 'fast', code ?? status);
    return { patch: this.set(id, patch, ok ? 'applied' : 'rejected'), receipt: entry };
  }
  // Factory itself failed before a patch existed.
  failed(id, reason) {
    const patch = this.patches.get(id);
    if (!patch || ['applied', 'rejected'].includes(patch.stage)) return undefined;
    this.record(id, 'rejected', 'factory', reason);
    return this.set(id, patch, 'rejected');
  }
  snapshot() {
    const patches = [...this.patches.values()].reverse().slice(0, 24).map(({ payload, ...patch }) => patch);
    const counts = { queued: 0, running: 0, done: 0, failed: 0 };
    for (const patch of this.patches.values()) counts[patch.status]++;
    return { counts, patches, receipts: [...this.receipts].reverse().slice(0, 16), audit: [...this.audit].reverse().slice(0, 24) };
  }
}
