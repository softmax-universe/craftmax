// Offline advisory strategy memory. Trusted host inputs only; never dispatches work.
import {open, writeFile, rename, unlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const MAX_BYTES = 262144;
const MAX_PRINCIPLES = 32;
const MAX_EVIDENCE = 8;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_:-]{1,96}$/.test(v);
const text = v => typeof v === 'string' && v.length > 0 && v.length <= 256;
const finite = v => Number.isFinite(v) && Math.abs(v) <= 1e9;
const integer = v => Number.isSafeInteger(v) && v >= 0;
const clone = v => structuredClone(v);
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const scopeOK = s => exact(s, ['owner', 'world']) && id(s.owner) && id(s.world);
const alternativeOK = a => a === null || exact(a, ['job', 'rationale']) && id(a.job) && text(a.rationale);
const episodeOK = e => exact(e, ['id', 'cycle', 'day', 'principle', 'job', 'resourceDelta', 'goalDelta'])
  && [e.id, e.principle, e.job].every(id) && integer(e.cycle) && integer(e.day)
  && finite(e.resourceDelta) && finite(e.goalDelta);
const principleOK = p => exact(p, ['id', 'job', 'rationale', 'status', 'alternative', 'evidence', 'replacement'])
  && [p.id, p.job].every(id) && text(p.rationale) && ['active', 'revised', 'retired'].includes(p.status)
  && alternativeOK(p.alternative) && (p.replacement === null || id(p.replacement))
  && Array.isArray(p.evidence) && p.evidence.length > 0 && p.evidence.length <= MAX_EVIDENCE
  && p.evidence.every(episodeOK);

function authorized(scope, c) {
  return c?.enabled === true && c.owner === scope.owner && c.world === scope.world
    && c.ownerOnline === true && c.stopped === false
    && (c.actor === scope.owner || id(c.actor) && c.delegation?.enabled === true
      && id(c.delegation.epoch) && c.delegation.epoch === c.delegationEpoch
      && (c.delegation.dataClass === 'adult' || c.delegation.allowMinors === true)
      && Array.isArray(c.delegation.delegates) && c.delegation.delegates.includes(c.actor));
}

function validate(s) {
  if (!exact(s, ['version', 'scope', 'config', 'serial', 'lastCycle', 'lastDay', 'principles', 'window'])
    || s.version !== 1 || !scopeOK(s.scope) || !integer(s.serial) || s.serial > 1e9
    || !Number.isSafeInteger(s.lastCycle) || s.lastCycle < -1
    || !Number.isSafeInteger(s.lastDay) || s.lastDay < -1
    || !exact(s.config, ['cycles', 'resourceFloor', 'goalFloor'])
    || !Number.isSafeInteger(s.config.cycles) || s.config.cycles < 2 || s.config.cycles > MAX_EVIDENCE
    || !finite(s.config.resourceFloor) || s.config.resourceFloor < 0
    || !finite(s.config.goalFloor) || s.config.goalFloor < 0
    || !Array.isArray(s.principles) || s.principles.length > MAX_PRINCIPLES
    || !s.principles.every(principleOK) || new Set(s.principles.map(p => p.id)).size !== s.principles.length
    || !Array.isArray(s.window) || s.window.length > s.config.cycles || !s.window.every(episodeOK)) {
    throw new TypeError('Invalid strategy snapshot');
  }
  const byId = new Map(s.principles.map(p => [p.id, p]));
  if (s.principles.length !== s.serial || s.principles.some((p, i) => p.id !== `principle:${i + 1}`)) {
    throw new TypeError('Invalid strategy serial');
  }
  for (const p of s.principles) {
    if (p.evidence.some(e => e.cycle > s.lastCycle || e.day > s.lastDay)
      || p.alternative?.job === p.job
      || (p.status === 'revised') !== (p.replacement !== null)
      || p.replacement !== null && !byId.has(p.replacement)) throw new TypeError('Invalid strategy evidence');
  }
  for (let i = 0; i < s.window.length; i++) {
    const e = s.window[i], p = byId.get(e.principle), prev = s.window[i - 1];
    if (!p || p.status !== 'active' || p.job !== e.job || e.cycle > s.lastCycle || e.day > s.lastDay
      || !p.evidence.some(saved => Object.keys(e).every(key => saved[key] === e[key]))
      || prev && (e.cycle !== prev.cycle + 1 || e.day < prev.day || e.job !== prev.job
        || e.principle !== prev.principle)) throw new TypeError('Invalid strategy window');
  }
  if (s.window.length && s.window.at(-1).cycle !== s.lastCycle) throw new TypeError('Invalid strategy cursor');
  return s;
}

