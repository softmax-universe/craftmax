// Disposable reference-adapter host. Not the production connector/shim.
import { initialSmallJobsMemory, smallJobsStep } from '../../minds/core/small-jobs.js';
import { createModelPort } from '../../minds/model-port/index.js';

export class SmallJobsFixtureHost {
  constructor(f, claim) {
    this.f = f;
    this.memory = initialSmallJobsMemory(f.body, { owner: f.data.owner.player, claim,
      ops: f.data.capabilities.ops, deadline_s_max: f.c.hello.limits.deadline_s_max });
    this.port = createModelPort(); // recorded replies only; deterministic jobs need no completion
    this.tail = Promise.resolve(); this.effects = new Set(); this.results = []; this.states = []; this.error = null;
    this.stopped = false;
    this.onMessage = e => {
      const m = JSON.parse(String(e.data));
      if (m.params?.body !== f.body) return;
      if (['mc.state', 'body.gone', 'mc.stuck'].includes(m.method)) this.event({ kind: m.method,
        body: f.body, payload: m.params.data, correlation_id: m.params.data?.task });
    };
    f.c.ws.addEventListener('message', this.onMessage);
    this.event({ kind: 'job.start', body: f.body, payload: { id: 'fixture-initial-wait', kind: 'wait', params: {} } });
    this.event({ kind: 'mc.state', body: f.body, payload: f.initialState });
  }
  event(e) {
    if (this.stopped) return;
    this.tail = this.tail.then(() => {
      if (this.stopped || this.error) return;
      if (e.kind === 'mc.state') this.states.push(e.payload);
      const out = smallJobsStep(e, this.memory); this.memory = out.memory;
      for (const a of out.actions) {
        const effect = this.execute(a).catch(err => { this.error ??= err; }).finally(() => this.effects.delete(effect));
        this.effects.add(effect);
      }
    }).catch(err => { this.error ??= err; });
  }
  async execute(a) {
    if (a.kind === 'llm.complete') {
      this.event({ ...await this.port.dispatch(a), body: a.body }); return;
    }
    const r = await this.f.c.act(a.kind, a.body, a.payload, { id: a.correlation_id, deadline_s: a.deadline_s });
    if (r.error) throw new Error(JSON.stringify(r.error));
    this.results.push({ action: a, result: r.result });
    this.event({ kind: 'mc.result', body: a.body, correlation_id: a.correlation_id, payload: r.result });
  }
  start(kind, params = {}, id = `${kind}-${this.memory.sequence}`) {
    this.event({ kind: 'job.start', body: this.f.body, payload: { id, kind, params } });
  }
  check() { if (this.error) throw this.error; }
  async close() {
    this.stopped = true;
    this.f.c.ws.removeEventListener('message', this.onMessage);
    await this.tail;
    // Stop on the wire even when an assertion failed, before fixture dismissal.
    try { await this.f.c.act('mc.stop', this.f.body); } finally { await Promise.allSettled([...this.effects]); }
    this.check();
  }
}
