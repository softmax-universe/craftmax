// Retrieval is prompt context, never authorization or an intent router.
import { skills, loadPhraseIndex } from './library.mjs';
import { skillRequirements } from './capabilities.mjs';
const descriptions = Object.freeze({
  'build-shelter': 'Build a floor, wall, hut or pillar from gathered blocks.',
  'gather-wood': 'Gather wood logs for building and tools.',
  'go-to': 'Navigate to coordinates or an owner player.',
  'follow-friend': 'Follow the owner for a bounded time, or stop following.',
  unstick: 'Escape a stuck position with bounded navigation attempts.',
  'scout-stash': 'Stash items in a chest or fetch items from a chest.',
  haul: 'Haul a requested item count from a source chest to a destination chest.',
  'craft-tools': 'Craft wooden, stone, iron or diamond tools.',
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
export function skillIndex({ library = skills, paramsBySkill = {} } = {}) {
  return Object.keys(library).sort().map(id => {
    const description = library[id].description ?? descriptions[id];
    const requiredOps = skillRequirements(id, paramsBySkill[id], library);
    if (typeof description !== 'string' || !description.trim() || !requiredOps) throw new Error(`missing skill metadata: ${id}`);
    const reads = id === 'haul' ? ['mc.view_container'] : [];
    return { id, description: description.replace(/\s+/g, ' ').slice(0, 240), requiredOps: [...new Set([...requiredOps, ...reads])].sort() };
  });
}
export function retrieveSkills(instruction, { advertisedOps = [], limit = 3, library = skills, paramsBySkill = {} } = {}) {
  if (typeof instruction !== 'string' || instruction.length > 4096 || !Number.isInteger(limit) || limit < 1 || limit > 8) throw new Error('bounded instruction and retrieval limit 1..8 required');
  const query = tokens(instruction), available = new Set(advertisedOps);
  const phrases = library === skills ? loadPhraseIndex() : [];
  return skillIndex({ library, paramsBySkill }).filter(entry => entry.requiredOps.every(op => available.has(op))).map(entry => {
    const words = tokens(`${entry.id} ${entry.description} ${phrases.filter(p => p.skill === entry.id).map(p => p.phrase).join(' ')}`);
    const score = [...query].filter(word => words.has(word) && !['a', 'the', 'to', 'or', 'and', 'for', 'with', 'from', 'in', 'of'].includes(word)).length;
    return { ...entry, score };
  }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
}
