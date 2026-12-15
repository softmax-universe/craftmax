// Offline contract only. The caller, not this pure grader, authenticates RCON.
export const LIMITS = Object.freeze({ bytes: 65_536, inventory: 36, blocks: 512, ageMs: 5_000 });
const LOGS = new Set(['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak',
  'mangrove', 'cherry', 'pale_oak'].flatMap(wood =>
  [`minecraft:${wood}_log`, `minecraft:stripped_${wood}_log`]));
const id = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const position = (value, block = false) => object(value) && ['x', 'y', 'z'].every(axis =>
  typeof value[axis] === 'number' && Number.isFinite(value[axis]) &&
  Math.abs(value[axis]) <= (axis === 'y' ? 2048 : 30_000_000) &&
  (!block || Number.isInteger(value[axis])));
const key = p => `${p.x},${p.y},${p.z}`;
const failed = reason => ({ proof: 'contract-only', passed: false, reason,
  tasks: { joined: false, nearGold: false, logs: false, craftingTable: false } });

/**
 * gradeTutorial(trustedConfig, observationJson) -> deterministic contract result.
 * Never pass model/chat JSON as trusted observations. See README for trust boundary.
 */
export function gradeTutorial(config, observationJson) {
  if (!object(config) || !['actorId', 'worldId', 'runId', 'observerId'].every(k => id(config[k])) ||
      !position(config.gold, true) || !integer(config.requiredLogs, 1, 36 * 64) ||
      !integer(config.startedAtMs, 0, Number.MAX_SAFE_INTEGER) ||
      !integer(config.nowMs, config.startedAtMs, Number.MAX_SAFE_INTEGER)) return failed('invalid-config');
  // Check length before parsing; UTF-8 is at most four bytes per JS code point.
  if (typeof observationJson !== 'string' || observationJson.length > LIMITS.bytes ||
      new TextEncoder().encode(observationJson).length > LIMITS.bytes) return failed('oversized-or-missing');
  let snapshot;
  try { snapshot = JSON.parse(observationJson); } catch { return failed('invalid-json'); }
  if (!object(snapshot) || snapshot.version !== 1 || snapshot.source !== 'rcon' ||
      !['actorId', 'worldId', 'runId', 'observerId'].every(k => snapshot[k] === config[k])) {
    return failed('wrong-provenance');
  }
  if (!integer(snapshot.observedAtMs, config.startedAtMs, config.nowMs) ||
      config.nowMs - snapshot.observedAtMs > LIMITS.ageMs) return failed('stale-observation');
  if (!object(snapshot.body) || typeof snapshot.body.present !== 'boolean' ||
      !position(snapshot.body.position) || !Array.isArray(snapshot.inventory) ||
      snapshot.inventory.length > LIMITS.inventory || !Array.isArray(snapshot.blocks) ||
      snapshot.blocks.length > LIMITS.blocks) return failed('invalid-observation');
  const slots = new Set();
  let logs = 0;
  for (const item of snapshot.inventory) {
    if (!object(item) || !integer(item.slot, 0, 35) || slots.has(item.slot) ||
        !id(item.id) || !integer(item.count, 1, 64)) return failed('invalid-inventory');
    slots.add(item.slot);
    if (LOGS.has(item.id)) logs += item.count;
  }
  const cells = new Set();
  let gold = false;
  let table = false;
  for (const block of snapshot.blocks) {
    if (!object(block) || !position(block.position, true) || !id(block.id) ||
        cells.has(key(block.position))) return failed('invalid-blocks');
    cells.add(key(block.position));
    if (key(block.position) === key(config.gold) && block.id === 'minecraft:gold_block') gold = true;
    if (block.id === 'minecraft:crafting_table') table = true;
  }
  const joined = snapshot.body.present;
  const p = snapshot.body.position;
  const distance = Math.hypot(p.x - config.gold.x, p.y - config.gold.y, p.z - config.gold.z);
  const tasks = { joined, nearGold: joined && gold && distance <= 2,
    logs: joined && logs >= config.requiredLogs, craftingTable: joined && table };
  return { proof: 'contract-only', passed: Object.values(tasks).every(Boolean), reason: 'graded', tasks };
}
