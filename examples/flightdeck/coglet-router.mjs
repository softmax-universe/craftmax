import { CogletHost } from './coglet-host.mjs';

const user = 'hub:' + 'e'.repeat(64);
const fast = 'coglet:' + 'c'.repeat(64);
const slow = 'coglet:' + 'b'.repeat(64);
const controls = new Set(['slow.start', 'slow.step', 'slow.release', 'slow.resume', 'slow.cancel']);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const bounded = value => typeof value === 'string' && Buffer.byteLength(value) > 0 &&
  Buffer.byteLength(value) <= 128 && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

// This is a typed planner boundary, not a text router or a Minecraft skill
// installer. Catalog entries MUST describe the code installed in the guest.
export function validateMission(value, catalog) {
  const keys = ['request', 'reconciliation', 'mission', 'intent', 'total', 'unit', 'phase', 'evidence', 'tasks'];
  if (!exact(value, keys) || !['extend', 'preempt_pause', 'replace', 'query'].includes(value.reconciliation) ||
      !['request', 'mission', 'intent', 'unit', 'phase', 'evidence'].every(k => bounded(value[k])) ||
      !Number.isSafeInteger(value.total) || value.total < 0 || !Array.isArray(value.tasks) || value.tasks.length > 32) {
    throw Error('invalid planner mission');
  }
  const ids = new Set();
  for (const task of value.tasks) {
    if (!object(task) || Object.keys(task).some(k => !['id', 'skill', 'version', 'state'].includes(k)) ||
        !bounded(task.id) || !bounded(task.skill) || ids.has(task.id) ||
        !Number.isSafeInteger(task.version ?? 1) || (task.version ?? 1) < 1 ||
        (task.state !== undefined && task.state !== 'pending') || catalog.get(task.skill) !== (task.version ?? 1)) {
      throw Error('invalid or uninstalled planner task');
    }
    ids.add(task.id);
  }
  return structuredClone(value);
}

// One ingress owns the pump until native effects and typed planning settle.
// Never reenter CogletHost.onOutput, retry, reset a guest or invent a receipt.
// The caller must explicitly supply a planner and installed catalog. This
// module alone neither replaces the launcher nor dispatches Minecraft actions.
export class CogletRouter {
  constructor({ planner, catalog, onOutput = () => {}, maxSteps = 32, plannerTimeoutMs = 5000,
    createHost = options => new CogletHost(options), ...hostOptions }) {
    if (typeof planner !== 'function' || typeof onOutput !== 'function' || !(catalog instanceof Map) ||
        catalog.size < 1 || catalog.size > 32 || [...catalog].some(([k, v]) => !bounded(k) || !Number.isSafeInteger(v) || v < 1) ||
        !Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 128 ||
        !Number.isInteger(plannerTimeoutMs) || plannerTimeoutMs < 1 || plannerTimeoutMs > 30000) throw Error('invalid native router configuration');
    this.planner = planner;
    this.catalog = new Map(catalog);
    this.onOutput = onOutput;
    this.maxSteps = maxSteps;
    this.plannerTimeoutMs = plannerTimeoutMs;
    this.queue = [];
    this.closed = false;
    this.busy = false;
    this.clock = 0;
    this.seq = 0;
    // Connector ingress and native control exchanges have distinct cursors.
    // Preserve the ingress high-water mark for replay rejection; assign every
    // accepted native wake an identity from the single host-owned sequence.
    this.ingressSeq = 0;
    this.ingressClock = 0;
    this.host = createHost({ ...hostOptions, onOutput: output => {
      if (this.closed || !this.busy || this.queue.length >= 128) throw Error('native output outside bounded pump');
      this.queue.push(structuredClone(output));
    } });
  }
  async boot() { return this.host.boot(); }
  close() {
    this.closed = true;
    this.abort?.abort();
    this.queue.length = 0;
    this.host.close();
  }
  check() { if (this.closed) throw Error('native router closed'); }
  async plan(output) {
    const abort = this.abort = new AbortController();
    let timer;
    try {
      const cancelled = new Promise((_, reject) => {
        abort.signal.addEventListener('abort', () => reject(Error('native planner cancelled')), { once: true });
        timer = setTimeout(() => abort.abort(), this.plannerTimeoutMs);
      });
      const pending = Promise.resolve().then(() => {
        this.check();
        return this.planner(structuredClone(output.action.args), { signal: abort.signal, catalog: new Map(this.catalog) });
      });
      const result = await Promise.race([pending, cancelled]);
      this.check();
      return validateMission(result, this.catalog);
    } finally {
      clearTimeout(timer);
      if (this.abort === abort) this.abort = undefined;
    }
  }
  event(source, kind, payload, correlation_id) {
    if (!Number.isSafeInteger(this.seq + 1) || !Number.isSafeInteger(this.clock + 1) || !/^[a-f0-9]{32}$/.test(correlation_id)) {
      throw Error('native routing identity exhausted or malformed');
    }
    return { source, kind, payload, correlation_id, seq: ++this.seq, logical_time: ++this.clock };
  }
  async deliver(event) {
    this.check();
    if (this.busy) throw Error('native router busy');
    const input = structuredClone(event);
    if (!Number.isSafeInteger(input?.seq) || input.seq <= this.ingressSeq ||
        !Number.isSafeInteger(input.logical_time) || input.logical_time < this.ingressClock) throw Error('native ingress must advance ingress cursor');
    this.busy = true;
    try {
      this.seq = Math.max(this.seq, input.seq - 1);
      this.clock = Math.max(this.clock, input.logical_time - 1);
      const identity = this.event(input.source, input.kind, input.payload, input.correlation_id);
      const wake = { ...input, seq: identity.seq, logical_time: identity.logical_time };
      this.ingressSeq = input.seq;
      this.ingressClock = input.logical_time;
      await this.host.deliver(wake);
      let steps = 1;
      while (this.queue.length) {
        this.check();
        const output = this.queue.shift();
        let target, source, kind, payload;
        if (output.type === 'slow.route') {
          if (output.guest !== 'fast') throw Error('invalid native route emitter');
          target = 'slow'; source = user; kind = 'slow.intent'; payload = await this.plan(output);
        } else if (controls.has(output.type)) {
          if (output.guest !== 'slow') throw Error('invalid native Slow emitter');
          target = 'fast'; source = slow; kind = output.type; payload = output.action.args;
        } else if (output.type === 'slow.control') {
          if (output.guest !== 'fast') throw Error('invalid native Fast emitter');
          target = 'slow'; source = fast; kind = output.type; payload = output.action.args;
        } else {
          await this.onOutput(structuredClone(output));
          this.check();
          continue;
        }
        if (++steps > this.maxSteps) throw Error('native routing step bound exceeded');
        this.check();
        await this.host.event(target, this.event(source, kind, payload, output.action.correlation_id));
      }
      return this.host.trace();
    } catch (error) {
      this.close();
      throw error;
    } finally {
      this.busy = false;
    }
  }
}
