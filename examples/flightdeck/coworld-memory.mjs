// Trusted-local bridge from CraftMax spatial state, adapter receipts, skills and
// CB-1..CB-3 blueprints to Coglet's coworld-scoped World-Memory / Skill-Memory
// guest (`coglets/memory`, feature `coworld`, FSF-2/FSF-5).
//
// It only builds and sequences `memory.command` events. It confers no authority:
// callers must feed it host-authenticated Connector mc.state/receipts, and
// `deliver` must be the trusted-local runner path (the guest is an
// unauthenticated component; labels, sender strings and prior writes are not
// permission). Replies are the guest's terminal inbox replies: {revision, value?, error?}.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fitsCogletRequest } from './coglet-host.mjs';
import { skills, loadPhraseIndex } from '../../skills/cogent/library.mjs';
import { skillRequirements } from '../../skills/cogent/capabilities.mjs';

// Mirrors of the guest's hard limits (coglets/memory/src/coworld).
export const LIMITS = Object.freeze({ worldVoxels: 8192, diffVoxels: 2048, maxSkills: 128, topK: 8,
  // Keep one representative placement per receipt. The guest ABI commits each
  // attribution separately; bulk edits must not add a per-voxel replay loop to
  // the Fast path. All changed voxels still enter the verified occupancy diff.
  agentBlocks: 256, perReceiptAttribution: 1, skillBytes: 48 * 1024, writeBytes: 64 * 1024,
  chunkVoxels: 256, blueprintVoxels: 2048, palette: 128 });
const MAX_STATE_CELLS = 4096 * 2;
const LABEL = /^[A-Za-z0-9._:/-]{1,128}$/;
const RESOURCE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const HEX32 = /^[0-9a-f]{32}$/;
const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
const COORD = 30_000_000;
const PLACING = new Set(['mc.place', 'mc.blueprint', 'mc.fill_area']);
// Adapter refusals describe a site/reach problem, not a broken reusable skill.
const CORE_BUILD_SKILLS = new Set(['place', 'dig', 'fill_area', 'clear_area', 'blueprint']);
const key = p => `${p.x},${p.y},${p.z}`;
const validPos = p => p !== null && typeof p === 'object' && ['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]) && Math.abs(p[k]) <= COORD);
const blockOf = b => typeof b === 'string' && RESOURCE.test(b) && b.length <= 128 ? (AIR.has(b) ? null : b) : undefined;
const bytes = v => Buffer.byteLength(JSON.stringify(v));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const pt = p => ({ x: p.x, y: p.y, z: p.z });
const cmp = (a, b) => a.x - b.x || a.y - b.y || a.z - b.z;
const terms = text => new Set(text.split(/[^A-Za-z0-9]+/).filter(Boolean).map(s => s.toLowerCase()));

export const emptyDiff = () => ({ voxels: [], ground: null, clear_ground: false, structures: [], remove_structures: [],
  containers: [], remove_containers: [], landmarks: [], remove_landmarks: [] });

/** Same estimator as Memory's World::infer_ground: modal topmost-solid y, support >= 3. */
export function inferGround(cells, structures = []) {
  const columns = new Map();
  for (const [k, block] of cells) {
    if (block === null) continue;
    const [x, y, z] = k.split(',').map(Number);
    if (structures.some(s => x >= s.bounds.min.x && x <= s.bounds.max.x && z >= s.bounds.min.z && z <= s.bounds.max.z)) continue;
    const c = `${x},${z}`;
    columns.set(c, Math.max(columns.get(c) ?? -Infinity, y));
  }
  const counts = new Map();
  for (const y of columns.values()) counts.set(y, (counts.get(y) ?? 0) + 1);
  let best = null;
  for (const [y, n] of counts) if (!best || n > best[1] || (n === best[1] && y < best[0])) best = [y, n];
  if (!best || best[1] < 3) return null;
  const xs = [], zs = [];
  for (const [c, y] of columns) if (y === best[0]) { const [x, z] = c.split(',').map(Number); xs.push(x); zs.push(z); }
  const y = best[0];
  return { y, support: best[1], footprint: { min: { x: Math.min(...xs), y, z: Math.min(...zs) }, max: { x: Math.max(...xs), y, z: Math.max(...zs) } } };
}

/** CB-1 artifact -> Skill-Memory blueprint skill (data only; never executable). */
export function blueprintSkill(name, artifact, { evidence = [] } = {}) {
  const cells = artifact?.cells;
  if (!LABEL.test(name) || !Array.isArray(cells) || !cells.length || cells.length > LIMITS.blueprintVoxels) throw Error('invalid blueprint');
  const palette = [...new Set(cells.map(c => c.block))].sort();
  if (palette.length > LIMITS.palette || palette.some(b => !LABEL.test(b))) throw Error('invalid blueprint palette');
  const skill = { id: name, scope: { kind: 'general' }, description: `build ${name.replace(/[^A-Za-z0-9]+/g, ' ').trim()} voxel blueprint`,
    parameters: { properties: {}, required: [] }, requires: ['mc.place'], evidence: evidence.map(e => ({ ...e })), managed_code_sha256: null,
    data: { kind: 'blueprint', palette, voxels: [...cells].sort(cmp).map(c => ({ at: pt(c), palette_index: palette.indexOf(c.block) })) } };
  if (bytes(skill) > LIMITS.skillBytes) throw Error('blueprint exceeds skill bound');
  return skill;
}

/** CB-2 build palette -> data skill. */
export function paletteSkill(id, blocks) {
  const list = [...new Set(blocks)].sort();
  if (!LABEL.test(id) || !list.length || list.length > LIMITS.palette || list.some(b => !LABEL.test(b))) throw Error('invalid palette');
  return { id, scope: { kind: 'general' }, description: 'allowed build palette blocks', parameters: { properties: {}, required: [] },
    requires: ['mc.place'], evidence: [], managed_code_sha256: null, data: { kind: 'palette', blocks: list } };
}

const PARAM_TYPES = { string: 'string', integer: 'integer', number: 'number', boolean: 'boolean' };
/** CraftMax executable policy -> digest-only Skill record (no loader; code goes through Optimizer manage.patch). */
export function policySkill(id, { phrases = [], params, requires = [], source }) {
  const properties = {};
  for (const [name, schema] of Object.entries(params?.properties ?? {})) {
    const t = schema.enum ? 'string' : PARAM_TYPES[schema.type];
    if (LABEL.test(name) && t) properties[name] = t;
  }
  const description = (phrases.length ? phrases.join(' | ') : id.replace(/[-_]+/g, ' ')).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 256);
  return { id, scope: { kind: 'general' }, description, parameters: { properties, required: (params?.required ?? []).filter(r => r in properties) },
    requires: [...new Set(requires)].sort(), evidence: [], managed_code_sha256: sha256(source), data: null };
}

