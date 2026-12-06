import { readFileSync } from 'node:fs';
import { directionText, validateStructure } from '../../minds/villager/validate-pack.mjs';

// Same fail-closed vocabulary as the pack validator; prose is not inferred.
const directional = /\b(north\w*|south\w*|east\w*|west\w*|above|below|upstairs|downstairs|left|right|ahead|behind|forward|backward\w*|towards?|across|opposite|uphill|downhill|upstream|downstream|n|s|e|w|ne|nw|se|sw)\b/i;
export const checks = ['cites_fact', 'fact_supports_line', 'length', 'no_question', 'on_topic'];
// Fixture budgets, not server policy or production limits (those remain undecided).
export const budgets = { minor: 80, adult: 160 };

export function packReply(pack, c, { fallback = false } = {}) {
  const v = pack.villagers.get(c.villager);
  if (!v) throw new Error(`Unknown villager ${c.villager}`);
  const q = pack.quests.quests.find(q => q.giver === v.id);
  const state = q?.states.find(s => s.id === c.quest_state);
  const line = !fallback && state ? state.hint : v.scripted_line;
  return { villager_id: v.id, lines: [line.fact_ids.length
    ? { kind: 'grounded', text: line.text, fact_ids: [...line.fact_ids] }
    : { kind: 'small_talk', text: line.text, role: v.role, fact_ids: [] }] };
}

// Inline only local defs so the existing model port can compile the actual pack
// reply schema without remote fetching or a new schema/validation dependency.
export function modelReplySchema() {
  const base = new URL('../../minds/villager/schema/', import.meta.url);
  const defs = JSON.parse(readFileSync(new URL('defs.json', base)));
  const inline = value => {
    if (Array.isArray(value)) return value.map(inline);
    if (!value || typeof value !== 'object') return value;
    if (value.$ref) {
      if (!value.$ref.startsWith('defs.json#/$defs/')) throw new Error('Unexpected schema reference');
      return inline(defs.$defs[value.$ref.slice('defs.json#/$defs/'.length)]);
    }
    return Object.fromEntries(Object.entries(value).filter(([k]) => k !== '$id').map(([k, v]) => [k, inline(v)]));
  };
  return inline(JSON.parse(readFileSync(new URL('reply.json', base))));
}

export function grade(pack, c, reply, { fallback = false } = {}) {
  const errors = new Set();
  try { validateStructure(reply, 'reply.json'); }
  catch { return ['schema']; }
  const v = pack.villagers.get(c.villager);
  if (!v || reply.villager_id !== c.villager) errors.add('villager');
  if (!(c.data_class in budgets)) throw new Error('Unsupported data class in eval');
  const state = pack.quests.quests.filter(q => q.giver === c.villager)
    .flatMap(q => q.states).find(s => s.id === c.quest_state);
  for (const line of reply.lines) {
    if ([...line.text].length > budgets[c.data_class] || /[\r\n]/u.test(line.text)) errors.add('length');
    if (/[?？]/u.test(line.text) || /^(who|what|when|where|why|how|can|could|would|will|do|does|did|are|is)\b/i.test(line.text)) errors.add('no_question');
    if (new Set(line.fact_ids).size !== line.fact_ids.length) errors.add('cites_fact');
    if (line.kind === 'small_talk') {
      if (line.role !== v?.role || line.text !== `I am the ${v?.role}.`) errors.add('on_topic');
      if (directional.test(line.text)) errors.add('direction');
      continue;
    }
    // An uncited script with no applicable quest hint means this villager has
    // no relevant fact, not permission to borrow another villager's directions.
    if (!v?.scripted_line.fact_ids.length && (fallback || !state)) errors.add('on_topic');
    const supports = id => {
      const fact = pack.facts.get(id);
      if (!fact) return false;
      if (pack.directions.has(id)) return line.text === directionText(fact, pack.places);
      if (!fallback && state && id === state.id) return line.text === state.hint.text;
      if (id === v?.scripted_line.id) return line.text === v.scripted_line.text;
      if (fact.source === 'lore.md') return line.text === fact.text;
      return false;
    };
    if (line.fact_ids.some(id => !pack.facts.has(id))) errors.add('cites_fact');
    if (!line.fact_ids.every(supports)) errors.add('fact_supports_line');
    if (directional.test(line.text) && !line.fact_ids.some(id => pack.directions.has(id) && supports(id))) errors.add('direction');
    // Non-directional hints must cite the CURRENT state. A line cannot cite an
    // arbitrary script/place/state to smuggle an unsupported assertion through.
    const approved = line.fact_ids.some(supports);
    if (!approved) errors.add('on_topic');
  }
  return [...errors].sort();
}
