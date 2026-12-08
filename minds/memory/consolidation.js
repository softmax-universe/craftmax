// Opt-in host maintenance. Hints only: never rewrite core, outbox or safety IDs.
import {projectReflections, REFLECTION_LIMIT} from './reflections.js';
import {privacyTags} from './privacy.js';
const DAY = 86400000;
const same = (a,b) => JSON.stringify(privacyTags(a)) === JSON.stringify(privacyTags(b)) && a.code === b.code
  && ['x','y','z'].every(k => a.pos[k] === b.pos[k]);
const integer = n => Number.isSafeInteger(n) && n >= 0;

export function consolidateMemory(snapshot, {enabled = false, now, ownerOnline = true, awayMode = false, maxRows = 144} = {}) {
  const c = snapshot.core;
  // Offline presence is not an idle signal. Even away mode cannot edit a live job.
  const quiet = c && c.available === true && !c.inFlight && !c.stop && !c.model
    && (!c.job || ['done','stopped'].includes(c.job.status)) && snapshot.outbox?.length === 0;
  if (enabled !== true || !quiet || (ownerOnline !== true && awayMode !== true)) return {snapshot, worked:0};
  if (!integer(now) || !Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 144) throw new TypeError('invalid consolidation budget or clock');
  const rows = snapshot.reflections ?? [], notes = snapshot.notes;
  if (!Array.isArray(rows) || rows.length > REFLECTION_LIMIT || !Array.isArray(notes) || notes.length > 128) throw new TypeError('unbounded maintenance input');
  const worked = rows.length + notes.length;
  if (worked > maxRows) return {snapshot, worked:0};
  const reflections = [];
  for (const row of projectReflections(rows)) {
    const prior = reflections.find(r => same(r,row));
    if (prior) prior.occurrences = Math.min(255, prior.occurrences + row.occurrences);
    else reflections.push(row);
  }
  // Only explicitly expiring low-value notes are eligible. Legacy preferences,
  // unrecognized scopes and pinned notes remain unchanged, never promoted.
  const retained = notes.filter(n => !(n && ['owner_private','plot_shared'].includes(privacyTags(n).visibility)
    && n.lowValue === true && integer(n.expiresAt) && n.expiresAt <= now));
  return {snapshot:{...snapshot, ...(snapshot.reflections === undefined ? {} : {reflections}), notes:retained}, worked};
}

// One shared instance per authenticated owner across ALL their helpers. Like the
// owner limiter this is a reference host seam, not a scheduler or fleet service.
export class OwnerConsolidator {
  #owner; #cap; #day = -1; #spent = 0;
  constructor(owner, {rowsPerDay = 160} = {}) {
    if (typeof owner !== 'string' || !owner || owner.length > 128 || !integer(rowsPerDay) || rowsPerDay > 4096) throw new TypeError('invalid owner budget');
    this.#owner = owner; this.#cap = rowsPerDay;
  }
  run(snapshot, options = {}) {
    if (options.owner !== this.#owner) throw new Error('wrong consolidation owner');
    if (options.enabled !== true) return {snapshot, worked:0};
    if (!integer(options.now)) throw new TypeError('invalid consolidation clock');
    const day = Math.floor(options.now / DAY);
    if (day > this.#day) { this.#day = day; this.#spent = 0; }
    const remaining = this.#cap - this.#spent;
    if (!remaining) return {snapshot, worked:0};
    const requested = options.maxRows ?? 144;
    if (!Number.isInteger(requested) || requested < 1 || requested > 144) throw new TypeError('invalid consolidation budget');
    const result = consolidateMemory(snapshot, {...options,maxRows:Math.min(requested, remaining)});
    this.#spent += result.worked; // synchronous reservation before a host commit
    return result;
  }
}
