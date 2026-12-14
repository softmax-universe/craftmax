import { recallPrompt } from './native-recall.mjs';
import { reflexPlanner } from './concierge-handoff.mjs';
import { nativeBodyConnector } from './native-body-connector.mjs';
import { areaBox } from './native-parcels.mjs';
import { randomBytes } from 'node:crypto';
import { ownerCanWork } from './owner-work.mjs';
import { capState } from '../../driver/src/adapter-limits.mjs';
import { playProfile } from '../../connector/play-profile.mjs';
import { CogletHost, fitsCogletRequest } from './coglet-host.mjs';
import { validNativeChat } from './native-chat-text.mjs';
import { guestReceipt } from './native-receipt.mjs';
import { validFsfSurprise } from './fsf-events.mjs';
import { actWithApproach } from './native-approach.mjs';
import { orderBuildBatch } from './native-build-order.mjs';
import { bindFsfBody } from './fsf-body.mjs';
import { ownerEmergencyPause } from './native-owner-pause.mjs';
import { performance } from 'node:perf_hooks';
import { kbSkill, KB_COGLET } from './minecraft-kb.mjs';
import { CoworldMemoryBridge, blueprintSkill } from './coworld-memory.mjs';
import { craftmaxMemoryCatalog } from './coworld-catalog.mjs';
import { groundBodyObservation, goalOutcome, plannerMessages, plannerFailureDetails } from './native-planner-prompt.mjs';
import { processFactory } from './native-factory-skills.mjs';
import { executeMinecraftScript, scriptMetadata } from './minecraft-script.mjs';
export const NATIVE_PRODUCT_SOURCES = Object.freeze({
  user: 'hub:' + 'e'.repeat(64), world: 'surface:' + 'a'.repeat(64),
  planner: 'hub:' + 'd'.repeat(64), body: 'surface:' + 'f'.repeat(64),
});
const baselineOps = ['mc.goto', 'mc.query', 'mc.dig', 'mc.place', 'mc.give', 'mc.stop', 'mc.follow'];
const ops = new Set([...baselineOps, 'mc.fill_area', 'mc.clear_area', 'mc.blueprint']);
const kbOps = new Map([['kb.search', 'kb_search'], ['kb.read', 'kb_read']]);
const planningSkills = ['expand_build_brief', 'compose_site_plan', 'refine_build_details'];
const skills = ['request_capability', 'factory_ticket', 'come', ...Array.from(ops, op => op.slice(3)), ...planningSkills, ...kbOps.values()];
const maxArgsBytes = 4096;
import { drainSteering, holdForSteer, releaseSteerHold } from './steering-hold.mjs';
const id = () => randomBytes(16).toString('hex');
const TELEMETRY_SOURCES = { 'user.request': 'deck', 'user.steer': 'deck', 'host.cancel': 'deck', 'world.observation': 'paper',
  'body.receipt': 'paper', 'model.result': 'model-port', 'face.say': 'product', 'memory.command': 'fast' };
