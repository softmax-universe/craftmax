// Offline authored fixtures only. No I/O, navigation, actions or terrain inference.
export const BLIND_VAULT_SOURCE = '736906bc661d367a6406601f13cbae9d678f955e';
export const BLIND_VAULT_CAPABILITY = 'blind-vault-complete-ticks-and-lamps/v1';
const MAX_RECORDS = 12007; // initial + <=11999 event ticks + five lamps + terminal
const MAX_TICKS = 11999; // Match.tick expires at tick 12000, before event.tick
const EVIDENCE = 'offline-authored-fixture';

function fail(reason) { throw new Error(reason); }
function object(value, keys, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${where}: object required`);
  const own = Reflect.ownKeys(value);
  if (own.length !== keys.length || own.some(k => !keys.includes(k))) fail(`${where}: unexpected or missing fields`);
  for (const k of own) {
    const d = Object.getOwnPropertyDescriptor(value, k);
    if (!d || !Object.hasOwn(d, 'value')) fail(`${where}: data fields required`);
  }
}
function integer(n, lo, hi, where) {
  if (!Number.isSafeInteger(n) || n < lo || n > hi) fail(`${where}: bounded integer required`);
}
function text(s, where) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(s)) fail(`${where}: bounded identifier required`);
}
function array(a, lo, hi, where) {
  if (!Array.isArray(a) || a.length < lo || a.length > hi) fail(`${where}: bounded array required`);
  // Reject holes, additional properties and accessors before reading elements.
  if (Reflect.ownKeys(a).length !== a.length + 1) fail(`${where}: dense array required`);
  for (let i = 0; i < a.length; i++) {
    const d = Object.getOwnPropertyDescriptor(a, String(i));
    if (!d || !Object.hasOwn(d, 'value')) fail(`${where}: dense data array required`);
  }
}

/** See blind-vault-score.README.md. `trusted` must be supplied by the fixture host,
 * never copied from a helper report. The capability is a host assertion, not auth. */
export function gradeBlindVault(input, trusted) {
  const rejected = reason => ({ evidence: EVIDENCE, accepted: false, reason, metrics: null });
  try {
    object(trusted, ['capability', 'sourceRevision', 'episodeId', 'worldId', 'level', 'roster'], 'trusted');
    if (trusted.capability !== BLIND_VAULT_CAPABILITY) fail('unsupported capability');
    if (trusted.sourceRevision !== BLIND_VAULT_SOURCE) fail('source revision mismatch');
    text(trusted.episodeId, 'episodeId');
    text(trusted.worldId, 'worldId');
    integer(trusted.level, 1, 3, 'level');
    array(trusted.roster, 1, 4, 'roster');
    const ids = new Set();
    for (const a of trusted.roster) {
      object(a, ['actorId', 'policyId'], 'roster actor');
      text(a.actorId, 'actorId');
      text(a.policyId, 'policyId');
      if (ids.has(a.actorId)) fail('duplicate roster actor');
      ids.add(a.actorId);
    }
    object(input, ['schema', 'evidence', 'records'], 'input');
    if (input.schema !== 'blind-vault-fixture/v1' || input.evidence !== EVIDENCE) fail('offline fixture schema required');
    array(input.records, 3, MAX_RECORDS, 'records');
    const size = 3 + trusted.level;
    const solo = trusted.roster.length === 1;
    const reader = trusted.roster[(trusted.level - 1) % trusted.roster.length];
    const walkers = trusted.roster.filter(a => solo || a !== reader);
    const positions = new Map(trusted.roster.map(a => [a.actorId, 0]));
    let tick = 0, signals = 5, crossed = false, terminal = false;
    let steps = 0;
    const observedLanes = new Map();
    const discoveries = new Map(trusted.roster.map(a => [a.actorId, new Set()]));
    const pending = new Set();
    let lastLamp = null;
    for (let i = 0; i < input.records.length; i++) {
      const r = input.records[i];
      // Read the discriminant only after validating that it is an own data field.
      const type = r && Object.getOwnPropertyDescriptor(r, 'type');
      if (!type || !Object.hasOwn(type, 'value')) fail('record: type data field required');
      const common = ['type', 'seq', 'tick', 'episodeId', 'worldId'];
      const fields = { initial: ['actors', 'signalsRemaining'], tick: ['actors', 'signalsRemaining', 'trapActivated'],
        lamp: ['actorId', 'policyId', 'lamp', 'signalsRemaining'],
        terminal: ['reason', 'signalsRemaining', 'trapActivated'] }[type.value];
      if (!Array.isArray(fields)) fail('unknown record type');
      object(r, common.concat(fields), 'record');
      integer(r.seq, 0, MAX_RECORDS - 1, 'seq');
      if (r.seq !== i) fail('duplicate, missing or out-of-order sequence');
      if (r.episodeId !== trusted.episodeId || r.worldId !== trusted.worldId) fail('episode/world mismatch');
      integer(r.tick, 0, MAX_TICKS, 'tick');
      integer(r.signalsRemaining, 0, 5, 'signalsRemaining');
      if (terminal) fail('evidence after terminal');
      if ((i === 0) !== (r.type === 'initial')) fail('initial evidence required exactly once');
      if (crossed && r.type !== 'terminal') fail('terminal required immediately after crossing');
      if (r.type === 'lamp') {
        if (r.tick !== tick) fail('out-of-order lamp tick');
        if (r.actorId !== reader.actorId || r.policyId !== reader.policyId) fail('foreign actor/policy or non-guide lamp');
        integer(r.lamp, 0, 3, 'lamp');
        if (signals === 0) fail('signal budget exhausted');
        signals--;
        lastLamp = r.lamp;
        for (const a of trusted.roster) pending.add(a.actorId);
      } else if (r.type === 'initial' || r.type === 'tick') {
        if (r.type === 'initial') {
          if (r.tick !== 0) fail('initial tick must be zero');
        } else {
          if (r.tick !== tick + 1) fail('missing, duplicated or out-of-order tick');
          tick++;
          if (r.trapActivated !== false) fail('trap activation or missing trap evidence');
        }
        array(r.actors, trusted.roster.length, trusted.roster.length, 'actors');
        const seen = new Set();
        for (const a of r.actors) {
          object(a, ['actorId', 'policyId', 'x', 'z', 'safeLane', 'active'], 'actor observation');
          const expected = trusted.roster.find(e => e.actorId === a.actorId);
          if (!expected || seen.has(a.actorId) || a.policyId !== expected.policyId) fail('foreign, duplicate or swapped actor/policy');
          seen.add(a.actorId);
          if (a.active !== true) fail('inactive actor: fixed roster evidence required');
          integer(a.x, -2, 29, 'actor x');
          integer(a.z, -5, 14, 'actor z');
          if (r.type === 'initial') {
            const z = expected === reader ? (solo ? 1 : -3) : 0;
            if (a.x !== 0 || a.z !== z || a.safeLane !== null) fail('invalid initial actor state');
            continue;
          }
          if (!solo && expected === reader) {
            if (a.safeLane !== null) fail('guide cannot supply walker evidence');
            continue; // Source teleports the guide; does not count their position.
          }
          const last = positions.get(a.actorId);
          if (a.x <= last) {
            if (a.safeLane !== null) fail('untraversed lane evidence');
            continue; // Source retains the greatest accepted column, even after backtracking.
          }
          if (a.x !== last + 1) fail('trap or skipped column');
          integer(a.safeLane, 0, 2, 'observed safeLane');
          if (a.x > size) fail('trap: beyond final column');
          if (observedLanes.has(a.x) && observedLanes.get(a.x) !== a.safeLane) fail('inconsistent observed lane');
          for (const neighbor of [a.x - 1, a.x + 1]) {
            if (observedLanes.has(neighbor) && Math.abs(observedLanes.get(neighbor) - a.safeLane) > 1) fail('impossible adjacent lanes');
          }
          observedLanes.set(a.x, a.safeLane);
          if (a.z !== a.safeLane) fail('trap: unsafe lane');
          positions.set(a.actorId, a.x);
          steps++;
          if (pending.delete(a.actorId) && a.actorId !== reader.actorId) {
            const key = `${lastLamp}:${a.z}`;
            discoveries.get(a.actorId).add(key);
            discoveries.get(reader.actorId).add(key);
          }
        }
        if (r.type === 'tick') crossed = walkers.every(a => positions.get(a.actorId) === size);
      } else {
        if (!crossed || tick === 0 || r.tick !== tick) fail('absent terminal crossing evidence');
        if (r.reason !== 'Vault crossed') fail('terminal is not a vault clear');
        if (r.trapActivated !== false) fail('terminal trap activation or missing trap evidence');
        terminal = true;
      }
      if (r.signalsRemaining !== signals) fail('signal counter mismatch');
    }
    if (!terminal) fail('absent terminal evidence');
    // These are one-level increments, NOT banked Glory or episode totals.
    const used = 5 - signals;
    return {
      evidence: EVIDENCE, accepted: true, reason: 'vault-crossed',
      metrics: { level: trusted.level, columns: size, walkers: walkers.length, steps,
        signalsUsed: used, signalsRemaining: signals,
        perActor: trusted.roster.map(a => ({ actorId: a.actorId, vaultsCrossed: 1,
          unbankedPotIncrement: 1, signalsRemainingAtClear: signals,
          efficientCrossing: !solo && used < size,
          observedLampLaneCombinations: discoveries.get(a.actorId).size })) },
    };
  } catch (error) {
    return rejected(error instanceof Error ? error.message : 'invalid fixture');
  }
}
