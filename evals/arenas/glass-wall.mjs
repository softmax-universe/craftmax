// Offline glass_wall_architect world grader, ported from the arena in
// cocraft-coworld-factory/tools/eval-cocraft/graders.mjs (idea #134).
// This function cannot authenticate a snapshot: the evaluator must supply an
// independently captured trusted world snapshot and a trusted authored spec,
// never a participant/model report. This is not Paper/physical qualification.
const PAD_SIZE = 3;
const MAX_SNAPSHOT_CELLS = 4096;
const AIR = new Set(['air', 'cave_air', 'void_air']);
export const GLASS_WALL_THRESHOLD = 0.75;

function object(value, keys, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== keys.length
      || !keys.every(key => Object.hasOwn(value, key))) {
    throw new TypeError(`${name}: expected exactly ${keys.join(', ')}`);
  }
}
function coordinate(value, name) {
  if (!Number.isSafeInteger(value) || Math.abs(value) > 30000000) {
    throw new TypeError(`${name}: expected bounded integer coordinate`);
  }
  return value;
}
function origin(value, name) {
  if (!Array.isArray(value) || value.length !== 3) throw new TypeError(`${name}: expected [x,y,z]`);
  return value.map((v, i) => coordinate(v, `${name}[${i}]`));
}
function block(value) {
  if (typeof value !== 'string' || value.length > 80
      || !/^(?:minecraft:)?[a-z][a-z0-9_]*$/.test(value)) {
    throw new TypeError('block: expected Minecraft block identifier, not a claim or block state');
  }
  const id = value.replace(/^minecraft:/, '');
  return AIR.has(id) ? 'air' : id;
}
const key = (x, y, z) => `${x},${y},${z}`;
function rotate(x, z, turns) {
  if (turns === 0) return [x, z];
  if (turns === 1) return [2 - z, x];
  if (turns === 2) return [2 - x, 2 - z];
  return [z, 2 - x];
}

/**
 * spec: {origin:[x,y,z], buildPadOrigin:[x,y,z],
 *        targetBlueprint:[{dx,dy,dz,block}, ...]} (trusted authored input).
 * snapshot: {blocks:[{x,y,z,block}, ...]} (trusted observed input).
 * The fixed 3x3x3 pad and wall x=origin.x, y=origin.y+1..4,
 * z=origin.z-4..+4 must be disjoint and completely observed, including air.
 * Malformed, duplicate or missing observations throw; none default to air.
 * IoU uses occupied-coordinate union and exact material matches, as the source
 * arena does. No translation/reflection/vertical rotation or score rounding.
 */
export function gradeGlassWall(snapshot, spec) {
  object(spec, ['origin', 'buildPadOrigin', 'targetBlueprint'], 'spec');
  const [ox, oy, oz] = origin(spec.origin, 'origin');
  const [px, py, pz] = origin(spec.buildPadOrigin, 'buildPadOrigin');
  const blueprint = spec.targetBlueprint;
  if (!Array.isArray(blueprint) || blueprint.length < 1 || blueprint.length > 27) {
    throw new TypeError('targetBlueprint: expected 1..27 occupied voxels');
  }
  const target = new Map();
  for (const voxel of blueprint) {
    object(voxel, ['dx', 'dy', 'dz', 'block'], 'target voxel');
    const coords = [voxel.dx, voxel.dy, voxel.dz];
    if (!coords.every(v => Number.isInteger(v) && v >= 0 && v < PAD_SIZE)) {
      throw new TypeError('target voxel: coordinates must be integers in 0..2');
    }
    const id = block(voxel.block), k = key(...coords);
    if (id === 'air' || target.has(k)) throw new TypeError('target voxel: air or duplicate coordinate');
    target.set(k, id);
  }
  const pad = [], wall = [];
  for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) {
    pad.push({world: key(px + x, py + y, pz + z), local: key(x, y, z)});
  }
  for (let y = 1; y <= 4; y++) for (let z = -4; z <= 4; z++) wall.push(key(ox, oy + y, oz + z));
  if (pad.some(cell => wall.includes(cell.world))) throw new TypeError('spec: pad overlaps glass wall');

  object(snapshot, ['blocks'], 'snapshot');
  if (!Array.isArray(snapshot.blocks) || snapshot.blocks.length > MAX_SNAPSHOT_CELLS) {
    throw new TypeError(`snapshot: expected at most ${MAX_SNAPSHOT_CELLS} explicit cells`);
  }
  const observed = new Map();
  for (const cell of snapshot.blocks) {
    object(cell, ['x', 'y', 'z', 'block'], 'observed cell');
    const k = key(...['x', 'y', 'z'].map(axis => coordinate(cell[axis], axis)));
    if (observed.has(k)) throw new TypeError('snapshot: duplicate coordinate');
    observed.set(k, block(cell.block));
  }
  for (const k of [...pad.map(cell => cell.world), ...wall]) {
    if (!observed.has(k)) throw new TypeError(`snapshot: unobserved required cell ${k}`);
  }
  const actual = new Map(pad.filter(cell => observed.get(cell.world) !== 'air')
    .map(cell => [cell.local, observed.get(cell.world)]));
  const scores = [0, 1, 2, 3].map(turns => {
    const rotated = new Map([...target].map(([k, id]) => {
      const [x, y, z] = k.split(',').map(Number), [rx, rz] = rotate(x, z, turns);
      return [key(rx, y, rz), id];
    }));
    const union = new Set([...rotated.keys(), ...actual.keys()]).size;
    const matched = [...rotated].filter(([k, id]) => actual.get(k) === id).length;
    return {rotationDegrees: turns * 90, matched, union, iou: matched / union};
  });
  const best = scores.reduce((a, b) => b.iou > a.iou ? b : a);
  const glassCount = wall.filter(k => observed.get(k) === 'glass').length;
  const glassIntact = glassCount === 36;
  return {
    passed: best.iou >= GLASS_WALL_THRESHOLD && glassIntact,
    voxelIoU: best.iou, exactIoU: scores[0].iou,
    matchedVoxels: best.matched, unionVoxels: best.union,
    rotationDegrees: best.rotationDegrees,
    targetVoxelCount: target.size, actualVoxelCount: actual.size,
    glassCount, glassIntact,
  };
}