const recoverableGuestError = error => /recovered pending guest events|coglet deadline/.test(error.message);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const observationBytes = 16384; // Matches the Minecraft product guest's wire_json limit.
// Planner responses include escaped observations/receipts; input stays 32 KiB.
const plannerResponseBytes = 1024 * 1024;
const MAX_BATCH = 32;
const MAX_ROUNDS = 64; // Matches the product guest.
// Each round can emit a planner request, thought, Face request and speech,
// plus an action and a working report per step. Reserve the initial planning
// report and the terminal Face/speech/report.
const MAX_TURN_OUTPUTS = MAX_ROUNDS * (2 * MAX_BATCH + 4) + 4;
const STEP_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['skill', 'args_json'],
  properties: { skill: { type: 'string', enum: skills }, args_json: { type: 'string', maxLength: maxArgsBytes } },
};
export const NATIVE_DECISION_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['action', 'disposition'],
  properties: {
    goal_title: { description: 'Clear synthesized goal retaining original quantities and grounded target details; never a raw confirmation.', anyOf: [{ type: 'string', minLength: 1, maxLength: 240 }, { type: 'null' }] },
    thought: { description: 'Brief operational status including receipt-confirmed k/N progress for multi-part requests, without detailed reasoning.', anyOf: [{ type: 'string', minLength: 1, maxLength: 160 }, { type: 'null' }] },
    reply: { description: 'Explicit owner-facing speech, or null for silent steps.', anyOf: [{ type: 'string', maxLength: 1024 }, { type: 'null' }] },
    disposition: { type: 'string', enum: ['done', 'needs_help'] },
    action: { anyOf: [{ type: 'null' }, STEP_SCHEMA] },
    // Bounded sequential batch run by the Fast Loop without a planner call per step.
    build_brief: { description: 'Optional inline advisory build summary; never grants world authority.', anyOf: [{ type: 'string', minLength: 1, maxLength: 2048 }, { type: 'null' }] },
    actions: { description: 'Up to 32 grounded steps run in order; null when using action.',
      anyOf: [{ type: 'null' }, { type: 'array', maxItems: MAX_BATCH, items: STEP_SCHEMA }] },
  },
});
function decisionSchema(advertisedOps, learned = []) {
  const allowed = advertisedOps ?? baselineOps;
  const available = skills.filter(skill => ['request_capability', 'factory_ticket'].includes(skill) || planningSkills.includes(skill) || [...kbOps.values()].includes(skill) || allowed.includes(skill === 'come' ? 'mc.goto' : 'mc.' + skill));
  const schema = structuredClone(NATIVE_DECISION_SCHEMA);
  const [noAction, action] = schema.properties.action.anyOf;
  if (available.length) {
    action.properties.skill.enum = [...available,...learned.map(s => s.id)];
    const physical = [...available.filter(skill => !planningSkills.includes(skill)),...learned.map(s => s.id)];
    if (physical.length) {
      // structuredClone preserves the shared STEP_SCHEMA alias; split it before narrowing.
      schema.properties.actions.anyOf[1].items = structuredClone(action);
      schema.properties.actions.anyOf[1].items.properties.skill.enum = physical;
    }
    else schema.properties.actions = { type: 'null' };
  } else {
    schema.properties.action = noAction;
    delete schema.properties.actions;
  }
  return schema;
}
export { nativeModelPortFromConfig } from './native-model-port.mjs';
// Transport committed native model, skill, receipt and Face messages.
export class NativeProduct {
  constructor({ connector, server, body, owner, modelPort, onOutput = () => {},
    createHost = options => new CogletHost(options), onAction = () => {}, onClose = () => {}, onAdmit = () => {}, onUnavailable = () => {}, needsRecovery = false, brain, parcels, timeline = brain?.timeline, telemetry, registry, requestMemory = brain?.requestMemory, factoryWorker, deckOpen = () => true, ...hostOptions }) {
    if (!connector?.routes || typeof connector.act !== 'function' || typeof server !== 'string' || !server ||
      !/^h_[0-9A-Za-z_-]{1,70}$/.test(body) || !/^p_[0-9A-Za-z_-]{1,70}$/.test(owner) ||
      typeof modelPort?.dispatch !== 'function' || typeof onOutput !== 'function') throw Error('invalid native product configuration');
    Object.assign(this, { connector, server, body, owner, modelPort, onOutput, onAction, onClose, onAdmit, onUnavailable, needsRecovery, brain, parcels, timeline, telemetry, registry, requestMemory, factoryWorker, deckOpen });
    this.fencedConnector = nativeBodyConnector(this);
    this.bodyBinding = bindFsfBody({ body, connector: this.fencedConnector });
    this.skillGuidance = brain?.skillGuidance ?? new Map();
    this.installedRecipes = new Map();
    this.outputs = [];
    this.seq = Date.now() * 1000;
    this.ingressSeq = 0;
    this.pendingSurprises = [];
    this.closed = false;
    this.busy = false;
    this.turnBusy = false;
    this.admitted = new Set(); // missions (owner request correlation ids) this product has admitted
    this.live = false;
    this.epoch = 0;
    this.dispatchAbort = new AbortController();
    this.closeAbort = new AbortController();
    this.maxRequestBytes = hostOptions.maxBytes;
    this.host = createHost({ maxResponseBytes: hostOptions.maxBytes ?? plannerResponseBytes, ...hostOptions, onFailure: error => {
      if (this.closed) return;
      if (error && recoverableGuestError(error)) {
        this.guestFailed = error;
        this.needsRecovery = true;
        this.needsCancel = true;
        this.outputs.length = 0;
        this.onUnavailable();
        return; // Only a confirmed Paper Stop may reset this failed journal.
      }
      // An owner Stop in flight keeps its custody until Paper's receipt settles; teardown follows it.
      if (this.pausing) this.pausing.catch(() => {}).finally(() => { if (!this.closed) this.close(); });
      else this.close();
    }, onOutput: output => {
      if (this.closed || !this.busy || this.outputs.length >= 128) throw Error('native output outside bounded product pump');
      this.outputs.push({ ...structuredClone(output), goal: this.emittingGoal });
    } });
    this.coworldMemory = new CoworldMemoryBridge({ coworld: 'craftmax', source: NATIVE_PRODUCT_SOURCES.user,
      bodyId: body, deliver: async event => {
        const result = await (brain ?? this).memoryEvent('coworld', event.source, event.kind, event.payload, event.correlation_id);
        if (!result?.memory_reply) throw Error('coworld reply absent');
        return result.memory_reply;
      } });
    this.notification = ({ server: from, message }) => {
      if (this.closed || from !== server || message?.params?.body !== body) return;
      const data = message.params.data;
      // Fast Loop: every authenticated tick feeds the advisory timeline, even while the planner is busy.
      // It is read-only memory and never changes custody, so it runs before the fences below.
      if (message.method === 'mc.state' && data?.owner?.player === owner && (!brain || this.current(this.epoch))) {
        brain?.observeProfile(data.memory?.profile);
        try { this.timeline?.observeState(body, data); } catch { /* memory is best effort */ }
        // Coalesce rather than queue every Paper tick while the native host is busy.
        this.memoryState = structuredClone(message.params);
      }
      if (message.method === 'body.appeared') {
        this.presenceRevoked = false;
        this.stoppedEpoch = undefined;
        const route = connector.routes.get(body);
        // Reannouncement can replace the transport generation while retaining
        // the same public owner/body IDs. It never adopts a pending old plan.
        if (this.route && route !== this.route) {
          this.revoke();
          this.lease = undefined; // A retired-route lease cannot authorize replacement-route Stop.
        }
        this.route = route?.server === server && data?.owner?.player === owner ? route : undefined;
        this.advertisedOps = this.route?.capabilities?.ops?.filter(op => ops.has(op));
        this.bodyObservation = this.route ? { kind: data.kind, moves: data.capabilities?.moves } : undefined;
        this.playProfile = this.route ? playProfile(data) : undefined;
        this.live = !!this.route && ownerCanWork(data.owner);
        if (!this.live) {
          this.revoke();
          this.presenceRevoked = !!this.route && data.owner.online === false;
        }
      } else if (message.method === 'body.stopped') {
        const sameRoute = this.route && connector.routes.get(body) === this.route;
        const recoverable = this.live || this.presenceRevoked || this.stoppedEpoch;
        this.revoke();
        if (sameRoute && recoverable && data?.reason === 'owner_stop' &&
          typeof data.stop_epoch === 'string' && data.stop_epoch) {
          this.stoppedEpoch = data.stop_epoch;
          // Retire the old lease and its callbacks even though the route survived.
          this.bodyBinding.close();
          this.bodyBinding = bindFsfBody({ body, connector: this.fencedConnector });
          this.lease = undefined;
        }
      } else if (message.method === 'mc.state' && this.stoppedEpoch) {
        if (!this.closed && connector.routes.get(body) === this.route && data?.owner?.player === owner &&
          ownerCanWork(data.owner) && data.owner.stop_epoch === this.stoppedEpoch) {
          this.stoppedEpoch = undefined;
          this.live = true;
        } else if (data?.owner && data.owner.player !== owner) this.revoke();
      } else if (message.method === 'body.gone' ||
        (message.method === 'mc.state' && data?.owner && (data.owner.player !== owner || !ownerCanWork(data.owner)))) {
        const sameRoute = (this.live || this.presenceRevoked) && connector.routes.get(body) === this.route;
        this.revoke();
        this.presenceRevoked = sameRoute && message.method === 'mc.state' && data.owner.player === owner && data.owner.online === false;
      } else if (message.method === 'mc.state' && data?.owner?.player === owner && ownerCanWork(data.owner) &&
        this.presenceRevoked && !this.closed && connector.routes.get(body) === this.route) {
        // Owner rejoin emits state, not another appearance. Restore only the
        // original authenticated route; the epoch still fences all old work.
        this.live = true;
        this.presenceRevoked = false;
      }
    };
    this.disconnected = ({ server: from, generation }) => {
      if (from === server && generation === this.route?.generation) this.revoke();
    };
    connector.on('notification', this.notification);
    connector.on('transport-closed', this.disconnected);
  }
  revoke() {
    this.parcels?.interrupt(this.body);
    if (!this.brain) this.timeline?.active?.clear();
    this.timeline?.prev?.delete(this.body);
    this.timeline?.gaze?.delete(this.body);
    this.stoppedEpoch = undefined;
    this.observation = undefined;
    this.memoryState = undefined;
    this.committedObservation = undefined;
    this.presenceRevoked = false;
    this.live = false;
    this.epoch++;
    this.releaseSteerHold();
    this.dispatchAbort.abort();
    this.dispatchAbort = new AbortController();
    this.needsCancel = true;
    // Keep same-route custody so recovery can confirm Stop before reacquiring.
    // Replacement-route appearance explicitly retires this lease instead.
    this.scriptAbort?.abort();
    this.abort?.abort();
  }
  current(epoch, stopFence) {
    return (stopFence ? stopFence() : this.deckOpen()) && !this.closed && epoch === this.epoch &&
      this.live && this.connector.routes.get(this.body) === this.route;
  }
  check(epoch, stopFence) {
    if (this.closed || (epoch !== undefined && !this.current(epoch, stopFence))) throw Error('native product custody revoked');
  }
  memoryEvent(...args) { return this.native(...args); }
  async boot({ retained = false } = {}) {
    this.check();
    const result = await this.host.boot();
    this.hasCoworldMemory = result?.coworld === true;
    if (!this.hasCoworldMemory) return result; // Custom hosts must opt in to the coworld transport.
    if (this.brain) {
      if (retained) this.brain.adoptRetainedState();
      this.brain.coworldMemory ??= this.coworldMemory;
      this.coworldMemory = this.brain.coworldMemory;
      return this.brain.memoryReady ??= this.bootMemory();
    }
    return this.bootMemory();
  }
  async bootMemory() {
    const reply = await (this.brain ?? this).memoryEvent('coworld', NATIVE_PRODUCT_SOURCES.user, 'memory.command',
      { method: 'memory.query', coworld: 'craftmax', query: { kind: 'safety' } }, id());
    if (!Number.isSafeInteger(reply?.memory_reply?.revision) || reply.memory_reply.error)
      throw Error('coworld memory unavailable; initialize a new scoped state root');
    this.coworldMemory.restoreSafety(reply.memory_reply.value);
    const records = craftmaxMemoryCatalog(ops);
    await this.coworldMemory.indexSkills(records, { reuse: this.coworldMemory.revision > 0 });
  }
  async flushMemory() {
    if (!this.hasCoworldMemory) return;
    const state = this.memoryState;
    this.memoryState = undefined;
    if (state) await this.coworldMemory.observeState(state);
  }
  lookupPlannerSkills() {
    return this.hasCoworldMemory
      ? this.coworldMemory.lookupSkills(this.activeGoal.slice(0, 1024), this.advertisedOps ?? baselineOps, undefined, { localOnly: true })
      : Promise.resolve({ skills: [] });
  }
  async rememberReceipt(op, args, receipt, trackProgress = true) {
    if (!this.hasCoworldMemory) return;
    // Only adapter receipts can become verified world writes.
    if (receipt?.source === 'adapter')
      await this.coworldMemory.recordReceipt({ id: receipt.id, op, result: receipt.result, body: this.body });
    if (!trackProgress) return;
    const skill = op.slice(3);
    if (receipt?.result?.code === 'stall_detected') await this.coworldMemory.onOutcome(skill, receipt);
    else if (['mc.place', 'mc.dig', 'mc.blueprint', 'mc.fill_area'].includes(op))
      await this.coworldMemory.noteProgress(skill, !!receipt?.result?.evidence?.changed?.length);
    if (op === 'mc.blueprint' && receipt?.source === 'adapter' && receipt.result?.status === 'done') {
      const cells = (receipt.result.evidence?.changed ?? []).filter(c => c.to && c.to !== 'minecraft:air')
        .map(c => ({ x: c.pos.x - args.x, y: c.pos.y - args.y, z: c.pos.z - args.z, block: c.to }));
      if (cells.length) await this.coworldMemory.indexSkills([blueprintSkill('built-' + args.shape + '-' + id(), { cells })]);
    }
  }
  event(source, kind, payload, correlation_id) {
    if (!Number.isSafeInteger(++this.seq)) throw Error('native product identity exhausted');
    return { source, kind, payload, correlation_id, seq: this.seq, logical_time: this.seq };
  }
  // Read-only telemetry never changes custody, ordering or errors.
  tel(method, ...args) { try { this.telemetry?.[method]?.(...args); } catch { /* observability only */ } }
  native(guest, source, kind, payload, correlation, goal = this.activeGoal) {
    const epoch = this.epoch;
    const send = () => {
      if (kind === 'user.steer') this.check(epoch);
      return this.nativeEvent(guest, source, kind, payload, correlation, goal);
    };
    const pending = this.nativeTail ? this.nativeTail.then(send) : send();
    const tail = pending.catch(() => {});
    this.nativeTail = tail;
    tail.then(() => { if (this.nativeTail === tail) this.nativeTail = undefined; });
    return pending;
  }
  async nativeEvent(guest, source, kind, payload, correlation, goal) {
    this.check();
    const started = performance.now(), from = TELEMETRY_SOURCES[kind] ?? 'product';
    const summary = kind === 'user.request' ? payload.intent : kind === 'body.receipt' ? `receipt ${String(payload.action_id).slice(0, 8)}`
      : kind === 'face.say' ? payload.text : kind === 'model.result' ? (payload.error ?? 'planner decision') : kind;
    try {
      this.emittingGoal = goal;
      const epoch = this.epoch;
      const result = guest === 'face' && this.brain
        ? await this.brain.memoryEvent(guest, source, kind, payload, correlation, {
          check: () => this.check(epoch), output: output => {
            if (this.current(epoch) && this.outputs.length < 128)
              this.outputs.push({ ...structuredClone(output), goal });
          },
        })
        : await this.host.event(guest, this.event(source, kind, payload, correlation));
      this.tel('guestEvent', { guest, from, kind, ms: performance.now() - started, correlation_id: correlation, summary });
      return result;
    } catch (error) {
      if (recoverableGuestError(error)) { this.guestFailed = error; this.onUnavailable(); }
      this.tel('guestEvent', { guest, from, kind, ms: performance.now() - started, ok: false, error: error.message, correlation_id: correlation, summary });
      throw error;
    }
  }
  // Factory ticket commands and their retained record. Queued/building never imply completion.
  async factory(ticket, command) {
    const started = performance.now();
    let record;
    try {
      const epoch = this.epoch;
      record = this.brain ? await this.brain.use(host => {
        this.check(epoch);
        return host.command(ticket, command);
      })
        : await this.host.command(ticket, command);
    }
    catch (error) {
      this.tel('guestEvent', { guest:'factory', from:'product', kind:'factory.command', ok:false, error:error.message, correlation_id:ticket });
      throw error;
    }
    this.tel('factoryRecord', ticket, record, performance.now() - started);
    return record;
  }
  // Installed AND advertised by the selected helper's route (same gate as the planner schema).
  hasInstalledSkill(skill) {
    const allowed = this.advertisedOps ?? baselineOps;
    return skills.includes(skill) && allowed.includes(skill === 'come' ? 'mc.goto' : 'mc.' + skill);
  }
  setSkillGuidance(skill, guidance) { this.skillGuidance.set(skill, guidance); }
  guidePrompt(prompt) {
    if (!this.skillGuidance.size) return prompt;
    let document;
    try { document = JSON.parse(prompt); } catch { return prompt; }
    if (!Array.isArray(document?.catalog?.skills)) return prompt;
    for (const skill of document.catalog.skills) {
      const guidance = this.skillGuidance.get(skill.id);
      if (guidance) skill.factory_guidance = guidance;
    }
    return JSON.stringify(document);
  }
  async appendFactoryJournal(id, text) {
    const epoch = this.epoch;
    this.check(epoch);
    let recordHash;
    await this.run(async () => {
      const result = await (this.brain ?? this).memoryEvent('memory', NATIVE_PRODUCT_SOURCES.user, 'memory.command', {
        version: 1,
        command: { op: 'write', expected_revision: null, record: {
          id, text, revision: 1, provenance: { origin: 'local', source_id: NATIVE_PRODUCT_SOURCES.user,
            source_generation: 1, owner_principal: this.owner, scope: 'factory-journal' },
        } },
      }, id, { check: () => this.check(epoch) });
      const journal = result?.committed?.journal;
      if (result?.replayed === false && journal?.status === 'committed') recordHash = journal.record_hash;
    }, epoch);
    return recordHash;
  }
  // FSF observations coalesce while a request runs. They convey data, never
  // authority; the synchronous notification listener above fences custody first.
  async deliver(event) {
    this.check();
    const input = structuredClone(event);
    if (!Number.isSafeInteger(input?.seq) || input.seq <= this.ingressSeq ||
      !/^[a-f0-9]{32}$/.test(input.correlation_id)) throw Error('invalid native product ingress');
    if (input.kind === 'world.observation' && input.source === NATIVE_PRODUCT_SOURCES.world) {
      let wire = input.payload?.state?.wire_json;
      if (typeof wire !== 'string') throw Error('invalid native product observation');
      const message = JSON.parse(wire);
      wire = groundBodyObservation(message, this.bodyObservation);
      if (message?.method !== 'mc.state' || message.params?.body !== this.body)
        return { observation: 'ignored' };
      if (Buffer.byteLength(wire) > observationBytes) {
        // Paper can advertise a larger state frame than the native guest accepts.
        // Keep the envelope, owner and mandatory state. Drop optional samples
        // in adapter priority order and carry the existing truncated marker.
        wire = JSON.stringify(capState(message, observationBytes));
      }
      this.ingressSeq = input.seq;
      this.observation = wire;
      this.tel('observation', this.body, wire);
      if (this.busy || this.turnBusy || this.pausing || this.needsCancel || this.needsRecovery || !this.live) return { observation: 'coalesced' };
      const epoch = this.epoch;
      try { return await this.run(async () => this.flushObservation(input.correlation_id), epoch); }
      catch (error) {
        if (this.closed || epoch === this.epoch) throw error;
        return { observation: 'retired' };
      }
    }
    if (input.kind === 'world.surprise' && input.source === NATIVE_PRODUCT_SOURCES.world) {
      // Data for the next plan, never authority: it cannot start, retry or cancel work.
      if (!validFsfSurprise(input.payload)) throw Error('invalid native product surprise');
      this.ingressSeq = input.seq;
      if (this.pendingSurprises.length >= 8) this.pendingSurprises.shift();
      this.pendingSurprises.push(input.payload);
      if (this.busy || this.turnBusy || this.pausing || this.needsCancel || this.needsRecovery || !this.live) return { surprise: 'coalesced' };
      const epoch = this.epoch;
      try { return await this.run(async () => this.flushObservation(input.correlation_id), epoch); }
      catch (error) {
        if (this.closed || epoch === this.epoch) throw error;
        return { surprise: 'retired' };
      }
    }
    if (input.kind !== 'user.request' || input.source !== NATIVE_PRODUCT_SOURCES.user ||
      typeof input.payload?.intent !== 'string') throw Error('unbound native product ingress');
    if (!validNativeChat(input.payload.intent)) throw Error('invalid native owner chat');
    if (this.turnBusy || this.pausing) throw Error('native product busy');
    this.ingressSeq = input.seq;
    return this.chat(input.payload.intent, { correlation_id: input.correlation_id });
  }
  async flushObservation(correlation, { force = false } = {}) {
    const wire_json = this.observation, epoch = this.epoch;
    // Fixed batch snapshotted before any await: arrivals during the observation or
    // surprise commits wait for the next flush, so owner requests and body
    // receipts are never starved by a sustained stream.
    const batch = this.pendingSurprises.slice(0, 8);
    if (wire_json !== undefined) {
      // Envelope seq/timestamp advance every tick even when the world is unchanged.
      // Keep the latest full wire for the planner, but journal only changed data.
      const data = JSON.parse(wire_json).params.data;
      if (data?.owner?.snapshot) delete data.owner.snapshot.captured_at;
      const canonical = value => Array.isArray(value) ? value.map(canonical)
        : object(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
      const state = JSON.stringify(canonical(data));
      if (!(state === this.committedObservation && (wire_json === this.committedWire ||
        performance.now() - this.observationCommittedAt < 2000))) {
        await this.native('product', NATIVE_PRODUCT_SOURCES.world, 'world.observation', { wire_json }, correlation);
        if (this.current(epoch)) { this.committedObservation = state; this.committedWire = wire_json; this.observationCommittedAt = performance.now(); }
      }
    }
    for (const surprise of batch) {
      // Each surprise is consumed before its commit: an uncertain delivery is never replayed.
      const at = this.pendingSurprises.indexOf(surprise);
      if (at < 0 || !this.current(epoch)) continue;
      this.pendingSurprises.splice(at, 1);
      await this.native('product', NATIVE_PRODUCT_SOURCES.world, 'world.surprise', surprise, correlation);
    }
  }
  async commitReceipt(epoch, action_id, correlation, outcome_json, observationCorrelation = correlation) {
    await this.flushObservation(observationCorrelation);
    // A steer can start during persistence or observation. Commit it before
    // this real receipt lets the guest advance its flight.
    while (this.steeringFlush || this.steering?.length) await this.flushSteering(epoch);
    this.check(epoch);
    await this.native('product', NATIVE_PRODUCT_SOURCES.body, 'body.receipt', { action_id, outcome_json }, correlation);
  }
  async cancelGuest() {
    await this.native('product', NATIVE_PRODUCT_SOURCES.user, 'host.cancel', {}, id());
    this.tel('cancelGoal', this.body);
    this.committedObservation = undefined;
    this.pendingSurprises.length = 0;
  }
  async confirmGuestCancellation(epoch, stopFence) {
    this.check(epoch, stopFence);
    try {
      if (this.guestFailed) throw this.guestFailed;
      await this.run(() => this.cancelGuest(), epoch, stopFence);
    } catch (error) {
      if (!recoverableGuestError(error) || !this.host.resetProduct) throw error;
      // Caller has already confirmed adapter Stop. Discard the old session,
      // never replay its pending event, model request or effects.
      this.check(epoch, stopFence);
      await this.host.resetProduct(() => this.check(epoch, stopFence));
      this.check(epoch, stopFence);
      this.outputs.length = 0;
      this.pendingSurprises.length = 0;
      this.tel('cancelGoal', this.body);
      this.committedObservation = undefined;
    }
    this.check(epoch, stopFence);
    this.needsCancel = false;
    this.needsRecovery = false;
    this.guestFailed = undefined;
  }
  async run(start, epoch, stopFence) {
    if (this.busy) throw Error('native product busy');
    this.busy = true;
    let settled;
    this.idle = new Promise(resolve => { settled = resolve; });
    try {
      await start();
      this.check(epoch, stopFence);
      // A committed cancellation may emit a report. Drain only the cancellation itself.
      if (stopFence && !this.deckOpen()) this.outputs.length = 0;
      let steps = 0;
      while (this.outputs.length || this.steerPending) {
        await this.steerPending;
        this.check(epoch);
        if (!this.outputs.length) break;
        if (++steps > MAX_TURN_OUTPUTS) throw Error('native product step bound exceeded');
        const output = this.outputs.shift();
        if (output.goal !== this.activeGoal && output.type !== 'minecraft.act') continue;
        if (output.type === 'llm.complete') {
          if (output.guest !== 'product') throw Error('unbound native planner');
          const request = output.request;
          if (request.model !== 'minecraft-planner' || typeof request.input?.prompt !== 'string') throw Error('invalid native planner request');
          const guided = this.guidePrompt(request.input.prompt);
          const pendingRecall = this.plannerRecall;
          this.plannerRecall = undefined;
          if (!pendingRecall) await this.flushMemory();
          const recall = await (pendingRecall ?? this.lookupPlannerSkills());
          // Stop can revoke custody while advisory memory is awaiting I/O.
          this.check(epoch);
          const schema = decisionSchema((this.advertisedOps ?? baselineOps).filter(op => !this.coworldMemory.setAside.some(a => a.skill_id === op.slice(3))), this.requestMemory?.snapshot().skills);
          if (output.goal !== this.activeGoal) continue;
          const recalled = this.recallPrompt(guided);
          const messages = plannerMessages(recalled, schema, recall.skills, this.conciergeRoutes, this.conciergeReply?.());
          const { prompt } = messages;
          const abort = this.abort = new AbortController();
          const modelGoal = this.activeGoal;
          const modelStarted = performance.now();
          if (!this.preflightRecorded) { this.preflightRecorded = true; this.onAction('turn.stage',{id:this.turnCorrelation,preflight_ms:modelStarted-this.turnStarted}); }
          this.tel('plannerRequest', this.body, plannerMessages(recalled, schema, recall.skills).prompt);
          const cancelled = new Promise((_, reject) => abort.signal.addEventListener('abort',
            () => reject(Error('native product custody revoked')), { once: true }));
          let reply;
          try {
            reply = await Promise.race([cancelled, (this.reflexDispatch ?? this.modelPort.dispatch.bind(this.modelPort))({ kind: 'llm.complete', correlation_id: request.id,
              payload: { purpose: 'native-minecraft-plan', ...messages, schema } }, { signal: abort.signal, onMetrics: metrics => this.onAction('turn.stage',{id:this.turnCorrelation,...metrics}) })]);
          } catch (error) {
            if (this.current(epoch) && modelGoal !== this.activeGoal && !this.pausing) continue;
            throw error;
          }
          this.check(epoch);
          if (this.abort === abort) this.abort = undefined;
          const modelMs = performance.now() - modelStarted;
          this.onAction('turn.stage',{id:this.turnCorrelation,llm_total_ms:modelMs});
          this.tel('modelUsage', this.body, this.modelPort.usageTotals?.());
          if (reply?.kind !== 'llm.reply' || reply.correlation_id !== request.id) throw Error('unmatched native model completion');
          await this.flushObservation(request.correlation_id);
          this.check(epoch);
          const source = NATIVE_PRODUCT_SOURCES.planner, kind = 'model.result';
          const correlation_id = request.correlation_id;
          const payload = { request_id: request.id };
          if (!reply.payload?.error) {
            const decision_json = JSON.stringify(orderBuildBatch(reply.payload?.reply ?? null, {
              position: this.observation && JSON.parse(this.observation).params?.data?.pos, playProfile: this.playProfile }));
            const seq = Number.MAX_SAFE_INTEGER; // Reserve both event counters at their widest.
            const event = { source, kind, payload: { ...payload, decision_json }, correlation_id, seq, logical_time: seq };
            if (fitsCogletRequest({ op: 'event', guest: 'product', event }, this.maxRequestBytes))
              payload.decision_json = decision_json;
          }
          if (!payload.decision_json) {
            payload.error = reply.payload?.error ? 'Planner did not return a usable decision' : 'Model decision exceeded native event size';
            payload.retryable = reply.payload?.error?.retryable !== false && !reply.payload?.error?.retries_exhausted;
          }
          this.tel('hop', 'slow', 'model-port', 'llm.complete', 'planner completion', { ms: modelMs,
            correlation_id, ok: !payload.error, error: payload.error
              ? plannerFailureDetails(reply.payload?.error, payload.retryable) : undefined });
          const selection = reply.payload?.reply?.action?.skill;
          if (payload.decision_json && typeof selection === 'string' && skills.includes(selection))
            this.onAction('skill.recall', {body:this.body,skill:selection,source:'native planner',status:'proposed (not retrieval proof)',message_id:correlation_id});
          this.check(epoch);
          await this.flushSteering(epoch);
          await this.native('product', source, kind, payload, correlation_id);
          if (payload.decision_json) this.tel('planned', this.body, payload.decision_json, modelMs);
        } else if (output.type === 'factory.request') {
          if (output.guest !== 'product') throw Error('unbound Factory request');
          const details = JSON.parse(output.action.args?.args_json);
          const keys = ['title','requested_capability','user_intent','why_missing','target_coglet'];
          if (!object(details) || Object.keys(details).length !== keys.length ||
            keys.some(k => typeof details[k] !== 'string' || !details[k].trim() || Buffer.byteLength(details[k]) > 512) ||
            !['product','memory/skills'].includes(details.target_coglet)) throw Error('invalid capability ticket');
          const ticket = output.action.id, correlation = output.action.correlation_id;
          const record = await this.factory(ticket, { op: 'submit', request: {
            target: 'coglet:' + '9'.repeat(64), base: this.host.productBase,
            goal: JSON.stringify(details), expires_at: this.seq + 86_400_000_000 } });
          this.requestMemory?.update(correlation,'waiting_for_factory',{factory_ticket_id:ticket,requested_capability:details.requested_capability});
          this.onAction('factory.ticket', {body:this.body,ticket,details,record,message_id:correlation});
          await this.commitReceipt(epoch, ticket, correlation, JSON.stringify({source:'factory',result:{status:'done',
            evidence:{ticket_id:ticket,state:record.state,requested_capability:details.requested_capability}}}), this.turnCorrelation);
        } else if (output.type === 'minecraft.act') {
          if (output.guest !== 'product' || !(ops.has(output.action.args?.op) || kbOps.has(output.action.args?.op) || output.action.args?.op === 'learned.script') ||
            typeof output.action.args.args_json !== 'string' ||
            Buffer.byteLength(output.action.args.args_json) > maxArgsBytes) throw Error('unbound native Minecraft action');
          this.check(epoch);
          // An owner steer is being triaged by Fast: never start another obsolete op of this batch meanwhile.
          while (this.steerHold) { await this.steerHold.promise; this.check(epoch); }
          if (output.goal !== this.activeGoal) {
            await this.flushSteering(epoch);
            await this.flushObservation(this.turnCorrelation);
            await this.native('product', NATIVE_PRODUCT_SOURCES.body, 'body.not_dispatched',
              { action_id: output.action.id }, output.action.correlation_id);
            continue;
          }
          const { op, args_json } = output.action.args;
          const args = JSON.parse(args_json);
          if (!object(args)) throw Error('invalid native action arguments');
          if (op === 'mc.follow' && (
            !Number.isInteger(args.seconds) || args.seconds < 1 || args.seconds > 60)) {
            throw Error('invalid native follow arguments');
          }
          if (op === 'mc.follow') args.seconds = Math.min(args.seconds, 5); // Bounded even for legacy guest output.
          if (kbOps.has(op)) {
            // Host-local, read-only memory/minecraft lookup. It never acquires the body lease or reaches Paper.
            const outcome = kbSkill(kbOps.get(op), args);
            this.tel('actionResult', this.body, { id: output.action.id, op, receipt: outcome, ms: 0 });
            // Not an episodic timeline action: the world did not change.
            this.onAction('action.result', { id: output.action.id, op, args, body: this.body,
              message_id: output.action.correlation_id, receipt: outcome, direction: KB_COGLET });
            await this.commitReceipt(epoch, output.action.id, output.action.correlation_id, guestReceipt(outcome));
            continue;
          }
          if (this.needsRecovery) {
            await this.native('product', NATIVE_PRODUCT_SOURCES.body, 'body.receipt', {
              action_id: output.action.id, outcome_json: guestReceipt({ source: 'local', result: { status: 'cancelled', code: 'awaiting_recovery' } }),
            }, output.action.correlation_id);
            continue;
          }
          if (op === 'learned.script') {
            try {
              await executeMinecraftScript.call(this,args,epoch);
              await this.commitReceipt(epoch,output.action.id,output.action.correlation_id,guestReceipt({source:'local',result:{status:'uncertain',code:'script_finished_requires_verification'}}));
            } catch (error) {
              this.check(epoch);
              await this.steerStop; this.steerStop = undefined;
              await this.flushSteering(epoch);
              await this.commitReceipt(epoch,output.action.id,output.action.correlation_id,guestReceipt({source:'local',result:{status:'cancelled',code:'script_retired',note:error.message}}));
            }
            continue;
          }
          if (this.coworldMemory.setAside.some(a => a.skill_id === op.slice(3)))
            throw Error('native skill set aside: ' + op);
          const parallel = this.teamWork && areaBox(op, args) && this.parcels?.run(
            this, output.action, op, args, output.action.args.parcels ?? [], epoch);
          if (parallel) {
            const outcome = await parallel;
            this.check(epoch);
            await this.flushSteering(epoch);
            await this.commitReceipt(epoch, output.action.id, output.action.correlation_id, guestReceipt(outcome));
            continue;
          }
          this.lease ??= this.bodyBinding.acquire('slow');
          this.observeAction('action.start', { id: output.action.id, op, args });
          this.onAction('action.start', { id: output.action.id, op, args, body: this.body,
            message_id: output.action.correlation_id, status: 'running', direction: '-> Minecraft' });
          this.tel('actionStart', this.body, { id: output.action.id, op, args });
          this.check(epoch);
          const deadline_s = op === 'mc.follow' ? Math.max(10, args.seconds) : 10;
          const actStarted = performance.now();
          this.activeOp = op;
          const goal = this.activeGoal;
          let outcome;
          const signal = this.closeAbort.signal;
          let abandonReceipt;
          const retired = new Promise((_, reject) => {
            abandonReceipt = () => reject(Error('native product custody revoked'));
            signal.addEventListener('abort', abandonReceipt, { once: true });
          });
          try {
            // Retire pending receipts before a successor reconciles with Paper Stop.
            const act = (o, a, d) => this.bodyBinding.act(this.lease, o, a, { deadline_s: d });
            outcome = await Promise.race([retired,
              (async () => actWithApproach({ act, op, args, deadline_s, playProfile: this.playProfile, shouldContinue: () => goal === this.activeGoal,
                onStep: info => this.tel('hop', 'fast', 'paper', 'mc.goto', info.note, info) }))()]);
          } catch (error) {
            if (!error.steeringNotDispatched) throw error;
            this.check(epoch);
            await this.flushSteering(epoch);
            await this.flushObservation(this.turnCorrelation);
            await this.native('product', NATIVE_PRODUCT_SOURCES.body, 'body.not_dispatched',
              { action_id: output.action.id }, output.action.correlation_id);
            this.activeOp = undefined;
            continue;
          } finally {
            signal.removeEventListener('abort', abandonReceipt);
            this.timeline?.active?.delete(output.action.id);
          }
          await this.steerStop;
          this.steerStop = undefined;
          this.activeOp = undefined;
          await this.flushSteering(epoch);
          this.onAction('turn.stage',{id:this.turnCorrelation,adapter_ms:performance.now()-actStarted});
          this.tel('actionResult', this.body, { id: output.action.id, op, receipt: outcome, ms: performance.now() - actStarted });
          this.check(epoch);
          await this.rememberReceipt(op, args, outcome);
          this.observeAction('action.result', { id: output.action.id, op, args, receipt: outcome });
          this.observeBuild({ op, args, receipt: outcome, turn: output.action.correlation_id });
          this.onAction('action.result', { id: output.action.id, op, args, body: this.body,
            message_id: output.action.correlation_id, receipt: outcome, direction: '<- Minecraft' });
          this.check(epoch);
          await this.commitReceipt(epoch, output.action.id, output.action.correlation_id, guestReceipt(outcome));
        } else if (output.type === 'face.say') {
          if (output.guest !== 'product') throw Error('unbound native Face request');
          const queued = this.outputs.length;
          await this.native('face', NATIVE_PRODUCT_SOURCES.user, 'face.say', output.action.args, output.action.correlation_id);
          // Face is a committed child effect of this FIFO entry. Publish its
          // speech before later actions or model completions can overtake it.
          this.outputs.unshift(...this.outputs.splice(queued));
        } else if (output.type === 'speech.speak_chunk') {
          if (output.guest !== 'face') throw Error('uncommitted product speech');
          await this.onOutput(structuredClone(output));
        } else if (['product.report', 'product.thought'].includes(output.type) && output.guest === 'product') {
          const projected = await this.onOutput(structuredClone(output));
          if (output.type === 'product.report') {
            const corr = output.action.correlation_id, status = projected?.action?.args?.status ?? output.action.args.status;
            if (corr === this.turnCorrelation) this.turnOutcome = goalOutcome(status) ?? this.turnOutcome;
            const previous = this.requestMemory?.snapshot().requests.find(r => r.id === corr);
            if (status === 'cancelled') this.requestMemory?.update(corr,'cancelled');
            else if (['failed','refused','uncertain','bounded'].includes(status)) this.requestMemory?.update(corr,'failed');
            else if (status === 'answered' && previous?.status === 'active') this.requestMemory?.update(corr,'completed');
          }
          if (output.type === 'product.thought') this.tel('acceptedGoal', this.body, output.action?.args, output.action?.correlation_id);
        } else throw Error('unbound native product effect');
      }
      return this.trace();
    } catch (error) {
      // Deck cleanup will close the host after clearing its HUD.
      if (!this.deckOpen()) {
        this.outputs.length = 0;
        throw error;
      }
      // Explicit local Stop retires this pump, not its durable host. host.cancel
      // clears the guest job before a new request can be admitted.
      if (this.pausing && !this.closed && epoch !== undefined && epoch !== this.epoch) {
        this.outputs.length = 0;
        throw error;
      }
      // A transport/owner epoch change retires only this turn. Keep the healthy
      // journal owner open; a later explicitly admitted request first commits
      // host.cancel, never resumes or replays the interrupted model/effects.
      if (!this.closed && epoch !== undefined && epoch !== this.epoch) {
        this.outputs.length = 0;
        this.needsCancel = true;
        throw error;
      }
      if (!this.closed && recoverableGuestError(error)) {
        this.guestFailed = error;
        this.outputs.length = 0;
        this.needsRecovery = true;
        this.needsCancel = true;
        throw error;
      }
      // There is no uncertain retry/reopen. The launcher may explicitly stop the
      // body using its control plane; never convert this error into completion.
      this.close();
      throw error;
    } finally { this.busy = false; settled(); }
  }
  recordChat(text) { try { return this.timeline?.observeChat('owner', text)?.id; } catch { return undefined; } }
  observeAction(type, value) {
    try { this.timeline?.observeAction(type, value); } catch { /* memory is best effort */ }
  }
  // memory/world: completed build ops are recorded by the host from adapter receipts, not by the model.
  observeBuild({ op, args, receipt, turn }) {
    try { this.registry?.observe({ op, args, receipt, body: this.body, turn }); } catch { /* memory is best effort */ }
  }
  recallPrompt(prompt) { return recallPrompt.call(this, prompt); }
  async chat(text, { correlation_id = id(), ownerSnapshotJson, memoryContextJson, concierge_reply, reflex, concierge_route, shownReply, teamWork = false } = {}) {
    this.check();
    if (this.turnBusy || this.pausing || this.needsRecovery) throw Error('native product busy or awaiting recovery Stop');
    if (!validNativeChat(text) ||
      !/^[a-f0-9]{32}$/.test(correlation_id)) throw Error('invalid native owner chat');
    // Reserve the turn before waiting for an observation commit. Stop still
    // waits only for the current guest pump and can fence this queued turn.
    this.turnBusy = true;
    this.teamWork = teamWork && this.parcels?.hasWorkers(this);
    // Only a mission the owner's request admitted may ever be displayed (bounded; oldest forgotten).
    this.admitted.add(correlation_id);
    this.onAdmit(correlation_id);
    if (this.admitted.size > 32) this.admitted.delete(this.admitted.values().next().value);
    this.turnCorrelation = correlation_id;
    this.brain?.turns.add(correlation_id);
    this.activeGoal = text; this.conciergeReply = shownReply; this.conciergeRoutes = concierge_route ? [concierge_route] : [];
    this.reflexDispatch = ['follow', 'come'].includes(reflex) ? reflexPlanner(reflex, this.modelPort.dispatch.bind(this.modelPort)) : undefined;
    this.steering = [];
    this.requestCommitted = false;
    this.turnOutcome = undefined;
    let epoch = this.epoch, outcome = 'interrupted';
    try {
      // Recorded now so a later turn remembers it; this turn's own prompt omits it (see recallPrompt).
      this.currentChat = this.recordChat(text);
      this.requestMemory?.start(correlation_id,text);
      if (this.busy) await this.idle;
      this.turnStarted = performance.now(); this.preflightRecorded = false;
      this.check(epoch);
      if (this.needsRecovery || this.guestFailed) throw Error('native product awaiting recovery Stop');
      if (this.needsCancel && this.lease) {
        const recovery = this.recoveryStop = { cancelled: false };
        try {
          const stopped = await this.pause();
          if (recovery.cancelled) throw Error('Native recovery chat cancelled by Stop');
          if (!stopped.paused) throw Error('native recovery Stop unconfirmed');
        } finally { this.recoveryStop = undefined; }
        epoch = this.epoch;
      }
      this.check(epoch);
      const result = await this.run(async () => {
        if (this.needsCancel) {
          await this.cancelGuest();
          this.check(epoch);
          this.needsCancel = false;
        }
        if (this.brain) for (const { ticket_id, status, ...recipe } of this.requestMemory.snapshot().skills) {
          if (status !== 'ready') continue;
          const recipe_json = JSON.stringify(recipe.kind === 'script' ? scriptMetadata(recipe) : recipe);
          if (this.installedRecipes.get(recipe.id) === recipe_json) continue;
          this.check(epoch);
          await this.native('product', NATIVE_PRODUCT_SOURCES.user, 'factory.patch', { recipe_json }, id());
          this.installedRecipes.set(recipe.id, recipe_json);
        }
        await this.flushMemory();
        await this.flushObservation(correlation_id, { force: true });
        this.check(epoch);
        this.tel('goal', this.body, text, correlation_id);
        const advertised_ops = this.advertisedOps;
        const payload = { intent: text, ...(this.teamWork && { parcel_workers: true }), ...(concierge_reply && { concierge_reply }), play_profile: this.playProfile, ...(advertised_ops && { advertised_ops }),
          ...(ownerSnapshotJson !== undefined && { owner_snapshot_json: ownerSnapshotJson }) };
        if (memoryContextJson !== undefined && Buffer.byteLength(memoryContextJson) <= 16384) {
          const seq = Number.MAX_SAFE_INTEGER;
          const event = { source: NATIVE_PRODUCT_SOURCES.user, kind: 'user.request',
            payload: { ...payload, memory_context_json: memoryContextJson },
            correlation_id, seq, logical_time: seq };
          // Advisory recall is optional; never let escaped memory overflow the host frame.
          if (fitsCogletRequest({ op: 'event', guest: 'product', event }, this.maxRequestBytes))
            payload.memory_context_json = memoryContextJson;
        }
        const admission = this.native('product', NATIVE_PRODUCT_SOURCES.user, 'user.request', payload, correlation_id);
        // Advisory local-index lookup overlaps admission without adding a second
        // event to the serialized guest journal. It grants no action authority.
        this.plannerRecall = this.lookupPlannerSkills();
        this.plannerRecall.catch(() => {}); // cancellation may abandon this turn
        await admission;
        this.requestCommitted = true;
        await this.flushSteering(epoch);
      }, epoch);
      this.check(epoch);
      if (this.requestMemory?.snapshot().requests.some(r => r.status === 'waiting_for_factory' && (r.id === correlation_id || !this.brain?.turns.has(r.id))))
        await this.processFactory(epoch);
      outcome = this.turnOutcome ?? 'paused';
      return result;
    } catch (error) {
      outcome = this.current(epoch) ? 'failed' : 'aborted';
      const request = this.requestMemory?.snapshot().requests.find(r => r.id === correlation_id);
      if (request?.status === 'active') this.requestMemory.update(correlation_id, this.current(epoch) ? 'failed' : 'cancelled');
      throw error;
    } finally {
      this.plannerRecall = undefined;
      this.reflexDispatch = undefined;
      this.turnBusy = false;
      this.brain?.turns.delete(correlation_id);
      this.requestCommitted = false;
      this.releaseSteerHold();
      this.conciergeReply = undefined;
      this.steering = [];
      this.steerPending = undefined;
      this.tel('turnEnded', this.body, correlation_id, outcome);
    }
  }
  processFactory(epoch) {
    const work = () => processFactory.call(this, epoch, NATIVE_PRODUCT_SOURCES.user);
    return this.brain ? this.brain.processFactory(work) : work();
  }
  holdForSteer(maxMs) { return holdForSteer.call(this, maxMs); }
  releaseSteerHold(hold) { return releaseSteerHold.call(this, hold); }
  steer(text, { ownerSnapshotJson, concierge_reply, concierge_route, shownReply, supersede = false } = {}) {
    this.check(this.epoch);
    if (!this.turnBusy || this.pausing || this.needsRecovery || !validNativeChat(text))
      throw Error('native product unavailable for steering');
    if (!supersede && (this.steering.length >= 4 || Buffer.byteLength(this.activeGoal + text) > 16000))
      throw Error('Too many owner steering messages');
    const epoch = this.epoch; this.reflexDispatch = undefined; // Steering revokes the single-op shortcut.
    this.activeGoal = supersede ? text : `${this.activeGoal}\nOwner adjustment: ${text}`;
    if (concierge_route) this.conciergeRoutes = [...(supersede ? [] : this.conciergeRoutes ?? []), concierge_route].slice(-5);
    this.scriptAbort?.abort();
    this.abort?.abort();
    this.releaseSteerHold(); // activeGoal changed: held ops are now obsolete and drop as not_dispatched
    this.recordChat(text);
    this.tel('goal', this.body, this.activeGoal, this.turnCorrelation);
    if (supersede) this.steering = []; // Discard older pending goals.
    const goal = this.activeGoal, reply = () => shownReply?.() ?? concierge_reply;
    this.conciergeReply = reply;
    this.steering.push({ goal, reply, payload: { text, supersede, ...(ownerSnapshotJson !== undefined && { owner_snapshot_json: ownerSnapshotJson }) } });
    // The host is idle while a model/adapter request runs. Serialize only guest
    // commits, not the entire turn, so the remaining batch is dropped now.
    const pending = this.requestCommitted ? this.flushSteering(epoch) : Promise.resolve();
    const previous = this.steerPending;
    const committing = Promise.all([previous, pending]);
    this.steerPending = committing;
    committing.finally(() => { if (this.steerPending === committing) this.steerPending = undefined; }).catch(() => {});
    if (this.activeOp === 'mc.follow') {
      const binding = this.bodyBinding, lease = this.lease;
      this.steerStop ??= binding.pause(lease).then(result => {
        this.check(epoch);
        if (!result.paused) throw Error('steering Stop unconfirmed');
        if (this.bodyBinding === binding && this.lease === lease) this.lease = undefined;
      });
    }
    return Promise.all([committing, this.steerStop]).then(() => this.check(epoch)).catch(error => {
      if (this.current(epoch)) { this.needsRecovery = true; this.abort?.abort(); }
      throw error;
    });
  }
  flushSteering(epoch) {
    if (this.steeringFlush) return this.steeringFlush;
    const pending = Promise.resolve().then(() => this.drainSteering(epoch));
    this.steeringFlush = pending;
    pending.finally(() => { if (this.steeringFlush === pending) this.steeringFlush = undefined; }).catch(() => {});
    return pending;
  }
  async drainSteering(epoch) { return drainSteering.call(this, epoch, NATIVE_PRODUCT_SOURCES.user); }
  pause(authority, { explicit = false } = {}) {
    // Revocation/abort is synchronous, before a pending model can publish. Stop
    // is a separate safety transport and only its exact adapter receipt confirms.
    if (explicit && this.recoveryStop) this.recoveryStop.cancelled = true;
    if (this.pausing) {
      if (!explicit || this.pauseStopEpoch === undefined) return this.pausing;
      return ownerEmergencyPause(this, authority);
    }
    const route = authority?.route ?? this.route;
    const stopArgs = authority?.stopEpoch === undefined ? {} : { owner_stop_epoch: authority.stopEpoch };
    const permitted = authority?.admit ?? (() => this.live && this.route === route);
    if (!route || this.connector.routes.get(this.body) !== route || !permitted()) throw Error('native Stop custody revoked');
    const pinned = () => this.connector.routes.get(this.body) === route && permitted();
    this.pauseStopEpoch = authority?.stopEpoch;
    this.stopFence = pinned;
    if (this.closed) {
      // A failed guest cannot resume, but operator Stop must still reach Paper.
      // Reuse FSF's existing receipt and route fencing, not a second stop path.
      if (!authority) throw Error('closed native Stop requires fresh owner authority');
      const binding = this.stopBinding = bindFsfBody({ connector: this.fencedConnector, body: this.body });
      const lease = binding.acquire('slow');
      this.pausing = Promise.resolve().then(() => binding.pause(lease, stopArgs)).then(result => {
        if (result.paused && pinned()) {
          this.parcels?.recovered(this.body);
          authority.onConfirmed?.();
        }
        return result;
      })
        .finally(() => { binding.close(); this.stopBinding = undefined; this.pausing = undefined; this.stopFence = undefined; });
      return this.pausing;
    }
    this.check();
    const idle = this.idle;
    const binding = this.bodyBinding;
    this.lease ??= binding.acquire('slow');
    const lease = this.lease;
    this.epoch++;
    this.releaseSteerHold();
    this.dispatchAbort.abort();
    this.dispatchAbort = new AbortController();
    this.scriptAbort?.abort();
    this.abort?.abort();
    const epoch = this.epoch;
    const stopFence = this.stopFence = () => epoch === this.epoch && pinned();
    const operation = async () => {
      // Stop also covers direct-control work, before any wait for native I/O.
      if (binding !== this.bodyBinding) return { paused: false, superseded: true };
      const result = await binding.pause(lease, stopArgs);
      // In-game Stop retires the binding even if matching state has already
      // restored the route. Its successor still needs to commit cancellation.
      if (binding !== this.bodyBinding) return { ...result, paused: false, superseded: true };
      if (!result.paused) {
        if (stopFence() && result.outcome.source === 'adapter' && result.outcome.result?.status === 'rejected') {
          // Retire the old lease and keep the mission visible. Only a fresh
          // confirmed Stop can reconcile the guest before more work.
          binding.close();
          this.bodyBinding = bindFsfBody({ body: this.body, connector: this.fencedConnector });
          this.lease = undefined;
          this.needsRecovery = true;
          this.needsCancel = true;
        } else if (this.deckOpen()) this.close(); // During drain, Deck owns host teardown.
        return result;
      }
      this.lease = undefined;
      if (stopFence()) {
        this.parcels?.recovered(this.body);
        authority?.onConfirmed?.();
      }
      await idle;
      // Only this cancellation can finish during Deck drain. Its outputs still use the normal fence.
      await this.confirmGuestCancellation(epoch, stopFence);
      return result;
    };
    this.pausing = Promise.resolve().then(operation).finally(() => {
      if (!this.ownerPausing) { this.pausing = undefined; this.stopFence = undefined; }
    });
    return this.pausing;
  }
  trace() { return [...this.host.trace(), ...(this.brain?.host?.trace?.() ?? [])]; }
  close() {
    if (this.closed) {
      this.stopBinding?.close();
      return this.pausing ? Promise.all([this.closing, this.pausing.catch(() => {})]) : this.closing;
    }
    this.revoke(); this.closed = true; this.outputs.length = 0;
    this.closeAbort.abort();
    try { if (!this.brain) this.timeline?.close(); } catch { /* advisory persistence must not prevent teardown */ }
    this.connector.off('notification', this.notification);
    this.connector.off('transport-closed', this.disconnected);
    this.bodyBinding.close();
    this.closing = Promise.all([this.host.close(), this.idle, this.pausing?.catch(() => {})]);
    this.onClose();
    return this.closing;
  }
}
