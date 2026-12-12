// memory/minecraft: curated offline Minecraft reference memory (blocks + state properties, recipes,
// mechanics, architectural palettes). Read-only, in-process and bounded: lookups never touch the
// Minecraft server and never grant action authority. Data lives in ./minecraft-kb/*.json
// (26.4 registry/state/recipe provenance is recorded in minecraft-kb/README.md).
import { readFileSync } from 'node:fs';

export const KB_COGLET = 'memory/minecraft';
export const KB_VERSION = 'Minecraft Java 26.4';
export const KB_CATEGORIES = Object.freeze(['block', 'family', 'recipe', 'mechanic', 'palette']);
export const KB_MAX_K = 10, KB_DEFAULT_K = 5, KB_SUMMARY_MAX = 140;
const CATEGORY_ALIAS = Object.freeze({ blocks: 'block', state: 'block', states: 'block', block_state: 'block', block_states: 'block',
  families: 'family', recipes: 'recipe', crafting: 'recipe', mechanics: 'mechanic', rules: 'mechanic', palettes: 'palette' });
const load = name => JSON.parse(readFileSync(new URL('./minecraft-kb/' + name, import.meta.url), 'utf8'));
const STOP = new Set(['a', 'an', 'the', 'of', 'for', 'to', 'in', 'on', 'and', 'or', 'how', 'do', 'i', 'make', 'what', 'is', 'with']);
const stem = word => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const tokens = text => String(text ?? '').toLowerCase().replace(/^minecraft:/, '').split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w)).map(stem);
const clip = (text, max = KB_SUMMARY_MAX) => text.length > max ? text.slice(0, max - 1) + '…' : text;
const stateNames = block => block.states.map(s => s.name);
const word = id => id.replace(/^minecraft:/, '');

const blocks = load('blocks.json'), recipes = load('recipes.json'), mechanics = load('mechanics.json'), palettes = load('palettes.json');
const validIds = new Set(load('valid-ids.json').map(n => 'minecraft:' + n));
/** True for any block or item id that exists in the Minecraft data this KB was generated from. */
export const isValidMinecraftId = id => validIds.has(id);

const entries = new Map();
const add = (entry, summary, keywords, body = '') => {
  if (entries.has(entry.id)) throw Error('duplicate KB id ' + entry.id);
  entries.set(entry.id, { entry, summary: clip(summary), idTokens: new Set(tokens(entry.id)), titleTokens: new Set(tokens(entry.title)),
    keywordTokens: new Set(keywords.flatMap(tokens)), bodyTokens: new Set(tokens(body)) });
};
const recipeFor = new Map();
for (const r of recipes) { const list = recipeFor.get(r.result) ?? []; list.push(r.id); recipeFor.set(r.result, list); }
const families = new Map();
for (const b of blocks) {
  (families.get(b.family) ?? families.set(b.family, []).get(b.family)).push(b.block);
  const states = stateNames(b);
  add({ ...b, category: 'block', state_spec: b.kind + '[' + states.join(',') + ']', recipes: recipeFor.get(b.block) ?? [] },
    `${b.block} · ${b.kind}${states.length ? '[' + states.join(',') + ']' : ''} · light ${b.light}`, [b.family, b.kind, ...states, 'state', 'property'],
    states.flatMap(s => [s, ...(b.states.find(x => x.name === s)?.values ?? [])]).join(' '));
}
for (const [family, ids] of families) add({ id: 'family:' + family, category: 'family', title: family.replace(/_/g, ' ') + ' family', family, blocks: ids },
  `${ids.length} blocks: ${ids.slice(0, 4).map(word).join(', ')}…`, [family, 'family', 'blocks', 'material'], ids.map(word).join(' '));
for (const r of recipes) add({ ...r, category: 'recipe' }, `${r.type.replace('crafting_', '')} → ${r.count}× ${r.result}`,
  [r.type, 'recipe', 'craft'], [...(r.ingredients ?? []), ...Object.values(r.key ?? {}), r.notes ?? ''].join(' '));
for (const m of mechanics) add(m, m.text, m.keywords, m.text + ' ' + m.blocks.join(' '));
for (const p of palettes) add({ ...p, category: 'palette' }, p.summary, p.keywords, JSON.stringify(p.roles) + ' ' + p.notes);

export const kbCounts = Object.freeze(Object.fromEntries(KB_CATEGORIES.map(c => [c, [...entries.values()].filter(e => e.entry.category === c).length])));
const compact = ({ entry, summary }) => ({ id: entry.id, category: entry.category, title: entry.title, summary });
const normaliseCategory = category => {
  if (category === undefined || category === null || category === '') return undefined;
  const value = CATEGORY_ALIAS[String(category).toLowerCase()] ?? String(category).toLowerCase();
  if (!KB_CATEGORIES.includes(value)) throw new RangeError('unknown KB category: ' + String(category).slice(0, 40));
  return value;
};

