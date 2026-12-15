// Pure offline scoring only: no act, runner, helper report, or world I/O.
import { isDeepStrictEqual } from 'node:util';

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v, fields) => object(v) && Object.keys(v).length === fields.length
  && fields.every(k => Object.hasOwn(v, k));
const id = v => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,127}$/.test(v);
const revision = v => Number.isSafeInteger(v) && v >= 0;
const every = (rows, predicate) => Array.from(rows).every(predicate);
const point = p => keys(p, ['x', 'y', 'z']) && ['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]))
  && Math.abs(p.x) < 30_000_000 && Math.abs(p.z) < 30_000_000 && p.y >= -64 && p.y <= 319;
const cell = p => `${p.x},${p.y},${p.z}`;
const position = b => ({ x: b.x, y: b.y, z: b.z });
const block = b => keys(b, ['x', 'y', 'z', 'name', 'properties']) && point(position(b))
  && typeof b.name === 'string' && /^minecraft:[a-z0-9_]{1,128}$/.test(b.name)
  && object(b.properties) && Object.keys(b.properties).length <= 32
  && Object.entries(b.properties).every(([k, v]) => /^[a-z0-9_]{1,64}$/.test(k)
    && typeof v === 'string' && /^[a-z0-9_]{1,64}$/.test(v));
const booleanProperty = (b, name, property) => b.name === name && ['true', 'false'].includes(b.properties[property]);

function validateConfig(c) {
  if (!keys(c, ['actorId', 'worldId', 'initialRevision', 'finalRevision', 'levers', 'lamp', 'box', 'hiddenRule'])
    || !id(c.actorId) || !id(c.worldId) || !revision(c.initialRevision) || !revision(c.finalRevision)
    || c.finalRevision <= c.initialRevision
    || !Array.isArray(c.levers) || c.levers.length !== 3 || !every(c.levers, point)
    || !point(c.lamp) || !Array.isArray(c.box) || c.box.length < 1 || c.box.length > 4096 || !every(c.box, point)
    || !Array.isArray(c.hiddenRule) || c.hiddenRule.length !== 3 || !every(c.hiddenRule, v => typeof v === 'boolean')) {
    throw new TypeError('invalid trusted redstone-blackbox configuration');
  }
  const cells = [...c.levers, c.lamp, ...c.box].map(cell);
  if (new Set(cells).size !== cells.length) throw new TypeError('overlapping arena cells');
  return new Set(cells);
}

function readSnapshot(s, c, expectedRevision, required) {
  if (!keys(s, ['actorId', 'worldId', 'revision', 'blocks']) || s.actorId !== c.actorId
    || s.worldId !== c.worldId || s.revision !== expectedRevision
    || !Array.isArray(s.blocks) || s.blocks.length !== required.size) return null;
  const rows = new Map();
  for (const b of s.blocks) {
    if (!block(b) || !required.has(cell(b)) || rows.has(cell(b))) return null;
    rows.set(cell(b), b);
  }
  return rows;
}

/**
 * Grade trusted, independently captured initial/final snapshots, never helper projections.
 * The caller owns capture authenticity and pins actor/world and BOTH revisions in config.
 * Revisions are monotonic nonnegative safe integers scoped to that world/capture stream.
 * `levers` order binds the three booleans in the private grader-only `hiddenRule`.
 * `box` enumerates every integrity cell (including protected circuitry if appropriate).
 * Both snapshots must cover exactly the lever/lamp/box union; missing reads are unknown,
 * not air. Coordinates target the Java overworld (-64..319). Block properties are full
 * string-valued server states; box comparisons include all properties, order-insensitively.
 * This detects final-state tampering, not break-and-restore between snapshots.
 */
export function gradeRedstoneBlackbox({ config: c, initial, final }) {
  const required = validateConfig(c);
  const before = readSnapshot(initial, c, c.initialRevision, required);
  const after = readSnapshot(final, c, c.finalRevision, required);
  const unknown = reason => ({ status: 'unknown', passed: false, reward: 0,
    subRewards: { levers: null, lamp: null, box: null }, reasons: [reason], evidence: 'offline-snapshot' });
  if (!before || !after) return unknown('invalid-or-incomplete-snapshot');
  // A corrupt/misconfigured baseline cannot establish integrity or a valid puzzle.
  if (!c.levers.every(p => booleanProperty(before.get(cell(p)), 'minecraft:lever', 'powered'))
    || !booleanProperty(before.get(cell(c.lamp)), 'minecraft:redstone_lamp', 'lit')
    || c.box.some(p => ['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air',
      'minecraft:water', 'minecraft:lava'].includes(before.get(cell(p)).name))) return unknown('invalid-initial-arena');
  if (c.levers.some(p => {
    const b = after.get(cell(p));
    return b.name === 'minecraft:lever' && !booleanProperty(b, 'minecraft:lever', 'powered');
  }) || (after.get(cell(c.lamp)).name === 'minecraft:redstone_lamp'
    && !booleanProperty(after.get(cell(c.lamp)), 'minecraft:redstone_lamp', 'lit'))) {
    return unknown('missing-final-state');
  }
  const levers = c.levers.every((p, i) => {
    const b = after.get(cell(p));
    return booleanProperty(b, 'minecraft:lever', 'powered') && b.properties.powered === String(c.hiddenRule[i]);
  });
  const lamp = booleanProperty(after.get(cell(c.lamp)), 'minecraft:redstone_lamp', 'lit')
    && after.get(cell(c.lamp)).properties.lit === 'true';
  const box = c.box.every(p => isDeepStrictEqual(before.get(cell(p)), after.get(cell(p))));
  const subRewards = { levers: Number(levers), lamp: Number(lamp), box: Number(box) };
  const passed = levers && lamp && box;
  return { status: passed ? 'complete' : 'incomplete', passed, reward: passed ? 1 : 0,
    subRewards, reasons: Object.keys(subRewards).filter(k => !subRewards[k]), evidence: 'offline-snapshot' };
}
