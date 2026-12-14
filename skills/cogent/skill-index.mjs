// Retrieval is prompt context, never authorization or an intent router.
import { skills, loadPhraseIndex } from './library.mjs';
import { skillRequirements } from './capabilities.mjs';
const descriptions = Object.freeze({
  'build-shelter': 'Build a floor, wall, hut or pillar from gathered blocks.',
  'gather-wood': 'Gather wood logs for building and tools.',
  'go-to': 'Navigate to coordinates or an owner player.',
  'mark-worksite': 'Remember the current observed worksite endpoint; requires trusted world, owner epochs and claim observations.',
  'return-route': 'Return to a fresh owner/world-bound worksite endpoint using goto, not a recorded path.',
  'follow-friend': 'Follow the owner for a bounded time, or stop following.',
  unstick: 'Escape a stuck position with bounded navigation attempts.',
  'scout-stash': 'Stash items in a chest or fetch items from a chest.',
  haul: 'Haul a requested item count from a source chest to a destination chest.',
  'sort-chests': 'Sort items from a source chest into category-specific destination chests.',
  'farm-and-replant': 'Harvest mature crops, replant empty farmland and deposit surplus food into nearby chests.',
  'fell-and-replant': 'Fell a bounded visible tree and replant a matching sapling on its cleared stump.',
  'craft-tools': 'Craft wooden, stone, iron or diamond tools.',
  'make-torches': 'Reach bounded carried torch stock using carried sticks and coal or charcoal only; no gathering or placement.',
  'mine-stone': 'Mine stone and gather cobblestone with a suitable pickaxe.',
  'mine-iron': 'Mine iron ore and optionally smelt iron ingots.',
  'mine-down-safely': 'Descend safely toward a requested mining depth.',
  delve: 'Progress through mining and crafting to diamonds or a diamond pickaxe.',
  'tech-tree': 'Advance the tool technology tree to a requested pickaxe or diamond.',
  'prepare-for-night': 'Prepare a shelter and food before night, then sleep.',
  'eat-when-hungry': 'Eat carried food when hunger falls below a threshold.',
  'get-food': 'Harvest crops, cook meat or sow seeds for food.',
  'fight-hostile': 'Fight a visible hostile creature, never a player or pet.',
  'flee-and-return': 'Flee danger and return after recovering.',
  'guard-friend': 'Guard the owner against nearby hostile creatures or stop guarding.',
  seal_lava: 'Seal visible lava or water with carried blocks.',
});
const tokens = text => new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
// Index distinct strategies rather than attributing every branch to default capabilities.
const variants = Object.freeze({
  'get-food': [
    { params: { how: 'harvest' }, description: 'Harvest crops for food.' },
    { params: { how: 'cook' }, description: 'Cook meat for food.' },
    { params: { how: 'sow' }, description: 'Sow seeds to grow food crops.' },
  ],
  'follow-friend': [
    { params: {}, description: 'Follow the owner for a bounded time.' },
    { params: { stop: true }, description: 'Stop following the owner.' },
  ],
  'guard-friend': [
    { params: {}, description: 'Guard the owner against nearby hostile creatures.' },
    { params: { stop: true }, description: 'Stop guarding the owner.' },
  ],
  'scout-stash': [
    { params: { mode: 'stash' }, description: 'Stash items in a chest.' },
    { params: { mode: 'fetch' }, description: 'Fetch items from a chest.' },
  ],
});
function metadata(id, library, params, description) {
  const requiredOps = skillRequirements(id, params, library);
  if (typeof description !== 'string' || !description.trim() || !requiredOps) throw new Error(`missing skill metadata: ${id}`);
  const reads = id === 'haul' ? ['mc.view_container'] : id === 'eat-when-hungry' ? ['mc.survival'] : [];
  return { id, description: description.replace(/\s+/g, ' ').slice(0, 240), requiredOps: [...new Set([...requiredOps, ...reads])].sort(), requiredReads: reads };
}
export function skillIndex({ library = skills, paramsBySkill = {} } = {}) {
  return Object.keys(library).sort().map(id => {
    const params = paramsBySkill[id] ?? {};
    const selected = variants[id]?.find(v => Object.keys(v.params).length && Object.entries(v.params).every(([key, value]) => params[key] === value)) ?? variants[id]?.[0];
    return metadata(id, library, params, selected?.description ?? library[id].description ?? descriptions[id]);
  });
}
export function retrieveSkills(instruction, { advertisedOps = [], advertisedReads = [], limit = 3, library = skills, paramsBySkill = {} } = {}) {
  if (typeof instruction !== 'string' || instruction.length > 4096 || !Number.isInteger(limit) || limit < 1 || limit > 8) throw new Error('bounded instruction and retrieval limit 1..8 required');
  const query = tokens(instruction), available = new Set(advertisedOps);
  const reads = new Set(advertisedReads);
  const phrases = library === skills ? loadPhraseIndex() : [];
  const entries = skillIndex({ library, paramsBySkill }).flatMap(entry => variants[entry.id] && !Object.hasOwn(paramsBySkill, entry.id)
    ? variants[entry.id].map(v => ({ ...metadata(entry.id, library, v.params, v.description), params: v.params })) : [entry]);
  // These shipped strategies require goal=descend (and delve also targeted
  // torch placement), neither expressible by the canonical mc.* contract.
  // Operation-name presence is insufficient; keep them indexed, not recommended.
  const ranked = entries.filter(entry => !['mine-down-safely', 'delve'].includes(entry.id)
    && entry.requiredOps.every(op => entry.requiredReads.includes(op) ? (op === 'mc.survival' ? available.has(op) : reads.has(op)) : available.has(op))).map(entry => {
    // Shared phrase headers describe all branches and would leak unavailable strategies.
    const words = tokens(`${entry.id} ${entry.description} ${variants[entry.id] ? '' : phrases.filter(p => p.skill === entry.id).map(p => p.phrase).join(' ')}`);
    const score = [...query].filter(word => words.has(word) && !['a', 'the', 'to', 'or', 'and', 'for', 'with', 'from', 'in', 'of'].includes(word)).length;
    return { ...entry, score };
  }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const unique = new Map();
  for (const entry of ranked) if (!unique.has(entry.id)) unique.set(entry.id, entry);
  return [...unique.values()].slice(0, limit);
}
