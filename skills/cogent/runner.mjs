import { checkConfig, registration, capability, translate, normalize } from './adapter.mjs';
import { validateContract, validateReceipt } from './schema.mjs';
import { checkTask, skills } from './library.mjs';
import { danger } from './survival-toolbox.js';
import { OPTIONAL_OPERATIONS, survivalStateSchema, validateOptionalReceipt } from './survival-contract.mjs';
import { validate } from './schema.mjs';
import { skillAvailability, wave2Requirements, homesteadRequirements } from './capabilities.mjs';
import { prepareVerification, verifyCompletion, recordInterruptedRun } from './verification.mjs';

// IO is the AIDE CLI boundary; fixtures use this same interface, not a different runner.
export class MinecraftRunner {
  static protocol = 'craftmax-v0.1';
  constructor({ io, config, task, snapshot, save = async () => {}, skillLibrary = skills, worksites = {}, saveWorksites = async () => {} }) {
    this.io = io;
    this.worksites = worksites;
    this.saveWorksites = saveWorksites;
    this.config = checkConfig(config);
    this.task = checkTask(task, skillLibrary);
    this.definition = skillLibrary[this.task.skill]; // A running task pins its code across reloads.
    this.save = save;
    const binding = { app: config.app, body: config.body, owner: config.owner, state: config.state, query: config.query ?? null, ...(config.container ? { container: config.container } : {}), ...(config.survival ? { survival: config.survival } : {}), operations: config.operations, ...(this.definition.synthesized ? { skillDigest: this.definition.digest } : {}) };
    if (this.constructor.protocol !== MinecraftRunner.protocol) binding.protocol = this.constructor.protocol;
    this.state = snapshot ? structuredClone(snapshot) : { task: this.task, binding, mem: {}, sequence: 0, last: null, status: 'running' };
    if (JSON.stringify(this.state.task) !== JSON.stringify(this.task)) throw new Error('checkpoint task does not match command');
    if (JSON.stringify(this.state.binding) !== JSON.stringify(binding)) throw new Error('checkpoint app/body/owner/capability binding changed; reconcile instead of resuming');
    if (['in_flight', 'outcome_unknown'].includes(this.state.status)) recordInterruptedRun(this.state);
  }
  async checkpoint() {
    if (['done', 'failed', 'outcome_unknown'].includes(this.state.status)) {
      this.state.evidence = { task: this.task.id, skill: this.task.skill, ...(this.definition.digest ? { digest: this.definition.digest } : {}),
        ...(this.state.status === 'done' ? this.state.evidence ?? { outcome: 'unverified' } : { outcome: this.state.status === 'failed' ? 'failed' : 'unknown', reason: this.state.error ?? 'interrupted action' }) };
    }
    await this.save(structuredClone(this.state));
  }
  translateAct(act) { return translate(act, this.config); }
  validateActReceipt(raw, op, payload) {
    return OPTIONAL_OPERATIONS.includes(op) ? validateOptionalReceipt(raw, op, payload) : validateReceipt(raw, op, payload);
  }
  async app() { return registration(await this.io.registry(this.config.app), this.config); }
  async observe() {
    const app = await this.app();
    const stateArgs = { body: this.config.body };
    capability(app, 'pull', this.config.state, stateArgs);
    const state = await this.io.pull(this.config.state, stateArgs, this.config.app);
    validateContract(state, 'events/mc.state.json');
    if (state.body !== this.config.body) throw new Error('state belongs to another body');
    const queries = {};
    if (this.config.query) {
      for (const what of ['inventory', 'nearest_blocks', 'entities']) {
        const payload = { body: this.config.body, deadline_s: 10, args: { what } };
        validateContract(payload, 'ops/mc.query.json');
        capability(app, 'pull', this.config.query, payload);
        const result = validateReceipt(await this.io.pull(this.config.query, payload, this.config.app), 'mc.query');
        if (result.status !== 'done' || result.evidence.what !== what) throw new Error('query failed or answered a different question');
        queries[what] = result.evidence;
      }
    }
    const obs = normalize(state, queries, { ...this.config, task: this.task, last: this.state.last, sequence: ++this.state.sequence });
    if (this.config.survival) {
      capability(app, 'pull', this.config.survival, stateArgs);
      const extra = await this.io.pull(this.config.survival, stateArgs, this.config.app);
      validate(extra, survivalStateSchema);
      if (extra.body !== this.config.body) throw new Error('survival state belongs to another body');
      for (const k of ['food', 'light', 'sky']) if (extra[k] !== undefined) obs.own[k] = extra[k];
      if (extra.daylight !== undefined) obs.time = { isDay: extra.daylight };
    }
    if (this.task.skill === 'make-torches') {
      const previous = this.state.torchObservation;
      if (previous && (state.seq < previous.seq || state.at < previous.at || (previous.awaitFresh && state.seq <= previous.seq))) throw new Error('stale_observation: inventory state must follow the dispatched craft');
      const current = await this.io.pull(this.config.state, stateArgs, this.config.app);
      if (current.seq < state.seq || current.at < state.at) throw new Error('stale_observation: state regressed during inventory read');
      validateContract(current, 'events/mc.state.json');
      const fresh = normalize(current, {}, { ...this.config, task: this.task, last: this.state.last, sequence: this.state.sequence });
      const custody = owner => JSON.stringify([owner?.player, owner?.online, owner?.stop_epoch, owner?.presence_epoch]);
      if (current.body !== this.config.body || fresh.truncated || custody(fresh.owner) !== custody(obs.owner) || fresh.bodyTask !== null) throw new Error('custody_changed: state changed during inventory read');
      for (const item of ['minecraft:torch', 'minecraft:stick', 'minecraft:coal', 'minecraft:charcoal']) {
        if ((fresh.items[item] ?? 0) !== (obs.items[item] ?? 0)) throw new Error('stock_changed: newer state contradicts inventory observation');
      }
      const availability = skillAvailability(this.task.skill, { registry: await this.io.registry(this.config.app), config: this.config, params: this.task.params });
      if (!availability.supported) throw new Error(availability.reason);
      const unsafe = danger(fresh); if (unsafe) throw new Error(unsafe);
      this.state.torchObservation = { seq: current.seq, at: current.at };
    }
    return obs;
  }
  async observeRoute(obs = null) {
    obs ??= await this.observe();
    // The host world read can yield to Stop, presence or movement. Never bind
    // its result to a state whose custody changed while that read was pending.
    const world = await this.io.observeWorld?.(structuredClone(obs));
    const current = await this.observe();
    for (const key of ['owner', 'claim', 'bodyTask']) {
      if (JSON.stringify(current[key]) !== JSON.stringify(obs[key])) throw new Error('custody_changed: observation changed during world read');
    }
    if (JSON.stringify(current.own.pos) !== JSON.stringify(obs.own.pos)) throw new Error('target_changed: position changed during world read');
    Object.assign(current, { world, app: this.config.app, body: this.config.body, expectedOwner: this.config.owner, now: Date.now(), worksites: this.worksites });
    return current;
  }
  async tick() {
    if (this.state.status !== 'running') {
      if (this.state.status === 'outcome_unknown') await this.checkpoint();
      return this.result();
    }
    try {
      if (this.task.skill === 'haul') {
        const { source, destination } = this.task.params;
        // Vanilla double-chest halves share an inventory. Without an inventory
        // identity in the wire receipt, refuse identical/adjacent endpoints.
        if (Math.abs(source.x - destination.x) + Math.abs(source.y - destination.y) + Math.abs(source.z - destination.z) <= 1) throw new Error('verification unavailable: haul endpoints may share one inventory');
        if (!this.config.container) throw new Error('verification unavailable: mc.view_container sensor mapping required');
        capability(await this.app(), 'pull', this.config.container, { body: this.config.body, deadline_s: 10, args: this.task.params.destination });
      }
      if (this.task.skill === 'make-torches' || wave2Requirements[this.task.skill] || homesteadRequirements[this.task.skill]) {
        const availability = skillAvailability(this.task.skill, { registry: await this.io.registry(this.config.app), config: this.config, params: this.task.params });
        if (!availability.supported) throw new Error(availability.reason);
      }
      let obs = await this.observe(); // Always a fresh pull after an act; no buffered pre-act state.
      if (obs.bodyTask !== null) throw new Error('body busy: do not adopt another running action');
      const routeSkill = ['mark-worksite', 'return-route'].includes(this.task.skill);
      if (routeSkill) {
        // Optional trusted host observation seam: canonical mc.state has no world ID.
        // No config/task/model string is accepted as an observed world.
        obs = await this.observeRoute(obs);
      }
      if (this.task.skill === 'make-torches' && obs.owner.player !== this.config.owner) throw new Error('custody_changed: foreign owner');
      const output = this.definition.policy(obs, this.state.mem) || {};
      if (routeSkill && output.worksite && output.done) {
        const next = { ...this.worksites, [output.worksite.key]: output.worksite.value };
        // Bound endpoint memory; replacement marks of the same name do not grow it.
        if (Object.keys(next).length > 128) throw new Error('worksite memory full');
        await this.saveWorksites(next);
        Object.assign(this.worksites, next);
      }
      if (output.failed) { this.state.status = 'failed'; this.state.error = output.failed; }
      else if (output.act) {
        const { op, name, payload } = this.translateAct(output.act);
        const app = await this.app(); // Refresh registration immediately before every mutation.
        capability(app, 'act', name, payload);
        await prepareVerification(this, op, payload);
        // Persist intent BEFORE invoking the side effect. A crash or lost receipt never replays it.
        this.state.status = 'in_flight';
        this.state.intent = { op, name, payload, tag: output.act.tag };
        await this.checkpoint();
        let receipt;
        try {
          // Persistence yields to other owners. Re-read authorization after it,
          // not only before it; a revoked route cannot acquire an act meanwhile.
          if (routeSkill) {
            const current = await this.observeRoute();
            if (current.bodyTask !== null) throw new Error('body busy');
            const guard = this.definition.policy(current, structuredClone(this.state.mem));
            if (guard.failed) throw new Error(guard.failed);
          }
          if (this.task.skill === 'make-torches') {
            const current = await this.observe();
            if (current.bodyTask !== null || current.owner.player !== this.config.owner) throw new Error('custody_changed: body busy or foreign owner');
            const guard = this.definition.policy(current, structuredClone(this.state.mem));
            if (guard.failed) throw new Error(guard.failed);
          }
          capability(await this.app(), 'act', name, payload);
          if (this.task.skill === 'make-torches') this.state.torchObservation.awaitFresh = true;
          const raw = await this.io.act(name, payload, this.config.app);
          receipt = this.validateActReceipt(raw, op, payload);
        } catch (error) {
          this.state.status = 'outcome_unknown';
          this.state.error = `outcome unknown: ${error.message}; inspect body state before any new task`;
          await this.checkpoint();
          return this.result();
        }
        this.state.last = { ...receipt, tag: output.act.tag };
        if (this.task.skill === 'haul' && op === 'mc.store' && receipt.evidence.count) this.state.haulProof.delivered += receipt.evidence.count;
        this.state.status = 'running';
        delete this.state.intent;
      } else if (output.done === true) {
        this.state.evidence = await verifyCompletion(this, obs);
        this.state.status = 'done';
      }
      if (this.state.sequence >= (this.config.maxTicks ?? 6000) && this.state.status === 'running') {
        this.state.status = 'failed'; this.state.error = 'skill exhausted its tick budget';
      }
      await this.checkpoint();
    } catch (error) {
      // A failed checkpoint after dispatch is also uncertain, not permission to retry.
      if (this.state.status === 'in_flight') this.state.status = 'outcome_unknown';
      else if (this.state.status !== 'outcome_unknown') this.state.status = 'failed';
      this.state.error = error.message;
      await this.checkpoint();
    }
    return this.result();
  }
  result() {
    return { done: this.state.status === 'done', ...(this.state.status === 'failed' ? { failed: this.state.error } : {}), status: this.state.status, ...(this.state.evidence ? { evidence: structuredClone(this.state.evidence) } : {}), ...(this.state.status === 'outcome_unknown' ? { unknown: true, error: this.state.error || 'interrupted act: reconcile body before proceeding' } : {}) };
  }
}
