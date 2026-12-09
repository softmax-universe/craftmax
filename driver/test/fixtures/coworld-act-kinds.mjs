// Provenance: softmax-universe/coworld-minecraft
// Pinned commit: f4af93966fa0dd5254a7bec93654a860419f3905
// https://github.com/softmax-universe/coworld-minecraft/tree/f4af93966fa0dd5254a7bec93654a860419f3905
// BASE_KINDS: bot/sdk/schema.js; SKILL_KINDS: bot/skills/index.js.
// SKILL_KINDS includes Object.assign(SKILL_ACTS, OSS_ACTS) from
// bot/skills/oss-acts.js, SKILL_ACTS.board, and ACT_PRIORITY ordering.
// Captured offline from that checkout: evaluated the actual skill tables and
// ordering with unrelated runtime imports stubbed (no skill bodies executed).
// No controls, GUI operations, model verbs, or inferred aliases are acts.
// coworld-minecraft bot/ is retired in favour of CraftMax for server-hosted worlds:
// https://github.com/softmax-universe/coworld-minecraft/blob/f4af93966fa0dd5254a7bec93654a860419f3905/docs/CRAFTMAX-MIGRATION.md
// Frozen naming reference, not a dependency to keep tracking.
// Deliberately vendored: tests need neither a sibling checkout nor the network.
export const UPSTREAM_SHA = 'f4af93966fa0dd5254a7bec93654a860419f3905';
export const BASE_KINDS = Object.freeze([
  'stop', 'walk_to', 'dig', 'place', 'open', 'craft', 'eat', 'sleep',
  'equip', 'transfer', 'inspect_recipe', 'burst',
]);
export const SKILL_KINDS = Object.freeze([
  'obtain', 'collect', 'smelt', 'window', 'attack', 'flee', 'defend',
  'pickup', 'query', 'plan_for', 'know', 'program', 'seal_liquid',
  'escape_liquid', 'dig_down', 'to_surface', 'break_at', 'store', 'take',
  'give', 'stay', 'place_on', 'torch', 'bed', 'blueprint', 'fill_area',
  'activate', 'board', 'stonecutter', 'write_sign', 'door', 'use_on',
  'till_sow', 'armor', 'discard', 'view_container', 'goto', 'follow',
  'look', 'explore', 'fish', 'pillar', 'bridge', 'harvest', 'breed',
  'shoot', 'shield', 'trade', 'reclaim', 'clear_area',
]);
export const ACT_KINDS = Object.freeze([...BASE_KINDS, ...SKILL_KINDS]);
