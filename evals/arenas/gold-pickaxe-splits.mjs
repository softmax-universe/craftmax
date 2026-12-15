// Offline proof only. This module performs no I/O and does not authenticate its caller.
export const GOLD_PICKAXE_SPLITS_VERSION = 'gold-pickaxe-splits/v1';
export const GOLD_PICKAXE_LIMITS = Object.freeze({ observations: 10000, entries: 256 });
const woods = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak'];
const item = name => `minecraft:${name}`;
const rung = (id, names = [id], world = []) => Object.freeze({
  id, inventory: Object.freeze(names.map(item)), world: Object.freeze(world.map(item)),
});
// Explicit v1 vocabulary: no tags, substring matching, recipes, or inferred prerequisites.
// Nether stems, stripped logs, raw metals and deepslate ores are deliberately enumerated.
export const GOLD_PICKAXE_MILESTONES = Object.freeze([
  rung('log', [...woods.flatMap(w => [`${w}_log`, `${w}_wood`, `stripped_${w}_log`, `stripped_${w}_wood`]),
    'crimson_stem', 'warped_stem', 'crimson_hyphae', 'warped_hyphae',
    'stripped_crimson_stem', 'stripped_warped_stem', 'stripped_crimson_hyphae', 'stripped_warped_hyphae']),
  rung('planks', [...woods, 'bamboo', 'crimson', 'warped'].map(w => `${w}_planks`)),
  rung('crafting_table', ['crafting_table'], ['crafting_table']),
  rung('wooden_pickaxe'), rung('cobblestone'), rung('stone_pickaxe'),
  rung('iron_ore', ['iron_ore', 'deepslate_iron_ore', 'raw_iron']),
  rung('furnace', ['furnace'], ['furnace']), rung('iron_ingot'), rung('iron_pickaxe'), rung('diamond'),
  rung('gold_ore', ['gold_ore', 'deepslate_gold_ore', 'raw_gold']), rung('gold_ingot'), rung('golden_pickaxe'),
]);
const fail = message => { throw new TypeError(`gold-pickaxe-splits: ${message}`); };
function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label} must be a record`);
}
function keys(value, allowed, label) {
  record(value, label);
  for (const key of Reflect.ownKeys(value)) {
    if (!allowed.includes(key)) fail(`${label}: unexpected field ${String(key)}`);
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!Object.hasOwn(d, 'value')) fail(`${label}: accessor not allowed`);
  }
  for (const key of allowed) if (!Object.hasOwn(value, key)) fail(`${label}: missing ${key}`);
}
function identity(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:/-]{1,128}$/.test(value)) fail(`invalid ${label}`);
}
function tick(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`invalid ${label}`);
}
function counts(value, label) {
  if (value === null) return null;
  record(value, label);
  const names = Reflect.ownKeys(value);
  if (names.length > GOLD_PICKAXE_LIMITS.entries) fail(`${label} too large`);
  const result = Object.create(null);
  for (const name of names) {
    if (typeof name !== 'string' || !/^minecraft:[a-z0-9_]{1,80}$/.test(name)) fail(`invalid ${label} item`);
    const d = Object.getOwnPropertyDescriptor(value, name);
    if (!Object.hasOwn(d, 'value') || !Number.isSafeInteger(d.value) || d.value < 0 || d.value > 2147483647) {
      fail(`invalid ${label} count`);
    }
    result[name] = d.value;
  }
  return result;
}
const canonical = value => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Contract v1: caller supplies trusted, complete-per-channel snapshots, never helper prose.
 * `world` counts only actor-attributed placed stations, NOT nearby/pre-existing quarry blocks.
 * Null channel = unmeasured; {} = a measured empty channel. Every observation is scoped and
 * has a unique evidenceId. Same-tick snapshots may complement null channels but cannot disagree.
 * endTick null means ongoing capture. Closed capture failure means "not observed", not proof
 * an item never existed between samples. Unknown means incomplete relevant channel coverage;
 * unmeasured means no relevant channel was read. A positive witness always survives removal.
 * Ticks are absolute simulation ticks; elapsedTicks is relative to startTick, never wall time.
 */
export function scoreGoldPickaxeSplits(input) {
  keys(input, ['version', 'actorId', 'worldId', 'runId', 'startTick', 'endTick', 'observations'], 'input');
  if (input.version !== GOLD_PICKAXE_SPLITS_VERSION) fail('unsupported version');
  for (const key of ['actorId', 'worldId', 'runId']) identity(input[key], key);
  tick(input.startTick, 'startTick');
  if (input.endTick !== null) {
    tick(input.endTick, 'endTick');
    if (input.endTick < input.startTick) fail('endTick precedes startTick');
  }
  if (!Array.isArray(input.observations) || input.observations.length > GOLD_PICKAXE_LIMITS.observations) {
    fail('observations must be a bounded array');
  }
  const first = new Map();
  const measured = new Map(GOLD_PICKAXE_MILESTONES.map(m => [m.id, 0]));
  const incomplete = new Set();
  const ids = new Set();
  let priorTick = input.startTick;
  let sameTick = new Map();
  for (const observation of input.observations) {
    keys(observation, ['tick', 'actorId', 'worldId', 'runId', 'source', 'evidenceId', 'inventory', 'world'], 'observation');
    tick(observation.tick, 'observation tick');
    if (observation.tick < priorTick || (input.endTick !== null && observation.tick > input.endTick)) {
      fail('unsorted or out-of-window observation');
    }
    for (const key of ['actorId', 'worldId', 'runId']) {
      if (observation[key] !== input[key]) fail(`foreign ${key}`);
    }
    if (observation.source !== 'trusted-world-observer/v1') fail('untrusted source');
    identity(observation.evidenceId, 'evidenceId');
    if (ids.has(observation.evidenceId)) fail('duplicate evidenceId');
    ids.add(observation.evidenceId);
    if (observation.tick !== priorTick) sameTick = new Map();
    priorTick = observation.tick;
    const channels = {
      inventory: counts(observation.inventory, 'inventory'), world: counts(observation.world, 'world'),
    };
    for (const [channel, value] of Object.entries(channels)) {
      if (value === null) continue;
      const encoded = canonical(value);
      if (sameTick.has(channel) && sameTick.get(channel) !== encoded) fail('conflicting same-tick provenance');
      sameTick.set(channel, encoded);
    }
    for (const milestone of GOLD_PICKAXE_MILESTONES) {
      const relevant = milestone.world.length ? ['inventory', 'world'] : ['inventory'];
      if (relevant.some(c => channels[c] !== null)) measured.set(milestone.id, measured.get(milestone.id) + 1);
      if (relevant.some(c => channels[c] === null)) incomplete.add(milestone.id);
      const holds = relevant.some(c => channels[c] !== null && milestone[c].some(name => (channels[c][name] ?? 0) > 0));
      if (holds && !first.has(milestone.id)) first.set(milestone.id, {
        tick: observation.tick, elapsedTicks: observation.tick - input.startTick, evidenceId: observation.evidenceId,
      });
    }
  }
  const milestones = GOLD_PICKAXE_MILESTONES.map(({ id }) => {
    const witness = first.get(id);
    const status = witness ? 'achieved' : measured.get(id) === 0 ? 'unmeasured'
      : input.endTick === null || incomplete.has(id) ? 'unknown' : 'failure';
    return { id, status, tick: witness?.tick ?? null, elapsedTicks: witness?.elapsedTicks ?? null,
      evidenceId: witness?.evidenceId ?? null };
  });
  const achieved = milestones.filter(m => m.status === 'achieved').length;
  const status = achieved === milestones.length ? 'pass'
    : milestones.some(m => m.status === 'failure') ? 'failure'
      : milestones.every(m => m.status === 'unmeasured') ? 'unmeasured' : 'unknown';
  return { version: GOLD_PICKAXE_SPLITS_VERSION, proof: 'offline', actorId: input.actorId,
    worldId: input.worldId, runId: input.runId, status, achieved, total: milestones.length, milestones };
}