/** Index the Cogent skill pack. Inputs are injected so tests stay pure; see `loadCogentSkills`. */
export function cogentSkillRecords({ skills, phrases, requirements, readSource }) {
  const byName = new Map();
  for (const { skill, phrase } of phrases) byName.set(skill, [...(byName.get(skill) ?? []), phrase]);
  return Object.entries(skills).map(([id, def]) => policySkill(id, { phrases: byName.get(id) ?? [], params: def.params,
    requires: requirements(id), source: readSource(id) }));
}

export function loadCogentSkills(root = new URL('../../skills/cogent/', import.meta.url)) {
  return cogentSkillRecords({ skills, phrases: loadPhraseIndex(), requirements: id => skillRequirements(id, {}, skills),
    readSource: id => readFileSync(new URL(`${id}.js`, root)) });
}

export class CoworldMemoryBridge {
  #send; #tail = Promise.resolve(); #seq = 0; #cells = new Map(); #ground = null; #structures = new Map();
  #skills = new Map(); #aside = new Map(); #stalls = new Map();

  constructor({ coworld, source, deliver, now = Date.now, bodyId, startRevision = 0, watchdogLimit = 3 }) {
    if (!LABEL.test(coworld) || typeof source !== 'string' || !source || typeof deliver !== 'function' || !LABEL.test(bodyId ?? '') ||
        !Number.isSafeInteger(startRevision) || startRevision < 0) throw Error('invalid coworld memory configuration');
    Object.assign(this, { coworld, source, bodyId, now, watchdogLimit });
    this.#send = deliver;
    this.#seq = Date.now() * 1000;
    this.revision = startRevision;
    this.dropped = 0;
  }

