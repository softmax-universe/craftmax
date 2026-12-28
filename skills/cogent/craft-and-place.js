// Standalone opt-in leaf; deliberately absent from library/recall registries.
// Offline host policy, not Paper qualification. One cell, no movement or recipes.
import { MinecraftRunner } from './runner.mjs';
import { T } from './_toolbox.js';
import { contract, validate, validateContract } from './schema.mjs';
import { insideClaim } from './worksites.mjs';
import { normalize, capability } from './adapter.mjs';
const supported = ['dirt', 'cobblestone', 'stone', 'crafting_table',
  ...['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped'].map(s => `${s}_planks`)].map(s => `minecraft:${s}`);
const air = new Set(['minecraft:air', 'minecraft:cave_air']);
const same = (a, b) => ['x', 'y', 'z'].every(k => a?.[k] === b?.[k]);
export const params = {
  type: 'object', additionalProperties: false, required: ['block', 'x', 'y', 'z'],
  properties: { block: { enum: supported }, ...contract('defs.json').$defs.pos.properties },
};
function cell(o, p) {
  const names = new Set((o.observedBlocks || []).filter(b => same(b.pos, p)).map(b => b.name));
  return names.size === 1 ? [...names][0] : null; // unknown/conflicting is never air
}
function context(o, m) {
  validate(o.task.params, params);
  if (o.truncated || !Number.isSafeInteger(o.observedAt) || Math.abs(o.now - o.observedAt) > 5000) throw Error('stale_observation: fresh complete state required');
  const owner = o.owner;
  if (!owner?.online || owner.player !== o.expectedOwner || !owner.stop_epoch || !owner.presence_epoch || o.bodyTask !== null) throw Error('custody_changed: idle owned body required');
  const scope = JSON.stringify([owner.player, owner.stop_epoch, owner.presence_epoch]);
  m.scope ??= scope;
  if (m.scope !== scope) throw Error('custody_changed: Stop or presence changed');
  const p = o.task.params;
  m.target ??= structuredClone(p);
  if (JSON.stringify(m.target) !== JSON.stringify(p)) throw Error('target_changed: immutable task required');
  if (!insideClaim(o.claim, p) || !insideClaim(o.claim, o.own.pos)) throw Error('not_in_claim: current claim required');
  return p;
}
// Reused after the durable pre-dispatch checkpoint, so callbacks cannot grant
// a stale target/stock/custody authorization. Native admission still owns LOS.
function admission(o, m, kind) {
  const p = context(o, m);
  if (!air.has(cell(o, p))) throw Error('unsafe_target: unknown, conflicting or occupied cell');
  const below = { x: p.x, y: p.y - 1, z: p.z };
  if (!insideClaim(o.claim, below) || !supported.includes(cell(o, below))) throw Error('unsupported_target: observed solid claimed support required');
  if (Math.hypot(p.x + .5 - o.own.pos.x, p.y + .5 - o.own.pos.y, p.z + .5 - o.own.pos.z) > 4) throw Error('out_of_reach: no movement permitted');
  if (kind === 'place' && !(o.items[p.block] >= 1)) throw Error('missing_materials: fresh carried output required');
  return p;
}
export function policy(o, m) {
  if (m.failure) return { failed: m.failure };
  try {
    const p = context(o, m);
    if (m.done) return { done: true };
    if (m.action?._tag) {
      const r = T.run(m.action, o, {});
      if (r.running) return r.c;
      if (!r.ok) throw Error(`${r.code}: terminal action refused; no retry`);
      if (o.sequence <= m.sentSequence || o.observedAt < m.sentAt) throw Error('stale_observation: post-action pull required');
      if (m.stage === 'craft') {
        // The runner validates canonical item/count receipts. A receipt alone
        // is not stock: require freshly pulled output before placing once.
        if (!(o.items[p.block] >= 1)) throw Error('missing_materials: craft receipt without carried output');
        m.stage = 'place';
      } else {
        if (cell(o, p) !== p.block) throw Error('unconfirmed_target: fresh target must confirm placement');
        m.done = true;
        return { done: true };
      }
    }
    m.stage ??= o.items[p.block] >= 1 ? 'place' : 'craft';
    admission(o, m, m.stage);
    const spec = m.stage === 'craft' ? { kind: 'craft', item: p.block, count: 1, timeout: 60 }
      : { kind: 'place', ...p, timeout: 60 };
    m.sentSequence = o.sequence; m.sentAt = o.observedAt;
    return T.run(m.action ??= {}, o, spec).c;
  } catch (e) { m.failure = e.message; return { failed: m.failure }; }
}
const definition = Object.freeze({ policy, params });
// Explicit import/constructor is the opt-in. No shared registry or runner edits.
export class CraftAndPlaceRunner extends MinecraftRunner {
  static protocol = 'craftmax-craft-and-place-v1';
  constructor(options) {
    super({ ...options, skillLibrary: { 'craft-and-place': definition } });
    if (this.task.skill !== 'craft-and-place') throw Error('craft-and-place only');
  }
  async observe() {
    const obs = { ...await super.observe(), expectedOwner: this.config.owner, now: Date.now() };
    // Queries yield after mc.state. Re-pull custody before trusting their view.
    const current = await this.readState();
    if (JSON.stringify(current.owner) !== JSON.stringify(obs.owner) || JSON.stringify(current.claim) !== JSON.stringify(obs.claim)
      || !same(current.own.pos, obs.own.pos) || current.bodyTask !== null) throw Error('custody_changed: state changed during queries');
    return obs;
  }
  async readState() {
    const raw = await this.io.pull(this.config.state, { body: this.config.body }, this.config.app);
    validateContract(raw, 'events/mc.state.json');
    return { ...normalize(raw, {}, { ...this.config, task: this.task }), expectedOwner: this.config.owner, now: Date.now() };
  }
  async app() {
    const app = await super.app();
    // Base runner refreshes capabilities after checkpoint. That await can also
    // yield to Stop: close it with a fresh state pull before synchronous send.
    if (this.state?.status === 'in_flight') {
      capability(app, 'pull', this.config.state, { body: this.config.body });
      admission(await this.readState(), structuredClone(this.state.mem), this.state.intent.op.slice(3));
    }
    return app;
  }
  async checkpoint() {
    await super.checkpoint();
    if (this.state.status === 'in_flight') {
      const obs = await this.observe();
      admission(obs, structuredClone(this.state.mem), this.state.intent.op.slice(3));
    }
  }
}
