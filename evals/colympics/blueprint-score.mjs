// Pure offline seam. Trust is established by the caller, not by source labels.
export const BLUEPRINT_VERSION = 'colympics-blueprint/v1';
export const BLUEPRINT_LIMITS = Object.freeze({ cells: 9, dimension: 3, ticks: 12000 });
const scope = ['actorId', 'worldId', 'dimension', 'connectionId', 'runId', 'courseId'];
const colors = ['red', 'blue', 'lime', 'yellow'].map(c => `minecraft:${c}_wool`);
const fail = () => { throw new TypeError('blueprint-score: invalid input'); };
function fields(v, names) {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(v))) fail();
  const own = Reflect.ownKeys(v);
  if (own.length !== names.length || own.some(k => !names.includes(k))) fail();
  for (const k of names) if (!Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), 'value')) fail();
}
function array(v, cap) {
  if (!Array.isArray(v) || v.length > cap || Reflect.ownKeys(v).length !== v.length + 1) fail();
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !Object.hasOwn(d, 'value')) fail();
  }
}
const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(v);
const samePoint = (a, b) => ['x', 'y', 'z'].every(k => a[k] === b[k]);
function point(v) {
  fields(v, ['x', 'y', 'z']);
  if (!int(v.x, -30000000, 30000000) || !int(v.y, -64, 319) || !int(v.z, -30000000, 30000000)) fail();
}
function region(v) {
  fields(v, ['width', 'height', 'depth']);
  // Bound dimensions and volume before building a map or enumerating cells.
  if (!['width', 'height', 'depth'].every(k => int(v[k], 1, BLUEPRINT_LIMITS.dimension)) ||
      v.width * v.height * v.depth > BLUEPRINT_LIMITS.cells) fail();
}
const sameRegion = (a, b) => ['width', 'height', 'depth'].every(k => a[k] === b[k]);
function block(c) {
  if (typeof c.block !== 'string' || !/^minecraft:[a-z0-9_]{1,64}$/.test(c.block)) fail();
  const s = c.state;
  if (!s || typeof s !== 'object' || Array.isArray(s) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(s))) fail();
  const ks = Reflect.ownKeys(s);
  if (ks.length > 16) fail();
  for (const k of ks) {
    const d = Object.getOwnPropertyDescriptor(s, k);
    if (typeof k !== 'string' || !/^[a-z0-9_]{1,32}$/.test(k) || !Object.hasOwn(d, 'value') ||
        typeof d.value !== 'string' || !/^[a-z0-9_]{1,32}$/.test(d.value)) fail();
  }
}
const result = (status, reason, initialCorrect = null, finalCorrect = null, targetCount = null) =>
  ({ version: BLUEPRINT_VERSION, proof: 'offline', status, completed: status === 'pass',
    reason, initialCorrect, finalCorrect, targetCount, physicalExecution: 'unverified' });

/** Trusted collector snapshots only; never combines partial scans or sorts evidence. */
export function scoreBlueprint(input) {
  fields(input, ['version', 'fixture', 'observations']);
  if (input.version !== BLUEPRINT_VERSION) return result('unsupported', 'unsupported_contract');
  const f = input.fixture;
  fields(f, ['id', ...scope, 'level', 'origin', 'region', 'orientation', 'startTick', 'deadlineTick', 'plan']);
  for (const k of ['id', ...scope]) if (!id(f[k])) fail();
  if (!int(f.level, 1, 3) || !int(f.startTick, 0, Number.MAX_SAFE_INTEGER) ||
      !int(f.deadlineTick, 0, Number.MAX_SAFE_INTEGER) || f.deadlineTick <= f.startTick ||
      f.deadlineTick - f.startTick > BLUEPRINT_LIMITS.ticks) fail();
  point(f.origin); region(f.region);
  if (f.orientation !== 'original' || !samePoint(f.origin, { x: 3, y: 96, z: 1 }) ||
      !sameRegion(f.region, { width: 3, height: f.level, depth: 1 }))
    return result('unsupported', 'unsupported_layout');
  array(f.plan, BLUEPRINT_LIMITS.cells);
  const expected = new Map();
  for (let y = 0; y < f.level; y++) for (let x = 0; x < 3; x++)
    expected.set(y * 3 + x, y === 0 && x === 1 && f.level >= 2 ? 'minecraft:air' : null);
  const indices = new Set();
  for (const p of f.plan) {
    fields(p, ['index', 'color']);
    if (!int(p.index, 0, f.level * 3 - 1) || !int(p.color, 0, Math.min(4, f.level + 1) - 1) ||
        expected.get(p.index) === 'minecraft:air' || indices.has(p.index)) fail();
    indices.add(p.index); expected.set(p.index, colors[p.color]);
  }
  array(input.observations, 2);
  const scans = [], ids = new Set();
  let prior = f.startTick - 1;
  for (let i = 0; i < input.observations.length; i++) {
    const o = input.observations[i];
    fields(o, ['phase', 'fixtureId', ...scope, 'origin', 'region', 'tick', 'evidenceId', 'source', 'complete', 'cells']);
    if (o.phase !== ['initial', 'final'][i] || o.fixtureId !== f.id || scope.some(k => o[k] !== f[k]) ||
        o.source !== 'trusted-world-observer/v1' || !id(o.evidenceId) || ids.has(o.evidenceId) ||
        !int(o.tick, f.startTick, f.deadlineTick) || o.tick <= prior || typeof o.complete !== 'boolean') fail();
    point(o.origin); region(o.region);
    if (!samePoint(o.origin, f.origin) || !sameRegion(o.region, f.region)) fail();
    if (i === 0 && o.tick !== f.startTick) fail();
    ids.add(o.evidenceId); prior = o.tick;
    array(o.cells, BLUEPRINT_LIMITS.cells);
    const cells = new Map();
    for (const c of o.cells) {
      fields(c, ['x', 'y', 'z', 'block', 'state']); point({ x: c.x, y: c.y, z: c.z }); block(c);
      if (c.x < f.origin.x || c.x >= f.origin.x + 3 || c.y < f.origin.y ||
          c.y >= f.origin.y + f.level || c.z !== f.origin.z) fail();
      const index = (c.y - f.origin.y) * 3 + c.x - f.origin.x;
      if (cells.has(index)) fail();
      cells.set(index, c);
    }
    scans.push({ measured: o.complete && cells.size === expected.size, cells });
  }
  if ([...expected.values()].includes(null)) return result('unknown', 'missing_plan');
  if (scans.length !== 2 || scans.some(s => !s.measured)) return result('unknown', 'incomplete_scan');
  const exact = (c, material) => c.block === material && Reflect.ownKeys(c.state).length === 0;
  // Original open() reset: target cells are glass, including no hidden pre-built wool.
  if ([...expected].some(([k, b]) => !exact(scans[0].cells.get(k),
      b === 'minecraft:air' ? b : 'minecraft:white_stained_glass')))
    return result('unknown', 'unverified_initial_layout');
  const count = s => [...expected].filter(([k, b]) => exact(s.cells.get(k), b)).length;
  const initialCorrect = count(scans[0]), finalCorrect = count(scans[1]);
  const pass = finalCorrect === expected.size;
  return result(pass ? 'pass' : 'failure', pass ? 'exact_final_blueprint' : 'blueprint_mismatch',
    initialCorrect, finalCorrect, expected.size);
}
