// Trusted operator configuration, never wire args or upstream solver authority.
// Operation opt-in remains mandatory even when a wider profile is selected.
const profiles = Object.freeze({ 'smelt-inputs-v2': 'mc.smelt', 'craft-table-v2': 'mc.craft', 'harvest-reach-v2': 'mc.harvest', 'till-sow-reach-v2': 'mc.till_sow', 'harvest-replant-v2': 'mc.harvest', 'attack-mobile-v2': 'mc.attack' });
export function checkedSurvivalProfiles(value = [], ops = []) {
  if (!Array.isArray(value) || value.some(p => typeof p !== 'string' || !Object.hasOwn(profiles, p) || !ops.includes(profiles[p]))) {
    throw new Error('unknown survival profile or missing operation opt-in');
  }
  return Object.freeze([...new Set(value)]);
}
const ores = Object.freeze({ raw_iron: 'iron_ingot', raw_gold: 'gold_ingot', raw_copper: 'copper_ingot' });
const extra = Object.freeze({
  sand: 'glass', cobblestone: 'stone', stone: 'smooth_stone', clay_ball: 'brick', clay: 'terracotta',
  beef: 'cooked_beef', porkchop: 'cooked_porkchop', chicken: 'cooked_chicken', mutton: 'cooked_mutton',
  rabbit: 'cooked_rabbit', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato',
});
export function smeltOutput(item, selected = []) {
  if (typeof item !== 'string' || !item.startsWith('minecraft:')) return undefined;
  const name = item.slice(10);
  const output = Object.hasOwn(ores, name) ? ores[name] : selected.includes('smelt-inputs-v2') && Object.hasOwn(extra, name) ? extra[name] : undefined;
  return output ? `minecraft:${output}` : undefined;
}
