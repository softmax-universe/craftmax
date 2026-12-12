// Memory Update Log: a bounded, per-body chronology of every observed mutation of the read-only
// Memory projections (timeline, world, skills, profile). It diffs consecutive projections, so it never
// writes memory and never grants recall/write/action authority.
export const MEMORY_UPDATE_LIMIT = 200;
const BODIES_MAX = 8, COLLAPSE_AFTER = 3, NAMES_MAX = 6, TEXT_MAX = 140;
const rows = value => Array.isArray(value) ? value : [];
const clip = (value, max = TEXT_MAX) => {
  const text = String(value ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
};
const point = p => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k])) ? `${p.x}, ${p.y}, ${p.z}` : null;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const namesOf = items => {
  const names = items.slice(0, NAMES_MAX).map(i => i.label);
  return names.join(', ') + (items.length > NAMES_MAX ? ` +${items.length - NAMES_MAX} more` : '');
};

function place(kind, item) {
  const label = item.name ?? item.id ?? 'unnamed';
  const bounds = item.bbox ? `${point(item.bbox.min) ?? '—'} → ${point(item.bbox.max) ?? '—'}` : null;
  const fields = {
    name:item.name ?? null, kind: item.kind ?? null, center: item.center ?? null, built_at: item.built_at ?? null, taught_at: item.taught_at ?? null,
    distance: item.distance ?? null, gaze: item.gaze ?? null,
    state: typeof item.complete === 'boolean' ? (item.complete ? 'Complete' : 'Partial') : null,
    bounds, materials: rows(item.materials).join(', ') || null, fact: item.fact ?? null,
  };
  return {key: String(item.id ?? item.name), label: clip(label, 60), fields, kind};
}

// Normalise a projection into {group -> Map(key -> {label, fields})}.
function extract(projection) {
  const out = {world: new Map(), skills: new Map(), profile: new Map()};
  const put = (group, kind, entry) => out[group].set(kind + ':' + entry.key, entry);
  if (projection.world?.available) {
    if (projection.world.world || projection.world.gaze) put('world','context',{key:'context',label:'World context',kind:'context',fields:{world:projection.world.world ?? null,gaze:projection.world.gaze ?? null}});
    for (const item of rows(projection.world.landmarks)) put('world', 'landmark', place('landmark', item));
    for (const item of rows(projection.world.builds)) put('world', 'build', place('build', item));
  }
  for (const s of rows(projection.skills?.known)) put('skills', 'installed', {key: String(s.id), label: clip(s.id, 60), kind: 'installed',
    fields: {version: s.version ?? null, op: s.op ?? null, description: s.description ?? null}});
  for (const s of rows(projection.skills?.learned)) put('skills', 'learned', {key: String(s.id), label: clip(s.id, 60), kind: 'learned',
    fields: {description:s.description ?? null,status: s.status ?? null, verified_at: s.verified_at ?? null}});
  for (const [kind, items] of [['recall',projection.skills?.recalls],['execution',projection.skills?.executions]]) {
    for (const s of rows(items)) put('skills',kind,{key:JSON.stringify([s.at,s.message_id,s.skill,s.op]),label:clip(s.skill ?? s.op,60),kind,fields:{...s},additionsOnly:true});
  }
  for (const e of rows(projection.episodes)) put('profile','episode',{key:String(e.id),label:clip(e.role + ': ' + e.text,80),kind:'episode',fields:{...e},additionsOnly:true});
  const profile = projection.profile;
  if (profile?.available) {
    for (const [kind, items] of [['preference', profile.preferences], ['rule', profile.rules]]) {
      for (const v of rows(items)) {
        const name = typeof v === 'string' ? v : v?.name ?? v?.text;
        if (name === undefined) continue;
        put('profile', kind, {key: String(name), label: clip(name, 60), kind, fields: {value: typeof v === 'string' ? null : v.value ?? v.text ?? null}});
      }
    }
  }
  // Requests are derived from a sliding chat window: only additions are mutations.
  for (const r of rows(profile?.requests)) put('profile', 'request', {key: String(r.id ?? r.text), label: clip(r.text, 80), kind: 'request', fields: {replies:r.replies ?? [],outcomes:r.outcomes ?? []}, additionsOnly: true});
  return out;
}

const VERBS = {
  world: {context:['World observed','World context updated','World unavailable'],landmark: ['Landmark remembered', 'Landmark updated', 'Landmark forgotten'], build: ['Build recorded', 'Build updated', 'Build forgotten']},
  skills: {installed: ['Skill installed', 'Skill updated', 'Skill removed'], learned: ['Skill learned', 'Skill verification changed', 'Learned skill removed'], recall:['Skill selected','Skill selection updated','Skill selection expired'], execution:['Receipt observed','Receipt updated','Receipt expired']},
  profile: {preference: ['Preference added', 'Preference changed', 'Preference removed'], rule: ['Rule added', 'Rule changed', 'Rule removed'],
    episode:['Message remembered','Message updated','Message expired'], request: ['Request noted', 'Request updated', 'Request expired']},
};
const NOUNS = {context:'world context',landmark: 'landmark', build: 'build', installed: 'skill', learned: 'learned skill', preference: 'preference', rule: 'rule', request: 'request',episode:'message',recall:'selection',execution:'receipt'};
const VERB_PAST = {added: 'added', changed: 'updated', removed: 'removed'};
const readable = value => Array.isArray(value) ? value.map(readable).join('; ') : value && typeof value === 'object' ? Object.entries(value).map(([k,v]) => k + ': ' + readable(v)).join(', ') : String(value ?? '—');
const verifiedTime = value => Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : 'not recorded';
const describe = fields => Object.entries(fields).filter(([, v]) => v !== null && v !== undefined && v !== '')
  .map(([k, v]) => k === 'verified_at' ? `verified ${verifiedTime(v)}` : k === 'version' ? `v${v}` : k === 'description' || k === 'op' || k === 'value' || k === 'fact' || k === 'state' ? readable(v) : `${k} ${readable(v)}`).join(' · ');
