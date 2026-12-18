// Offline evidence consumer only; source labels do not authenticate a collector.
export const PARKOUR_VERSION = 'colympics-parkour/v1';
export const PARKOUR_LIMITS = Object.freeze({ observations: 12001, checkpoints: 6, durationTicks: 1200 });
const binding = ['actorId', 'worldId', 'dimension', 'connectionId', 'runId', 'courseId', 'courseRevision'];
const invalid = () => { throw new TypeError('parkour-score: invalid input'); };
const uint = v => Number.isSafeInteger(v) && v >= 0;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(v);
function fields(v, names) {
  if (!v || typeof v !== 'object' || Array.isArray(v)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) invalid();
  const keys = Reflect.ownKeys(v);
  if (keys.length !== names.length || keys.some(k => !names.includes(k))) invalid();
  for (const k of names) if (!Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), 'value')) invalid();
}
function array(v, max) {
  if (!Array.isArray(v) || v.length > max || Reflect.ownKeys(v).length !== v.length + 1) invalid();
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !Object.hasOwn(d, 'value')) invalid();
  }
}
function position(p) {
  fields(p, ['x', 'y', 'z']);
  if (!['x', 'y', 'z'].every(k => Number.isSafeInteger(p[k]) && Math.abs(p[k]) <= 30000000)) invalid();
}
const same = (a, b) => ['x', 'y', 'z'].every(k => a[k] === b[k]);

/** See parkour-score.README.md: this is not a producer, executor or parity claim. */
export function scoreParkour(input) {
  fields(input, ['version', 'fixture', 'observations']);
  if (input.version !== PARKOUR_VERSION) invalid();
  const f = input.fixture;
  fields(f, ['semantics', ...binding, 'level', 'startTick', 'deadlineTick', 'start', 'checkpoints']);
  for (const k of binding) if (!id(f[k])) invalid();
  if (!id(f.semantics) || !uint(f.level) || f.level < 1 || f.level > 3
      || !uint(f.startTick) || !uint(f.deadlineTick) || f.deadlineTick <= f.startTick
      || f.deadlineTick - f.startTick > PARKOUR_LIMITS.durationTicks) invalid();
  position(f.start);
  array(f.checkpoints, PARKOUR_LIMITS.checkpoints);
  const cells = new Set();
  for (const p of f.checkpoints) {
    position(p);
    const key = `${p.x},${p.y},${p.z}`;
    if (cells.has(key)) invalid();
    cells.add(key);
  }
  array(input.observations, PARKOUR_LIMITS.observations);
  const ids = new Set();
  let priorTick = -1;
  for (const o of input.observations) {
    fields(o, [...binding, 'source', 'evidenceId', 'tick', 'position', 'onGround', 'alive', 'reset', 'motion']);
    if (binding.some(k => o[k] !== f[k]) || o.source !== 'trusted-parkour-observer/v1'
        || !id(o.evidenceId) || ids.has(o.evidenceId) || !uint(o.tick)
        || o.tick <= priorTick || o.tick < f.startTick || o.tick - f.startTick > 12000) invalid();
    priorTick = o.tick; ids.add(o.evidenceId);
    if (o.position !== null) position(o.position);
    for (const k of ['onGround', 'alive', 'reset']) if (o[k] !== null && typeof o[k] !== 'boolean') invalid();
    if (o.motion !== null) {
      fields(o.motion, ['fromEvidenceId', 'kind', 'continuous']);
      if (!id(o.motion.fromEvidenceId) || !['locomotion', 'teleport', 'discontinuity'].includes(o.motion.kind)
          || typeof o.motion.continuous !== 'boolean') invalid();
    }
  }
  const result = (status, reason, checkpoints = 0, witness = null) => ({ version: PARKOUR_VERSION,
    proof: 'offline', ...Object.fromEntries(binding.map(k => [k, f[k]])), status, reason, checkpoints, witness });
  // Only the source's fixed practice geometry, ordinary clock and no restart are supported.
  if (f.semantics !== 'upstream-practice/no-restart/v1' || !same(f.start, { x: 0, y: 96, z: 0 })
      || f.deadlineTick - f.startTick !== 1200 - 80 * f.level
      || f.checkpoints.length !== 3 + f.level
      || f.checkpoints.some((p, i) => !same(p, { x: 3 * (i + 1), y: 96, z: (i + 1) % 2 }))) {
    return result('unsupported', 'unsupported_course_semantics');
  }
  const rows = input.observations;
  let previous = null, progress = 0, airborne = false, missing = false, failure = null, witness = null;
  let previousCheckpoint = -1;
  for (const o of rows) {
    const measured = o.position !== null && o.onGround !== null && o.alive !== null && o.reset !== null;
    if (!measured || (!previous && (o.tick !== f.startTick || !o.position || !same(o.position, f.start)))) missing = true;
    if (previous && (o.tick !== previous.tick + 1 || o.motion === null)) missing = true;
    if (o.motion && (!previous || o.motion.fromEvidenceId !== previous.evidenceId)) invalid();
    if (o.alive === false) failure ??= 'death';
    if (o.reset === true) failure ??= 'reset';
    if (o.motion && (o.motion.kind !== 'locomotion' || !o.motion.continuous)) failure ??= 'non_locomotion';
    if (measured && !witness) {
      if (!o.onGround) airborne = true;
      const checkpoint = o.onGround ? f.checkpoints.findIndex(p => same(p, o.position)) : -1;
      // Dwelling is not another landing; re-entering any old checkpoint is not progress.
      if (checkpoint !== -1 && checkpoint !== previousCheckpoint) {
        if (checkpoint !== progress) failure ??= 'checkpoint_order';
        else if (!airborne) missing = true;
        else if (o.tick < f.deadlineTick && !missing && !failure) {
          progress++;
          if (progress === f.checkpoints.length) witness = { tick: o.tick, evidenceId: o.evidenceId };
        }
        airborne = false;
      }
      previousCheckpoint = checkpoint;
    }
    previous = o;
  }
  // Validate the entire supplied capture, including foreign/malformed suffixes, before accepting.
  if (missing) return result('unknown', 'missing_evidence', progress);
  if (failure) return result('failure', failure, progress);
  if (witness) return result('pass', 'ordered_finish', progress, witness);
  const covered = rows.length && rows[0].tick === f.startTick && rows.at(-1).tick >= f.deadlineTick;
  return result(covered ? 'failure' : 'unknown', covered ? 'timeout' : 'missing_evidence', progress);
}
