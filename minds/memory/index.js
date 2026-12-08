// Host I/O only. One serialized writer per helper; never import into core/.
import * as fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { initialMemory, step } from '../core/index.js';
import { projectReflections, reflectFailure, REFLECTION_BYTES } from './reflections.js';
import { privacyTags, playerId, projectPlaces, projectNotes, memoryForReader } from './privacy.js';
export { memoryForReader } from './privacy.js';
export { failureLessons } from './reflections.js';
export { OwnerConsolidator, consolidateMemory } from './consolidation.js';

export const CAPS = Object.freeze({ job: 262144, places: 16384, notes: 4096 });
const clone = value => JSON.parse(JSON.stringify(value));
const xyz = p => p && Object.keys(p).length === 3 && ['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]));
const materialOK = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_]+:[a-z0-9_]+$/.test(s);
const itemOK = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const nameOK = s => typeof s === 'string' && /^[a-z][a-z0-9_-]{0,47}$/.test(s);
const bytes = value => Buffer.byteLength(JSON.stringify(value) + '\n');
// Haul has no model replan: its only accepted reply is an empty plan. Neither
// current nor legacy persisted escalation outboxes need coordinates or receipts.
function deliveryAction(action, snapshot) {
  const a = clone(action);
  if (snapshot.core.job?.kind === 'haul' && a.kind === 'llm.complete') {
    a.payload = {purpose:'haul-needs-help',
      prompt:'This haul needs owner help. No automatic replan is supported. Return {"plan":[]}.',
      schema:{type:'object',additionalProperties:false,required:['plan'],
        properties:{plan:{type:'array',maxItems:0}}}};
  }
  return a;
}
function durable(file, text) {
  const fd = fs.openSync(file, 'wx', 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function syncDir(dir) {
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function readJSON(file, cap) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > cap) throw new Error('invalid or oversized memory file');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Same privacy projection used by persistent hosts and offline transition replay.
export function durableCoreMemory(core) {
  const saved=clone(core);saved.history=[];delete saved.observation;return saved;
}
export class HelperMemory {
  constructor(root, helperId) {
    if (typeof helperId !== 'string' || !helperId || Buffer.byteLength(helperId) > 128) throw new TypeError('invalid helper ID');
    this.helperId = helperId;
    this.directory = path.join(path.resolve(root), Buffer.from(helperId).toString('base64url'));
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(this.directory).isDirectory() || fs.lstatSync(this.directory).isSymbolicLink()) throw new Error('unsafe helper directory');
  }
  load() {
    const pointer = path.join(this.directory, 'CURRENT');
    if (!fs.existsSync(pointer)) return { version: 1, helperId: this.helperId,
      core: initialMemory(this.helperId), outbox: [], places: {}, notes: [] };
    const generation = readJSON(pointer, 128);
    if (typeof generation !== 'string' || !/^g-[a-f0-9-]{36}$/.test(generation)) throw new Error('invalid checkpoint pointer');
    const dir = path.join(this.directory, generation);
    if (!fs.lstatSync(dir).isDirectory() || fs.lstatSync(dir).isSymbolicLink()) throw new Error('unsafe checkpoint');
    const job = readJSON(path.join(dir, 'job.json'), CAPS.job);
    const places = readJSON(path.join(dir, 'places.json'), CAPS.places);
    const notes = readJSON(path.join(dir, 'notes.json'), CAPS.notes);
    if (job.version !== 1 || job.helperId !== this.helperId || job.core?.body !== this.helperId
      || !Array.isArray(job.outbox) || !places || typeof places !== 'object' || Array.isArray(places)
      || !Array.isArray(notes)) throw new Error('incompatible helper checkpoint');
    if (job.reflections !== undefined) job.reflections = projectReflections(job.reflections);
    return { ...job, places:projectPlaces(places), notes:projectNotes(notes) };
  }
  save(snapshot) {
    const s = clone(snapshot);
    if (s.helperId !== this.helperId || s.core?.body !== this.helperId || s.version !== 1) throw new Error('wrong helper checkpoint');
    // History is diagnostic, not controller state. Never retain observation/player text.
    s.core = durableCoreMemory(s.core);
    s.places = projectPlaces(s.places); s.notes = projectNotes(s.notes);
    if (s.reflections !== undefined) {
      s.reflections = projectReflections(s.reflections);
      if (bytes(s.reflections) > REFLECTION_BYTES) throw new Error('reflection memory cap exceeded');
    }
    const { places, notes, ...job } = s;
    const files = { job, places, notes };
    for (const [key, value] of Object.entries(files)) if (bytes(value) > CAPS[key]) throw new Error(`${key} memory cap exceeded`);
    // Reclaim incomplete/orphaned generations from an interrupted prior commit.
    const pointer = path.join(this.directory, 'CURRENT');
    const old = fs.existsSync(pointer) ? readJSON(pointer, 128) : null;
    for (const entry of fs.readdirSync(this.directory)) {
      if ((entry.startsWith('g-') && entry !== old) || entry.startsWith('.CURRENT-')) fs.rmSync(path.join(this.directory, entry), { recursive: true, force: true });
    }
    const generation = `g-${randomUUID()}`;
    const dir = path.join(this.directory, generation);
    fs.mkdirSync(dir, { mode: 0o700 });
    for (const [key, value] of Object.entries(files)) durable(path.join(dir, `${key}.json`), JSON.stringify(value) + '\n');
    syncDir(dir);
    const temporary = path.join(this.directory, `.CURRENT-${randomUUID()}`);
    durable(temporary, JSON.stringify(generation) + '\n');
    fs.renameSync(temporary, pointer); // linearization point: all three files switch together
    syncDir(this.directory);
    // Keep the previous generation until the next commit, including after a process kill.
    return this.load();
  }
}

// This is trusted owner input, already authorized/grounded by the host, not chat parsing.
// Only typed game preferences are accepted; transcripts/player profiles have no API.
export class HelperRuntime {
  constructor(root, helperId, {authorId, authorize = (action,s) => s.core.job?.kind !== 'haul'
    || ['mc.stop','mc.reply','llm.complete'].includes(action.kind)} = {}) {
    this.store = new HelperMemory(root, helperId); this.draining = false; this.authorize = authorize;
    this.authorId = authorId;
  }
  idle() { if (this.draining) throw new Error('helper delivery in progress'); }
  snapshot() { return this.store.load(); }
  readMemory(reader) { return memoryForReader(this.snapshot(),reader); }
  tags(metadata) {
    const tags = privacyTags({authorId:this.authorId,...metadata});
    if (!playerId(tags.authorId)) throw new TypeError('invalid memory author identity');
    return tags;
  }
  consolidate(consolidator, options) {
    this.idle();
    const result = consolidator.run(this.snapshot(), options);
    return result.worked ? this.store.save(result.snapshot) : result.snapshot;
  }
  rememberPlace(name, position, metadata) {
    this.idle();
    if (!nameOK(name) || !xyz(position)) throw new TypeError('invalid named place');
    const s = this.snapshot();
    s.places[name] = {...clone(position),...this.tags(metadata)};
    return this.store.save(s);
  }
  rememberInstruction(name, position, id, metadata) {
    this.idle();
    if (!nameOK(name) || !xyz(position) || typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(id)) throw new TypeError('invalid place instruction');
    const s = this.snapshot(), seen = s.seenInstructions ?? [];
    if (seen.includes(id) || s.core.seenJobs.includes(id)) throw new Error('duplicate instruction');
    // Never silently evict deduplication identities. Reserve room for active jobs.
    if (bytes([...seen,id]) > CAPS.job / 8) throw new Error('instruction admission capacity exhausted');
    s.seenInstructions = [...seen,id]; s.places[name] = {...clone(position),...this.tags(metadata)};
    return this.store.save(s);
  }
  rememberPreference(key, value, metadata = {}) {
    this.idle();
    if (!((key === 'material' && typeof value === 'string' && /^minecraft:[a-z0-9_]{1,48}$/.test(value))
      || (key === 'reply-style' && ['brief', 'normal'].includes(value)))) throw new TypeError('invalid owner preference');
    if (metadata.expiresAt !== undefined && (!Number.isSafeInteger(metadata.expiresAt) || metadata.expiresAt < 0)) throw new TypeError('invalid preference expiry');
    const s = this.snapshot();
    s.notes.push({ key, value, ...this.tags(metadata),
      ...(metadata.expiresAt === undefined ? {} : {expiresAt:metadata.expiresAt,lowValue:true}) });
    while (bytes(s.notes) > CAPS.notes) s.notes.shift();
    return this.store.save(s);
  }
  accept(event, reader) {
    this.idle();
    return this.store.save(transition(this.snapshot(), event, undefined, reader));
  }
  async drain(deliver) {
    this.idle();
    this.draining = true;
    try {
      // deliver must durably deduplicate correlation_id and return the same receipt
      // on retries. A receipt is persisted together with its reducer transition.
      let s = this.snapshot();
      while (s.outbox.length) {
        const action = deliveryAction(s.outbox[0], s);
        // Check synchronously before EVERY delivery, including a replayed outbox.
        // Denial leaves the durable action/held state intact for host intervention.
        if (this.authorize(clone(action), clone(s)) !== true) throw new Error('delivery authorization revoked');
        const event = await deliver(clone(action));
        if (event?.body !== s.helperId || event?.correlation_id !== action.correlation_id
          || event?.kind !== (action.kind === 'llm.complete' ? 'llm.reply' : 'mc.result')) throw new Error('invalid delivery receipt');
        // Process via the same normalization and persistence path, without publishing
        // an intermediate checkpoint that has forgotten the receipt or pending action.
        const remaining = s.outbox.slice(1);
        const next = transition({ ...clone(s), outbox: [] }, event, action);
        next.outbox = [...remaining, ...next.outbox];
        s = this.store.save(next);
      }
      return s;
    } finally { this.draining = false; }
  }
}
function transition(s, event, deliveredAction, reader) {
  if (s.outbox.length) throw new Error('drain pending actions before accepting another event');
  if (event.body !== s.helperId) throw new Error('wrong helper event');
  // Use the already-bound target, never receipt evidence, sign/chat or an LLM
  // explanation. A duplicate/stale result while stopping cannot count twice.
  const active = deliveredAction ?? (!s.core.stop ? s.core.inFlight?.action : null);
  const reflections = reflectFailure(s.reflections, event, active, {authorId:s.jobAuthorId});
  if (reflections.length || s.reflections !== undefined) s.reflections = reflections;
  let e = clone(event);
  // Observations can contain player information. They are not durable memory.
  if (e.kind === 'mc.state') return s;
  if (e.kind === 'mc.stuck') e.payload = {};
  if (e.kind === 'mc.result') {
    const p = e.payload ?? {};
    const knownCodes = ['arrived', 'broken', 'placed', 'stopped', 'shown'];
    e.payload = { status: p.status === 'done' ? 'done' : 'rejected',
      code: knownCodes.includes(p.code) ? p.code : 'failed', evidence: {} };
    if (xyz(p.evidence?.pos)) e.payload.evidence.pos = p.evidence.pos;
    if (s.core.job?.kind === 'haul') {
      // Positive projection of the shipped haul receipt contract. No item names,
      // components, player identities or world prose enter durable memory.
      const held = h => h === null ? null : itemOK(h?.item) && Number.isSafeInteger(h.count)
        && h.count > 0 && h.count <= 64 ? {item:h.item,count:h.count} : undefined;
      const ev = p.evidence ?? {};
      const codes = ['queried','arrived','container_viewed','taken','stored','stopped','shown'];
      e.payload.code = codes.includes(p.code) ? p.code : 'failed';
      if (ev.what === 'inventory') e.payload.evidence.what = 'inventory';
      if (ev.pos && ['x','y','z'].every(k => Number.isFinite(ev.pos[k]))) e.payload.evidence.pos = {x:ev.pos.x,y:ev.pos.y,z:ev.pos.z};
      if (Array.isArray(ev.inventory) && ev.inventory.length <= 1) e.payload.evidence.inventory = ev.inventory.map(held);
      if (Array.isArray(ev.items) && ev.items.length <= 54) e.payload.evidence.items = ev.items.map(row => ({slot:Number.isSafeInteger(row?.slot) ? row.slot : null,...held(row)}));
      if (itemOK(ev.item)) e.payload.evidence.item = ev.item;
      if (Number.isSafeInteger(ev.count)) e.payload.evidence.count = ev.count;
      if (Object.hasOwn(ev,'held')) e.payload.evidence.held = held(ev.held);
    }
    if (Array.isArray(p.evidence?.changed)) e.payload.evidence.changed = p.evidence.changed.slice(0, 2).map(c => ({
      pos: xyz(c?.pos) ? c.pos : null,
      from: materialOK(c?.from) ? c.from : null,
      to: materialOK(c?.to) ? c.to : null,
    }));
  }
  if (e.kind === 'job.start' && typeof e.payload?.params?.to === 'string') {
    const places = memoryForReader(s,reader).places;
    const destination = places[e.payload.params.to];
    if (!destination || !Object.hasOwn(places, e.payload.params.to)) throw new Error('unknown named place');
    e.payload.params.to = destination;
  }
  if (!['job.start', 'mc.result', 'mc.stuck', 'body.gone', 'llm.reply'].includes(e.kind)) throw new Error('unsupported memory event');
  if (e.kind === 'job.start') {
    if (typeof e.payload?.id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(e.payload.id)
      || (e.payload?.kind !== 'haul' && !materialOK(e.payload?.params?.block))) throw new Error('invalid bounded job input');
    // Reserve at least 7/8 of the file for a bounded plan, failure, stop and
    // model prompt duplicating retained bans. Never evict safety/dedupe state.
    if (bytes(s.core) > CAPS.job / 8) throw new Error('job admission capacity exhausted');
  }
  const result = step(e, s.core);
  // Bind only a genuinely admitted new job, never a duplicate/rejected start.
  if (e.kind === 'job.start' && result.memory.job?.id === e.payload.id && s.core.job?.id !== e.payload.id)
    s.jobAuthorId = playerId(reader?.readerId) ? reader.readerId : null;
  s.core = result.memory;
  s.outbox = result.actions.map(action => deliveryAction(action,s));
  return s;
}