export class DecisionPrinciples {
  #state;
  constructor(scope, {cycles = 3, resourceFloor = 1, goalFloor = 0.01} = {}) {
    this.#state = validate({version:1, scope:clone(scope), config:{cycles, resourceFloor, goalFloor},
      serial:0, lastCycle:-1, lastDay:-1, principles:[], window:[]});
  }

  snapshot() { return clone(this.#state); }

  static restore(snapshot, scope) {
    if (!scopeOK(scope)) throw new TypeError('Invalid strategy scope');
    const s = validate(clone(snapshot));
    if (s.scope.owner !== scope.owner || s.scope.world !== scope.world) throw new TypeError('Strategy scope mismatch');
    const store = new DecisionPrinciples(scope, s.config);
    store.#state = s;
    return store;
  }

  // Explicit low-frequency host checkpoint, not tick-path I/O. Host owns path and
  // single-writer exclusion; failure must not cause replay of world actions.
  async save(path) {
    const data = JSON.stringify(this.#state);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new RangeError('Strategy snapshot too large');
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, data, {flag:'wx', mode:0o600});
      await rename(temporary, path);
    } finally { await unlink(temporary).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
  }

  static async load(path, scope) {
    const file = await open(path, 'r');
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_BYTES) throw new RangeError('Strategy snapshot too large or not a file');
      const data = Buffer.alloc(MAX_BYTES + 1);
      let size = 0;
      while (size < data.length) {
        const {bytesRead} = await file.read(data, size, data.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > MAX_BYTES) throw new RangeError('Strategy snapshot too large');
      return DecisionPrinciples.restore(JSON.parse(data.subarray(0, size).toString('utf8')), scope);
    } finally { await file.close(); }
  }

  // Seeding is a deliberate host operation. Evidence is a structural episode,
  // never chat/model prose or an authorization token.
  add({job, rationale, alternative = null, evidence}, context) {
    const s = this.#state;
    if (!authorized(s.scope, context)) return {status:'refused'};
    if (!id(job) || !text(rationale) || !alternativeOK(alternative) || alternative?.job === job
      || !episodeOK(evidence) || evidence.job !== job || evidence.cycle <= s.lastCycle
      || evidence.day < s.lastDay) throw new TypeError('Invalid principle');
    if (s.principles.length >= MAX_PRINCIPLES || s.serial >= 1e9) return {status:'full'};
    const key = `principle:${s.serial + 1}`;
    if (evidence.principle !== key) throw new TypeError('Evidence must name the new principle');
    s.serial++;
    s.principles.push({id:key, job, rationale, alternative:clone(alternative), status:'active',
      evidence:[clone(evidence)], replacement:null});
    s.lastCycle = evidence.cycle; s.lastDay = evidence.day; s.window = [];
    return {status:'added', principle:key};
  }

  // Call once at a host milestone or day/night boundary, not on Minecraft ticks.
  observe(episode, context) {
    const s = this.#state;
    if (!authorized(s.scope, context)) return {status:'refused'};
    if (!episodeOK(episode)) throw new TypeError('Invalid strategy episode');
    if (episode.cycle <= s.lastCycle || episode.day < s.lastDay) return {status:'stale'};
    const p = s.principles.find(p => p.id === episode.principle && p.status === 'active' && p.job === episode.job);
    if (!p) return {status:'unknown-principle'};
    const prior = s.window.at(-1);
    if (!prior || prior.principle !== episode.principle || prior.job !== episode.job
      || prior.cycle + 1 !== episode.cycle) s.window = [];
    s.lastCycle = episode.cycle; s.lastDay = episode.day;
    p.evidence = [...p.evidence, clone(episode)].slice(-MAX_EVIDENCE);
    s.window = [...s.window, clone(episode)].slice(-s.config.cycles);
    const w = s.window, last = w.at(-1);
    const stalled = w.length === s.config.cycles
      && last.resourceDelta <= s.config.resourceFloor && last.goalDelta <= s.config.goalFloor
      && w.every((e, i) => i === 0 || e.resourceDelta <= w[i - 1].resourceDelta
        && e.goalDelta <= w[i - 1].goalDelta);
    if (!stalled) return {status:'observed'};
    s.window = [];
    // Only an explicitly supplied alternative may replace a principle. Capacity
    // exhaustion retires rather than silently keeping a known stagnant job live.
    if (!p.alternative || s.principles.length >= MAX_PRINCIPLES || s.serial >= 1e9) {
      p.status = 'retired';
      return {status:'retired', principle:p.id, evidence:clone(w)};
    }
    const next = {id:`principle:${++s.serial}`, ...clone(p.alternative), status:'active',
      alternative:null, evidence:clone(w), replacement:null};
    p.status = 'revised'; p.replacement = next.id;
    s.principles.push(next);
    return {status:'revised', principle:p.id, replacement:clone(next), evidence:clone(w)};
  }

  // Advisory allocation only. Caller must recheck ordinary owner/claim/kit/Stop
  // admission before dispatch; persisted principles never carry delegation.
  recommend(context) {
    if (!authorized(this.#state.scope, context) || !Array.isArray(context.allowedJobs)
      || context.allowedJobs.length > 64 || !context.allowedJobs.every(id)) return null;
    const p = this.#state.principles.find(p => p.status === 'active' && context.allowedJobs.includes(p.job));
    return p ? {principle:p.id, job:p.job} : null;
  }
}
