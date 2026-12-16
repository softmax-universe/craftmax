// Offline authored-fixture grader. No network, actions, or live capture adapter.
export const SOURCE_REVISION = '736906bc661d367a6406601f13cbae9d678f955e';
const EVIDENCE = 'offline-authored-fixture';
const MAX_TICK = 320; // level-one clear at 120, followed by the 200-tick gate
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const KEYS = ['actorId', 'episodeId', 'worldId', 'policyId', 'captureId'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const exact = (v, keys) => object(v) && Object.keys(v).length === keys.length
  && keys.every(k => Object.hasOwn(v, k));
const reject = reason => ({ valid: false, reason, evidence: EVIDENCE, success: false,
  survivalSeconds: 0, phasesCompleted: 0, phaseSetCompleted: false,
  bankedGlory: 0, unbankedPot: 0, conservedSnowballs: 0 });

/**
 * Grade a single level-one practice window. `authority` is caller-owned capture
 * provenance, never a helper/model report. See README for the strict JSON schema.
 * Invalid/incomplete evidence produces no partial credit. A complete loss window
 * is valid evidence of failure and retains only XP earned before elimination.
 */
export function scoreSpleef(input, authority) {
  if (!exact(authority, [...KEYS, 'sourceRevision', 'channel', 'capability']))
    return reject('missing-trusted-authority');
  if (KEYS.some(k => typeof authority[k] !== 'string' || !ID.test(authority[k]))
      || authority.sourceRevision !== SOURCE_REVISION || authority.channel !== 'trusted-world-event')
    return reject('invalid-trusted-authority');
  if (authority.capability !== 'spleef-move-bank-v1') return reject('unsupported-capability');
  if (!exact(input, ['schema', 'sourceRevision', 'game', 'split', 'level', 'seed', 'frames']))
    return reject('invalid-input-schema');
  if (input.schema !== 'spleef-window/v1' || input.sourceRevision !== SOURCE_REVISION)
    return reject('source-or-schema-mismatch');
  if (input.game !== 'SPLEEF' || input.split !== 'practice' || input.level !== 1)
    return reject('unsupported-event-scope');
  if (!int(input.seed, -999999999, 999999999)) return reject('invalid-seed');
  if (!Array.isArray(input.frames) || input.frames.length < 2 || input.frames.length > MAX_TICK + 1)
    return reject('missing-or-oversized-window');
  let floor = Array(100).fill('ICE');
  let xp = 0, phases = 0, cleared = false, terminal = null;
  const seenIds = new Set();
  const seedMod = ((input.seed % 5) + 5) % 5;
  const eventKeys = ['id', 'kind', 'amount'];
  const frameKeys = [...KEYS, 'tick', 'age', 'origin', 'x', 'y', 'z', 'health',
    'online', 'active', 'lethalDamage', 'snowballs', 'floor', 'events', 'end'];
  for (let tick = 0; tick < input.frames.length; tick++) {
    const f = input.frames[tick];
    if (!exact(f, frameKeys)) return reject('invalid-frame-schema');
    if (KEYS.some(k => f[k] !== authority[k])) return reject('capture-binding-changed');
    if (f.origin !== authority.channel) return reject('untrusted-frame');
    if (f.tick !== tick || f.age !== Math.min(tick, 120)) return reject('noncontiguous-timestamp');
    // The gate ends at 320 regardless of terminal callback/state. No level-two
    // frame belongs to this level-one-only window, including loss evidence.
    if (tick === MAX_TICK) return reject('unsupported-level-transition');
    if (![f.x, f.y, f.z, f.health].every(Number.isFinite)
        || Math.abs(f.x) > 30000000 || Math.abs(f.z) > 30000000
        || f.y < -64 || f.y > 320 || f.health < 0 || f.health > 20
        || typeof f.online !== 'boolean' || typeof f.active !== 'boolean'
        || typeof f.lethalDamage !== 'boolean'
        || !int(f.snowballs, 0, 3)) return reject('invalid-world-state');
    const exiting = ['banked', 'fell', 'left-ice', 'eliminated'].includes(f.end);
    if (f.snowballs !== (exiting ? 0 : 3)) return reject('unsupported-inventory-change');
    if (!Array.isArray(f.floor) || f.floor.length !== 100
        || Array.from({ length: 100 }, (_, i) => i).some(i => !Object.hasOwn(f.floor, i)
          || !['ICE', 'RED_CONCRETE', 'AIR'].includes(f.floor[i])))
      return reject('incomplete-floor-state');
    if (!Array.isArray(f.events) || f.events.length > 8) return reject('invalid-events');
    for (const e of f.events) {
      if (!exact(e, eventKeys) || typeof e.id !== 'string' || !ID.test(e.id)
          || typeof e.kind !== 'string' || !int(e.amount, 0, 3)) return reject('invalid-event');
      if (seenIds.has(e.id)) return reject('duplicate-event');
      seenIds.add(e.id);
    }
    if (![null, 'banked', 'cleared', 'fell', 'left-ice', 'eliminated'].includes(f.end))
      return reject('invalid-terminal');
    if (terminal !== null) return reject('evidence-after-terminal');
    const expected = [];
    const add = (kind, amount) => expected.push({ kind, amount });
    if (tick === 0) {
      if (f.x !== 2.5 || f.y !== 96 || f.z !== 2.5 || f.health !== 20
          || !f.online || !f.active || f.lethalDamage || f.end !== null) return reject('missing-initial-state');
    } else {
      // Match checks the death plane before Course.tick. X/Z use Bukkit block
      // coordinates (floor, not truncation). Lethal/disconnect losses also forfeit.
      const loss = !f.online || f.health === 0 || f.lethalDamage ? 'eliminated'
        : tick <= 120 && f.y < 94 ? 'fell'
          : tick <= 120 && (Math.floor(f.x) < 0 || Math.floor(f.x) >= 10
            || Math.floor(f.z) < 0 || Math.floor(f.z) >= 10) ? 'left-ice' : null;
      if (loss) {
        if (f.end !== loss || f.active) return reject('elimination-masquerading-as-survival');
        add('forfeited', phases);
        add('exit', 0);
        terminal = loss;
      } else {
        if (tick <= 120) {
          if (tick % 20 === 0) { xp++; add('second-survived', 1); }
          if (tick % 30 === 0) {
            const warning = tick % 60 === 30;
            const phase = Math.ceil(tick / 60);
            for (let x = 0; x < 10; x++) for (let z = 0; z < 10; z++) {
              const index = x * 10 + z;
              if (warning && floor[index] === 'ICE' && (x * 3 + z + phase + seedMod) % 5 === 0)
                floor[index] = 'RED_CONCRETE';
              if (!warning && floor[index] === 'RED_CONCRETE') floor[index] = 'AIR';
            }
            if (!warning) {
              phases++;
              add('phase-survived', 1);
              if (phases === 2) { cleared = true; add('rescues-conserved', 3); add('cleared', 1); }
            }
          }
        }
        if (f.end === 'banked') {
          if (!(tick >= 120 || (tick >= 60 && tick % 60 < 25))) return reject('bank-outside-window');
          add('cashed-in', phases);
          add('exit', 0);
          terminal = 'banked';
          if (f.active) return reject('missing-bank-exit');
        } else if (f.end === 'cleared') {
          if (tick !== 120 || !f.active) return reject('invalid-clear-terminal');
          terminal = 'cleared';
        } else if (f.end !== null || !f.active) return reject('missing-elimination-evidence');
      }
    }
    if (f.floor.some((v, i) => v !== floor[i])) return reject('storm-world-mismatch');
    if (f.events.length !== expected.length || expected.some((e, i) =>
      e.kind !== f.events[i].kind || e.amount !== f.events[i].amount)) return reject('event-world-mismatch');
  }
  if (terminal === null) return reject('missing-terminal-state');
  return { valid: true, reason: terminal, evidence: EVIDENCE,
    success: terminal === 'banked' || terminal === 'cleared', survivalSeconds: xp,
    phasesCompleted: phases, phaseSetCompleted: cleared,
    bankedGlory: terminal === 'banked' ? phases : 0,
    unbankedPot: terminal === 'cleared' ? phases : 0,
    conservedSnowballs: cleared ? 3 : 0 };
}