  restoreSafety(snapshot) {
    if (snapshot?.coworld !== this.coworld || !Number.isSafeInteger(snapshot.revision)) throw Error('invalid memory snapshot');
    this.revision = snapshot.revision;
    this.#cells.clear();
    for (const v of snapshot.world?.voxels ?? []) this.#cells.set(key(v.at), v.block);
    this.#ground = snapshot.world?.ground ?? null;
    this.#structures = new Map((snapshot.world?.structures ?? []).map(s => [s.name, s]));
    for (const a of snapshot.set_aside ?? []) {
      // Older watchdog snapshots may have retired adapter primitives. Ignore
      // those advisory bans so reconnect cannot preserve the building lockout.
      if (CORE_BUILD_SKILLS.has(a.skill_id)) { this.#aside.delete(a.skill_id); continue; }
      if (!this.#aside.has(a.skill_id) || a.version > this.#aside.get(a.skill_id).version) this.#aside.set(a.skill_id, { ...a });
    }
  }
  get setAside() { return [...this.#aside.values()].map(a => ({ ...a })); }
  get worldSize() { return this.#cells.size; }
  // Advisory local read-through: never fresh visibility or permission to act.
  async occupancy(at) {
    if (!validPos(at)) throw Error('invalid voxel');
    const k = key(at);
    if (this.#cells.has(k)) return this.#cells.get(k);
    return this.#serial(async () => {
      const value = await this.#query({ kind: 'voxel', at: pt(at) });
      return value;
    });
  }

  #event(payload) {
    const n = this.#seq++;
    return { source: this.source, kind: 'memory.command', seq: n, logical_time: n, payload, correlation_id: randomBytes(16).toString('hex') };
  }
  #serial(fn) { const run = this.#tail.then(fn, fn); this.#tail = run.catch(() => {}); return run; }

  // One CAS write. Revision advances only on the guest's own reply; any mismatch
  // resyncs to the reply and fails the caller, never retries an uncertain commit.
  async #write(write) {
    {
      const expected = this.revision;
      const event = this.#event({ method: 'memory.write', coworld: this.coworld, expected_revision: expected, write });
      if (bytes(write) > LIMITS.writeBytes || !fitsCogletRequest(event)) throw Error('coworld write exceeds request bound');
      const reply = await this.#send(event);
      if (Number.isSafeInteger(reply?.revision)) this.revision = reply.revision;
      if (reply?.error || reply?.revision !== expected + 1) throw Error(`coworld write refused: ${reply?.error ?? 'revision mismatch'}`);
      return reply;
    }
  }
  async #query(query) {
    {
      const event = this.#event({ method: 'memory.query', coworld: this.coworld, query });
      const reply = await this.#send(event);
      if (Number.isSafeInteger(reply?.revision)) this.revision = Math.max(this.revision, reply.revision);
      if (reply?.error) throw Error(`coworld query refused: ${reply.error}`);
      return reply.value;
    }
  }

  // Add voxels to the local mirror only after the guest committed them.
  #admit(rawCells) {
    const out = new Map();
    let rejected = 0, fresh = 0;
    for (const c of rawCells.slice(0, MAX_STATE_CELLS)) {
      const block = validPos(c?.pos) ? blockOf(c.block) : undefined;
      if (block === undefined) { rejected++; continue; }
      const k = key(c.pos);
      if (this.#cells.get(k) === block && !out.has(k)) continue;
      if (!this.#cells.has(k) && !out.has(k)) {
        if (this.#cells.size + fresh >= LIMITS.worldVoxels) { this.dropped++; continue; }
        fresh++;
      }
      out.set(k, { at: pt(c.pos), block });
    }
    return { changed: [...out.values()].sort((a, b) => cmp(a.at, b.at)), rejected };
  }
  #commitCells(voxels) { for (const v of voxels) this.#cells.set(key(v.at), v.block); }

  /** Incremental occupancy diff from one Paper mc.state params object (data.scan / data.near). */
  observeState(params) { return this.#serial(() => this.#observeState(params)); }
  async #observeState(params) {
    const data = params?.data;
    const cells = [...(Array.isArray(data?.scan) ? data.scan : []), ...(Array.isArray(data?.near) ? data.near : [])];
    const { changed, rejected } = this.#admit(cells);
    let writes = 0;
    for (let i = 0; i < changed.length; i += LIMITS.chunkVoxels) {
      const voxels = changed.slice(i, i + LIMITS.chunkVoxels);
      await this.#write({ kind: 'world', diff: { ...emptyDiff(), voxels } });
      this.#commitCells(voxels);
      writes++;
    }
    const ground = inferGround(this.#cells, [...this.#structures.values()]);
    if (JSON.stringify(ground) !== JSON.stringify(this.#ground)) {
      await this.#write({ kind: 'world', diff: { ...emptyDiff(), ground, clear_ground: ground === null } });
      this.#ground = ground;
      writes++;
    }
    return { changed: changed.length, rejected, writes, revision: this.revision, dropped: this.dropped };
  }

  /** Name a built structure (e.g. a finished CB-3 build) with its bounds. */
  recordStructure(name, bounds) { return this.#serial(() => this.#recordStructure(name, bounds)); }
  async #recordStructure(name, bounds) {
    if (!LABEL.test(name) || !validPos(bounds?.min) || !validPos(bounds?.max) || cmp(bounds.min, bounds.max) > 0 ||
        bounds.min.x > bounds.max.x || bounds.min.y > bounds.max.y || bounds.min.z > bounds.max.z) throw Error('invalid structure');
    const structure = { name, bounds: { min: pt(bounds.min), max: pt(bounds.max) } };
    await this.#write({ kind: 'world', diff: { ...emptyDiff(), structures: [structure] } });
    this.#structures.set(name, structure);
  }

  /**
   * Verified world write + bounded attribution from a settled adapter action.
   * `id` is the Connector action id (`action-<uuid>`); only done receipts with
   * evidence.changed are admitted. Attribution covers only blocks this agent placed.
   */
  recordReceipt(receipt) { return this.#serial(() => this.#recordReceipt(receipt)); }
  async #recordReceipt({ id, op, result, body = this.bodyId }) {
    const receiptId = typeof id === 'string' ? id.replace(/^action-/, '').replaceAll('-', '') : '';
    const changed = result?.evidence?.changed;
    if (!HEX32.test(receiptId) || result?.status !== 'done' || !Array.isArray(changed) || !changed.length || changed.length > 96) return { skipped: true, revision: this.revision };

    // Receipt attribution must survive a state tick that observed the placement first.
    const seen = new Set(this.#cells.keys());
    const verified = changed.filter(c => validPos(c?.pos) && blockOf(c.to) !== undefined &&
      (seen.has(key(c.pos)) || (seen.size < LIMITS.worldVoxels && seen.add(key(c.pos)))))
      .map(c => ({ at: pt(c.pos), block: blockOf(c.to) }));
    if (!verified.length) return { skipped: true, revision: this.revision };
    await this.#write({ kind: 'verified_world', diff: { ...emptyDiff(), voxels: verified }, receipt_id: receiptId });
    this.#commitCells(verified);
    let attributed = 0;
    if (PLACING.has(op)) {
      for (const v of verified.filter(v => v.block !== null).slice(0, LIMITS.perReceiptAttribution)) {
        await this.#write({ kind: 'agent_block', entry: { agent: body, at: v.at, block: v.block, receipt_id: receiptId } });
        attributed++;
      }
    }
    return { skipped: false, voxels: verified.length, attributed, revision: this.revision };
  }

  /** Install/replace Skill-Memory records. Oversized or invalid records are reported, not truncated. */
  indexSkills(records, { reuse = false } = {}) { return this.#serial(() => this.#indexSkills(records, reuse)); }
  async #indexSkills(records, reuse) {
    const indexed = [], skipped = [];
    for (const skill of records) {
      if (this.#skills.size >= LIMITS.maxSkills && !this.#skills.has(skill.id)) { skipped.push(skill.id); continue; }
      try {
        // Reopening must not rewrite an unchanged large blueprint: a write
        // clones/validates the whole retained catalog as well as its replacement.
        // A bounded query verifies equality; safety exclusions stay authoritative.
        let unchanged = false;
        if (reuse && skill.data?.kind === 'blueprint' && !this.#aside.has(skill.id)) {
          const hits = await this.#query({ kind: 'skills', intent: skill.id, capabilities: skill.requires, k: 1 });
          const retained = hits?.find(s => s.id === skill.id);
          const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
            ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
          unchanged = retained && JSON.stringify(canonical(retained)) === JSON.stringify(canonical(skill));
        }
        if (!unchanged && !(reuse && this.#aside.has(skill.id))) await this.#write({ kind: 'skill', skill });
        this.#skills.set(skill.id, skill);
        indexed.push(skill.id);
      }
      catch (error) {
        // A refused CAS means the memory moved: stop rather than guess at later revisions.
        if (/revision mismatch/.test(error.message)) throw error;
        skipped.push(skill.id);
      }
    }
    return { indexed, skipped };
  }

  /** Persist a set_aside entry; the local entry takes effect immediately as the live fallback. */
  setAsideSkill(skillId, reason, options) { return this.#serial(() => this.#setAside(skillId, reason, options)); }
  async #setAside(skillId, reason, { rollbackVersion = null } = {}) {
    const version = (this.#aside.get(skillId)?.version ?? 0) + 1;
    const text = String(reason ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 256);
    if (!LABEL.test(skillId) || !text) throw Error('invalid set_aside');
    const entry = { skill_id: skillId, version, reason: text, set_aside_at: Math.max(1, Math.trunc(this.now())),
      rollback_version: rollbackVersion !== null && rollbackVersion < version ? rollbackVersion : null };
    this.#aside.set(skillId, entry);
    await this.#write({ kind: 'set_aside', entry });
    return entry;
  }

  /** ExpectedDelta surprise escalation: a `stall_detected` outcome retires the skill that issued it. */
  async onOutcome(skillId, outcome) {
    if (CORE_BUILD_SKILLS.has(skillId) || outcome?.result?.code !== 'stall_detected') return null;
    return this.setAsideSkill(skillId, `expected delta stall: ${outcome.result.evidence?.op ?? 'op'} x${outcome.result.evidence?.surprises ?? 3}`);
  }

  /** Goal-serving watchdog (FSF-5): consecutive no-progress uses of a skill set it aside. */
  async noteProgress(skillId, progressed) {
    if (CORE_BUILD_SKILLS.has(skillId) || progressed) { this.#stalls.delete(skillId); return null; }
    const n = (this.#stalls.get(skillId) ?? 0) + 1;
    this.#stalls.set(skillId, n);
    if (n < this.watchdogLimit) return null;
    this.#stalls.delete(skillId);
    return this.setAsideSkill(skillId, `watchdog: ${n} uses without goal progress`);
  }

  /**
   * Skill lookup. The guest already excludes set-aside skills; entries set aside
   * locally are filtered again so a not-yet-committed or unreachable guest never
   * resurfaces them. If the guest is unreachable, falls back to the local index.
   */
  async lookupSkills(intent, capabilities, k = LIMITS.topK, { localOnly = false } = {}) {
    if (!Number.isSafeInteger(k) || k < 1 || k > LIMITS.topK) throw Error('invalid k');
    if (localOnly) return { source: 'local', skills: this.#localRank(intent, capabilities, k) };
    let hits, source = 'guest';
    try { hits = await this.#serial(() => this.#query({ kind: 'skills', intent, capabilities, k })); }
    catch { source = 'local-fallback'; hits = this.#localRank(intent, capabilities, k); }
    return { source, skills: (Array.isArray(hits) ? hits : []).filter(s => !this.#aside.has(s.id)).slice(0, k) };
  }
  #localRank(intent, capabilities, k) {
    const want = terms(intent);
    return [...this.#skills.values()].filter(s => !this.#aside.has(s.id) && s.requires.every(c => capabilities.includes(c)))
      .map(s => [[...terms(`${s.id} ${s.description}`)].filter(t => want.has(t)).length, s]).filter(([n]) => n > 0)
      .sort((a, b) => b[0] - a[0] || a[1].id.localeCompare(b[1].id)).slice(0, k).map(([, s]) => s);
  }
}