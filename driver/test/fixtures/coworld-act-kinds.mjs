// Provenance: softmax-universe/coworld-minecraft
// Pinned commit: 5effc0c6668f554775ab3b50255d4ef414305e9a
// https://github.com/softmax-universe/coworld-minecraft/tree/5effc0c6668f554775ab3b50255d4ef414305e9a
// BASE_KINDS: bot/sdk/schema.js; SKILL_KINDS: bot/skills/index.js.
// SKILL_KINDS includes Object.assign(SKILL_ACTS, OSS_ACTS) from
// bot/skills/oss-acts.js, SKILL_ACTS.board, and ACT_PRIORITY ordering.
// Captured offline from that checkout: evaluated the actual skill tables and
// ordering with unrelated runtime imports stubbed (no skill bodies executed).
// No controls, GUI operations, model verbs, or inferred aliases are acts.
// Deliberately vendored: tests need neither a sibling checkout nor the network.
export const UPSTREAM_SHA = '5effc0c6668f554775ab3b50255d4ef414305e9a';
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
