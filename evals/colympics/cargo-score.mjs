// Offline cargo_hold replay, pinned to coworld-minecraft Puzzle.java:95-108,342-394.
export const SOURCE_REVISION = '736906bc661d367a6406601f13cbae9d678f955e';
export const MAX_FRAMES = 512;
const MAX_PLAYERS = 32;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => typeof v === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(v);
const integer = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const result = (status, reason, extra = {}) => ({
  status, solved: status === 'success' ? true : ['incomplete', 'failed'].includes(status) ? false : null,
  reason, ...extra,
});
class EvidenceError extends Error {
  constructor(status, reason) { super(reason); this.status = status; }
}
const requireEvidence = (condition, status, reason) => {
  if (!condition) throw new EvidenceError(status, reason);
};
const need = (obj, keys) => {
  requireEvidence(object(obj), 'unknown', 'missing observation');
  for (const key of keys) requireEvidence(obj[key] !== undefined, 'unknown', `missing ${key}`);
};

/**
 * `trusted` is supplied by the host, never copied from agent output. It pins a
 * complete initialized level capture and its authoritative final watermark.
 * This pure function authenticates no producer; see cargo-score.README.md.
 */
export function gradeCargo(evidence, trusted) {
  try { return replay(evidence, trusted); }
  catch (error) {
    if (error instanceof EvidenceError) return result(error.status, error.message);
    throw error;
  }
}
function replay(evidence, trusted) {
  need(trusted, ['schema', 'sourceRevision', 'sourceId', 'worldId', 'courseId',
    'connectionId', 'level', 'actors', 'complete', 'lastSeq', 'lastAge']);
  requireEvidence(trusted.schema === 'cargo-capture/v1' && trusted.sourceRevision === SOURCE_REVISION,
    'unsupported', 'unsupported source contract');
  for (const key of ['sourceId', 'worldId', 'courseId', 'connectionId'])
    requireEvidence(text(trusted[key]), 'invalid', `invalid ${key}`);
  requireEvidence(integer(trusted.level, 1, 3), 'unsupported', 'unsupported level');
  requireEvidence(trusted.complete === true, 'unknown', 'capture is not complete');
  requireEvidence(integer(trusted.lastSeq, 0, MAX_FRAMES - 1) && integer(trusted.lastAge, 0, 11999),
    'invalid', 'invalid final watermark');
  requireEvidence(Array.isArray(trusted.actors) && trusted.actors.length > 0
    && trusted.actors.length <= MAX_PLAYERS, 'invalid', 'invalid roster');
  const roster = new Map();
  const connections = new Set();
  for (const actor of trusted.actors) {
    need(actor, ['actorId', 'connectionId']);
    requireEvidence(text(actor.actorId) && text(actor.connectionId) && !roster.has(actor.actorId)
      && !connections.has(actor.connectionId), 'invalid', 'duplicate or invalid actor/connection');
    roster.set(actor.actorId, actor.connectionId);
    connections.add(actor.connectionId);
  }
  need(evidence, ['frames']);
  requireEvidence(Array.isArray(evidence.frames) && evidence.frames.length <= MAX_FRAMES,
    'invalid', 'invalid frame bound');
  requireEvidence(evidence.frames.length > 0, 'unknown', 'missing initialization');
  const level = trusted.level, budget = 9 + level * 2, goal = 4 + level;
  let x = 3, z = 1, moves = budget, pushes = 0, pending = null, terminal = null, age = 0;
  for (let i = 0; i < evidence.frames.length; i++) {
    const f = evidence.frames[i];
    need(f, ['seq', 'age', 'sourceId', 'worldId', 'courseId', 'connectionId', 'level',
      'players', 'crate', 'moves', 'tap', 'floor']);
    const expectedFloor = [{ x: goal, y: 95, z: 2, material: 'GOLD_BLOCK' }];
    if (level >= 2) expectedFloor.push({ x: 1, y: 95, z: 0, material: 'EMERALD_BLOCK' });
    if (level === 3) expectedFloor.push({ x: 4, y: 95, z: 1, material: 'BLUE_ICE' });
    requireEvidence(Array.isArray(f.floor) && f.floor.length === expectedFloor.length,
      'unknown', 'missing authoritative course blocks');
    const floorCells = new Set();
    for (const block of f.floor) {
      need(block, ['x', 'y', 'z', 'material']);
      const expected = expectedFloor.find(b => b.x === block.x && b.y === block.y && b.z === block.z);
      const cell = `${block.x},${block.y},${block.z}`;
      requireEvidence(expected && expected.material === block.material && !floorCells.has(cell),
        'invalid', 'conflicting or duplicate course blocks');
      floorCells.add(cell);
    }
    for (const key of ['sourceId', 'worldId', 'courseId', 'connectionId', 'level'])
      requireEvidence(f[key] === trusted[key], 'invalid', `foreign ${key}`);
    requireEvidence(f.seq === i && integer(f.age, age, 11999), 'invalid', 'duplicate, stale or unordered frame');
    age = f.age;
    requireEvidence(Array.isArray(f.players) && f.players.length <= MAX_PLAYERS,
      'invalid', 'invalid player bound');
    requireEvidence(f.players.length === roster.size, 'unsupported', 'active roster changed or incomplete');
    const players = new Map();
    for (const p of f.players) {
      need(p, ['actorId', 'connectionId', 'x', 'z']);
      requireEvidence(roster.has(p.actorId) && roster.get(p.actorId) === p.connectionId
        && !players.has(p.actorId), 'invalid', 'foreign or duplicate actor');
      // Source uses block X/Z only; it does not enforce player Y or reach here.
      requireEvidence(integer(p.x, -30000000, 30000000) && integer(p.z, -30000000, 30000000),
        'invalid', 'invalid player coordinates');
      players.set(p.actorId, p);
    }
    need(f.crate, ['x', 'y', 'z', 'material']);
    requireEvidence(integer(f.crate.x, 1, 5 + level) && f.crate.y === 96
      && integer(f.crate.z, 0, 3) && f.crate.material === 'BARREL'
      && integer(f.moves, 0, budget), 'invalid', 'invalid puzzle observation');
    // Puzzle.use subtracts Match.Y=96; evidence here keeps world-block Y.
    if (i === 0) {
      requireEvidence(f.seq === 0 && f.age === 0 && f.tap === null,
        'unknown', 'initialization must precede all taps');
    } else if (f.tap !== null) {
      requireEvidence(terminal === null, 'invalid', 'tap after terminal puzzle');
      const t = f.tap;
      need(t, ['actorId', 'connectionId', 'x', 'y', 'z']);
      requireEvidence(players.has(t.actorId) && roster.get(t.actorId) === t.connectionId,
        'invalid', 'foreign tap actor/connection');
      requireEvidence(integer(t.x, -30000000, 30000000) && integer(t.y, -2048, 2048)
        && integer(t.z, -30000000, 30000000), 'invalid', 'invalid tap coordinates');
      const p = players.get(t.actorId), dx = t.x - p.x, dz = t.z - p.z;
      let nx = x + dx, nz = z + dz;
      // Invalid taps are source no-ops, not inferred pushes.
      if (t.x === x && t.z === z && t.y === 96 && Math.abs(dx) + Math.abs(dz) === 1
          && nx >= 1 && nx <= 5 + level && nz >= 0 && nz <= 3) {
        const heavy = level >= 2 && roster.size > 1 && !(level === 3 && nx === goal);
        const dir = dx + dz * 3;
        if (heavy && (pending === null || age - pending.age > 20
            || pending.actorId === t.actorId || pending.dir !== dir)) {
          pending = { actorId: t.actorId, age, dir };
        } else {
          const gate = [...players.values()].find(q => q.actorId !== t.actorId && q.x === 1 && q.z === 0);
          if (!(level === 3 && nx === goal && roster.size > 1 && !gate)) {
            if (heavy) pending = null;
            // Source checks only this landing cell and these bounds before sliding.
            if (level === 3 && nx === 4 && nz === 1 && nx + dx <= 5 + level
                && nz + dz >= 0 && nz + dz <= 3) {
              nx += dx; nz += dz;
            }
            x = nx; z = nz; moves--; pushes++;
            // Solving on the final move succeeds: goal check precedes exhaustion.
            if (x === goal && z === 2) terminal = 'success';
            else if (moves === 0) terminal = 'failed';
          }
        }
      }
    }
    requireEvidence(f.crate.x === x && f.crate.z === z && f.moves === moves,
      'invalid', 'crate/move observation conflicts with ordered taps');
  }
  const last = evidence.frames.at(-1);
  requireEvidence(last.seq === trusted.lastSeq && last.age === trusted.lastAge,
    'unknown', 'missing or stale final observation');
  return result(terminal ?? 'incomplete', terminal === 'success' ? 'crate reached gold'
    : terminal === 'failed' ? 'move budget exhausted' : 'crate has not reached gold', { pushes, moves });
}