const changes = (before, after) => Object.keys({...before, ...after}).filter(k => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
  .map(k => `${k === 'verified_at' ? 'verified' : k}: ${readable(before[k])} → ${readable(after[k])}`).join(' · ');

function diffGroup(group, before, after, truncated = {}) {
  const buckets = {added: [], changed: [], removed: []};
  for (const [key, entry] of after) {
    const old = before.get(key);
    if (!old) buckets.added.push({entry});
    else if (JSON.stringify(old.fields) !== JSON.stringify(entry.fields)) buckets.changed.push({entry, old});
  }
  for (const [key, entry] of before) if (!truncated[entry.kind] && !after.has(key) && !entry.additionsOnly) buckets.removed.push({entry});
  const results = [];
  for (const kind of ['added', 'changed', 'removed']) {
    const items = buckets[kind];
    const byType = new Map();
    for (const item of items) byType.set(item.entry.kind, [...(byType.get(item.entry.kind) ?? []), item]);
    for (const [type, group_] of byType) {
      const verbs = VERBS[group][type], verb = verbs[kind === 'added' ? 0 : kind === 'changed' ? 1 : 2];
      if (group_.length > COLLAPSE_AFTER) {
        results.push({kind, summary: `${plural(group_.length, NOUNS[type])} ${VERB_PAST[kind]}`, diff: namesOf(group_.map(i => i.entry))});
      } else for (const {entry, old} of group_) {
        results.push({kind, summary: `${verb}: ${entry.label}`,
          diff: kind === 'changed' ? changes(old.fields, entry.fields) : kind === 'added' ? describe(entry.fields) : ''});
      }
    }
  }
  return results;
}

export class MemoryUpdateLog {
  constructor({limit = MEMORY_UPDATE_LIMIT, now = () => Date.now()} = {}) {
    this.limit = limit; this.now = now; this.sequence = 0; this.bodies = new Map();
  }
  bind(body, owner) {
    const state = this.bodies.get(body);
    if (!owner || state?.owner !== owner) this.bodies.delete(body);
    if (owner) this.state(body).owner = owner;
  }
  state(body) {
    let state = this.bodies.get(body);
    if (state) this.bodies.delete(body); else state = {baseline: null, timeline: new Map(), entries: []};
    this.bodies.set(body, state);
    while (this.bodies.size > BODIES_MAX) this.bodies.delete(this.bodies.keys().next().value);
    return state;
  }
  record(state, coglet, items) {
    const at = this.now();
    for (const item of items) {
      const entry = {id: ++this.sequence, at, coglet, kind: item.kind, summary: item.summary};
      if (item.diff) entry.diff = clip(item.diff, 200);
      state.entries.push(entry);
    }
    if (state.entries.length > this.limit) state.entries.splice(0, state.entries.length - this.limit);
    return items.length;
  }
  // Diff world/skills/profile against the previous projection for this body. Returns recorded count.
  observe(body, projection) {
    if (typeof body !== 'string' || !body) return 0;
    const state = this.state(body), next = extract(projection);
    let recorded = 0;
    const truncated = Object.fromEntries(Object.keys({...state.truncated,...projection.truncated}).map(kind=>[kind,!!(state.truncated?.[kind] || projection.truncated?.[kind])]));
    if (state.baseline) {
      for (const group of ['world', 'skills', 'profile']) {
        // An unavailable world projection (unbound owner) is not evidence that memory was erased.
        if (group === 'world' && !projection.world?.available) { next.world = state.baseline.world; continue; }
        if (group === 'skills' && projection.skills?.available === false) {
          for (const [k,v] of state.baseline.skills) if (v.kind === 'learned') next.skills.set(k,v);
        }
        if (group === 'profile' && !projection.profile?.available) { for (const [k, v] of state.baseline.profile) if (!v.additionsOnly) next.profile.set(k, v); }
        recorded += this.record(state, 'memory/' + group, diffGroup(group, state.baseline[group], next[group], truncated));
      }
    } else {
      for (const group of ['world', 'skills', 'profile']) recorded += this.record(state, 'memory/' + group, diffGroup(group, new Map(), next[group]));
    }
    state.baseline = next; state.truncated = projection.truncated;
    return recorded;
  }
  // Timeline entries are coalesced by the Fast Loop: new ids are additions, id with a new count/text is a change.
  observeTimeline(body, entries) {
    if (typeof body !== 'string' || !body) return 0;
    const state = this.state(body), seen = state.timeline, next = new Map();
    let added = 0, changed = 0, latest = null;
    for (const e of rows(entries)) {
      const id = String(e.id ?? e.at), sig = `${e.count ?? 1}|${e.text}`;
      next.set(id, sig);
      if (!seen.has(id)) { added++; latest = e; } else if (seen.get(id) !== sig) { changed++; latest = e; }
    }
    state.timeline = next;
    if (!added && !changed) return 0;
    const parts = [added ? plural(added, 'new observation') : null, changed ? plural(changed, 'merged repeat') : null].filter(Boolean);
    return this.record(state, 'memory/timeline', [{kind: added ? 'added' : 'changed', summary: parts.join(' · '), diff: latest ? (latest.icon ? latest.icon + ' ' : '') + clip(latest.text) : ''}]);
  }
  list(body) { return structuredClone(this.bodies.get(body)?.entries ?? []); }
}