/** Keyword/category search. Returns at most `k` (max 10) compact summaries, best first. */
export function kbSearch({ q = '', category, k = KB_DEFAULT_K } = {}) {
  const wanted = normaliseCategory(category);
  const limit = Number.isInteger(k) ? Math.min(Math.max(k, 1), KB_MAX_K) : KB_DEFAULT_K;
  const query = tokens(String(q).slice(0, 200).replace(/^(?:block|recipe|palette|mechanic|family):/, '')), joined = String(q).toLowerCase().replace(/^\s*(?:minecraft|block|recipe|palette|mechanic|family):/, '').split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w)).join('_');
  const scored = [];
  for (const row of entries.values()) {
    if (wanted && row.entry.category !== wanted) continue;
    let score = 0;
    if (query.length) {
      for (const t of query) {
        let best = 0;
        for (const [set, weight] of [[row.idTokens, 5], [row.titleTokens, 4], [row.keywordTokens, 4], [row.bodyTokens, 1.5]]) {
          if (set.has(t)) best = Math.max(best, weight);
          else if (t.length > 2) for (const w of set) if (w.startsWith(t)) { best = Math.max(best, weight * 0.5); break; }
        }
        if (!best) { score = 0; break; } // every query word must match somewhere
        score += best;
      }
      if (score && (row.entry.id.endsWith(':' + joined) || word(row.entry.id.split(':').slice(1).join(':')) === joined)) score += 20;
    } else score = 1;
    if (score) scored.push([score + (KB_CATEGORIES.length - KB_CATEGORIES.indexOf(row.entry.category)) * 0.01, row]);
  }
  scored.sort((a, b) => b[0] - a[0] || (a[1].entry.id < b[1].entry.id ? -1 : 1));
  return { query: String(q).slice(0, 200), category: wanted ?? null, total: scored.length, results: scored.slice(0, limit).map(([, row]) => compact(row)) };
}

/** Full entry for a topic id (also accepts bare/`minecraft:` block names). */
export function kbRead(id) {
  const raw = String(id ?? '').trim().slice(0, 120);
  const row = entries.get(raw) ?? entries.get('block:' + raw.replace(/^minecraft:/, '')) ?? entries.get('recipe:' + raw)
    ?? entries.get('palette:' + raw) ?? entries.get('mechanic:' + raw) ?? entries.get('family:' + raw);
  if (!row) return { found: false, id: raw, suggestions: raw ? kbSearch({ q: raw, k: 3 }).results : [] };
  return { found: true, entry: row.entry };
}

/** Compact health/projection for the Coglets & Bus graph and the Flightdeck Memory panel. */
export function kbProjection() {
  return { available: true, read_only: true, version: KB_VERSION, source: 'Bundled offline reference · no Minecraft server access',
    counts: { ...kbCounts, total: entries.size }, categories: [...KB_CATEGORIES],
    palettes: palettes.map(p => ({ id: p.id, title: p.title })),
    entries: [...entries.values()].map(({entry,summary}) => ({id:entry.id,title:entry.title,category:entry.category,
      version:KB_VERSION,summary,text:[entry.text,entry.notes,entry.block,entry.state_spec,
        ...Object.entries(entry.roles ?? {}).map(([role,ids]) => role + ': ' + ids.join(', ')),
        ...(entry.ingredients ?? []),...Object.values(entry.key ?? {}),
        ...(entry.states ?? []).map(s => s.name + ': ' + s.values.join(' | '))].filter(Boolean).join(' · ')})) };
}

/** Receipt payload for the Slow Loop `kb_search` / `kb_read` skills (host-local; never an adapter action). */
export function kbSkill(skill, args) {
  const started = performance.now();
  try {
    const allowed = skill === 'kb_search' ? ['q', 'category', 'k'] : ['id'];
    const short = (key, max) => args[key] === undefined || (typeof args[key] === 'string' && Buffer.byteLength(args[key]) <= max && !/[\x00-\x1f\x7f]/.test(args[key]));
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(k => !allowed.includes(k)) ||
        !short('q', 200) || !short('category', 24) || !short('id', 120) ||
        (args.k !== undefined && (!Number.isInteger(args.k) || args.k < 1 || args.k > 10)) ||
        (skill === 'kb_read' && typeof args.id !== 'string')) throw new RangeError('invalid KB arguments');
    if (skill === 'kb_search') {
      if (typeof args?.q !== 'string' && args?.category === undefined) throw new RangeError('kb_search needs q or category');
      const result = kbSearch({ q: args.q ?? '', category: args.category, k: args.k });
      return { source: KB_COGLET, result: { status: 'done', code: 'kb_searched', evidence: { ...result, ms: Math.round((performance.now() - started) * 100) / 100 } } };
    }
    if (skill === 'kb_read') {
      const read = kbRead(args?.id);
      return read.found
        ? { source: KB_COGLET, result: { status: 'done', code: 'kb_read', evidence: { entry: read.entry } } }
        : { source: KB_COGLET, result: { status: 'rejected', code: 'kb_not_found', evidence: { id: read.id, suggestions: read.suggestions } } };
    }
  } catch (error) {
    return { source: KB_COGLET, result: { status: 'rejected', code: 'kb_bad_request', evidence: { message: String(error.message).slice(0, 120) } } };
  }
  return { source: KB_COGLET, result: { status: 'rejected', code: 'kb_unknown_skill' } };
}
