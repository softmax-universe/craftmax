// Offline advisory reference only. Trusted host supplies scope and observations.
// One serialized writer per owner/world, as required by HelperMemory. No planner,
// probe, claim, visibility, safety or action authorization is provided here.
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {HelperMemory} from './index.js';
import {playerId, memoryPoint, privacyTags, canRead} from './privacy.js';

export const HYPOTHESIS_CAPS = Object.freeze({rows:32, evidence:16, bytes:98304});
const copy = v => JSON.parse(JSON.stringify(v));
const token = v => typeof v === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,95}$/.test(v);
const states = ['candidate','verified','narrowed','retired'];
const pointKey = p => JSON.stringify([p.x,p.y,p.z]);
const fail = () => { throw new Error('invalid hypothesis ledger'); };
function observation(value) {
  const coordinate = memoryPoint(value?.coordinate);
  if (!token(value?.id) || !token(value?.episode) || !coordinate) fail();
  return {id:value.id,episode:value.episode,coordinate};
}
function definition(value) {
  if (!['id','precondition','action','predicted_outcome'].every(k => token(value?.[k]))) fail();
  return Object.fromEntries(['id','precondition','action','predicted_outcome'].map(k => [k,value[k]]));
}
function validRow(row, ownerId) {
  definition(row);
  if (!states.includes(row.status) || row.authorId !== ownerId || row.visibility !== 'owner_private'
    || !Array.isArray(row.evidence) || row.evidence.length > HYPOTHESIS_CAPS.evidence
    || !Array.isArray(row.counterexamples) || row.counterexamples.length > 1) fail();
  const ids = new Set(), episodes = new Set(), coordinates = new Set();
  for (const e of row.evidence) {
    const o = observation(e), key = pointKey(o.coordinate);
    if (ids.has(o.id) || episodes.has(o.episode) || coordinates.has(key)) fail();
    ids.add(o.id); episodes.add(o.episode); coordinates.add(key);
  }
  for (const e of row.counterexamples) observation(e);
  if ((row.status === 'verified') !== (row.evidence.length >= 2 && !row.counterexamples.length)
    || (row.status === 'retired') !== (row.counterexamples.length === 1)) fail();
  // Reject unknown persisted properties rather than accepting unreviewed text/tags.
  const projected = {...definition(row),status:row.status,...privacyTags({authorId:ownerId}),
    evidence:row.evidence.map(observation),counterexamples:row.counterexamples.map(observation)};
  if (JSON.stringify(row) !== JSON.stringify(projected)) fail();
}

export class HypothesisLedger {
  #store;
  #ownerId;
  #worldId;
  constructor(root, {enabled = false, ownerId, worldId} = {}) {
    if (enabled !== true) throw new Error('hypothesis ledger is opt-in');
    if (!playerId(ownerId) || !token(worldId)) throw new TypeError('invalid ledger scope');
    this.#ownerId = ownerId; this.#worldId = worldId;
    const key = createHash('sha256').update(JSON.stringify([ownerId,worldId])).digest('hex');
    this.#store = new HelperMemory(root, `hypotheses-${key}`);
    this.#load();
  }
  #load() {
    const s = this.#store.load();
    if (s.hypotheses === undefined) {
      if (existsSync(path.join(this.#store.directory,'CURRENT'))) fail();
      return s;
    }
    const h = s.hypotheses;
    if (h?.version !== 1 || h.ownerId !== this.#ownerId || h.worldId !== this.#worldId
      || !Array.isArray(h.rows) || h.rows.length > HYPOTHESIS_CAPS.rows
      || Buffer.byteLength(JSON.stringify(h)) > HYPOTHESIS_CAPS.bytes
      || Object.keys(h).sort().join() !== 'ownerId,rows,version,worldId') fail();
    const ids = new Set();
    for (const row of h.rows) {
      validRow(row,this.#ownerId);
      if (ids.has(row.id)) fail();
      ids.add(row.id);
    }
    return s;
  }
  #rows(s) { return s.hypotheses?.rows ?? []; }
  #save(s, rows) {
    for (const row of rows) validRow(row,this.#ownerId);
    s.hypotheses = {version:1,ownerId:this.#ownerId,worldId:this.#worldId,rows};
    if (Buffer.byteLength(JSON.stringify(s.hypotheses)) > HYPOTHESIS_CAPS.bytes) throw new Error('hypothesis capacity exhausted');
    this.#store.save(s);
  }
  // Positive private projection; reader world is checked independently of identity.
  read({readerId, worldId} = {}) {
    const rows = this.#rows(this.#load());
    if (worldId !== this.#worldId) return [];
    return rows.filter(row => canRead(row,{readerId})).map(row => {
      const {authorId,visibility,...advisory} = row;
      return copy({...advisory,evidence_count:row.evidence.length,advisory:true});
    });
  }
  propose(input) {
    const d = definition(input), s = this.#load(), rows = this.#rows(s);
    if (rows.some(row => row.id === d.id)) throw new Error('duplicate hypothesis');
    // FIFO bounded retention, preferentially evict retired beliefs. Evidence IDs
    // are never evicted within a retained belief; eviction forgets the whole row.
    if (rows.length === HYPOTHESIS_CAPS.rows) {
      const retired = rows.findIndex(row => row.status === 'retired');
      rows.splice(retired < 0 ? 0 : retired,1);
    }
    rows.push({...d,status:'candidate',...privacyTags({authorId:this.#ownerId}),evidence:[],counterexamples:[]});
    this.#save(s,rows);
  }
  observe(id, input, {counterexample = false} = {}) {
    const e = observation(input), s = this.#load(), rows = this.#rows(s);
    const row = rows.find(row => row.id === id);
    if (!row) throw new Error('unknown hypothesis');
    if (row.status === 'retired') return false;
    if (counterexample === true) {
      // Contradiction wins even if the episode/coordinate already supported it.
      row.counterexamples = [e]; row.status = 'retired';
    } else {
      if (row.evidence.some(old => old.id === e.id || old.episode === e.episode
        || pointKey(old.coordinate) === pointKey(e.coordinate))) return false;
      if (row.evidence.length === HYPOTHESIS_CAPS.evidence) throw new Error('hypothesis evidence capacity exhausted');
      row.evidence.push(e);
      if (row.evidence.length >= 2) row.status = 'verified';
    }
    this.#save(s,rows); return true;
  }
  // Host-selected symbolic narrowing invalidates all prior supporting evidence.
  // Retired beliefs cannot be revived; propose a new identity instead.
  narrow(id, precondition) {
    if (!token(precondition)) fail();
    const s = this.#load(), rows = this.#rows(s), row = rows.find(row => row.id === id);
    if (!row || row.status === 'retired' || row.precondition === precondition) throw new Error('cannot narrow hypothesis');
    row.precondition = precondition; row.status = 'narrowed'; row.evidence = [];
    this.#save(s,rows);
  }
}
