// Offline only. Puzzle.java / Match.java @ 736906bc661d367a6406601f13cbae9d678f955e.
// The caller must obtain `trusted` independently of the trial being graded.
export const SOURCE = 'softmax-universe/coworld-minecraft@736906bc661d367a6406601f13cbae9d678f955e';
export const MAX_OBSERVATIONS = 512;
const fail = code => { throw new Error(code); };
const integer = (n, lo, hi) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const text = s => typeof s === 'string' && s.length > 0 && s.length <= 128;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Grade a single initialized floor, never an episode, live execution or Paper run. */
export function gradeDeepDive(input = {}) {
  const rejected = reason => ({status: 'invalid', reason, complete: false, score: 0,
    evidence: 'offline-only', runnable: false});
  try {
    if (!object(input)) fail('invalid_input');
    const {trusted, observations} = input;
    if (!object(trusted) || trusted.source !== SOURCE || !integer(trusted.level, 1, 3)
        || !['runId', 'floorId', 'worldId'].every(k => text(trusted[k]))
        || !integer(trusted.seq, 0, Number.MAX_SAFE_INTEGER)
        || !integer(trusted.tick, 0, 11999)) fail('invalid_initial_evidence');
    const {level, players, pits} = trusted, size = 3 + level, cells = size * size;
    if (!Array.isArray(players) || players.length < 1 || players.length > 4
        || !Array.from(players).every(p => object(p) && text(p.actorId) && text(p.connectionId))
        || new Set(players.map(p => p.actorId)).size !== players.length
        || new Set(players.map(p => p.connectionId)).size !== players.length)
      fail('invalid_roster');
    if (!Array.isArray(pits) || pits.length !== level + 1
        || !Array.from(pits).every(k => integer(k, 1, cells - 2)) || new Set(pits).size !== pits.length)
      fail('invalid_pit_layout');
    if (!Array.isArray(observations) || observations.length > MAX_OBSERVATIONS)
      fail('missing_or_unbounded_observations');
    const pitSet = new Set(pits), opened = new Set(), marked = new Set(), shared = new Set();
    const clues = new Map(), numbers = new Map(), active = new Set(players.map(p => p.actorId));
    const probes = new Map(players.map(p => [p.actorId, 2]));
    const connection = new Map(players.map(p => [p.actorId, 0]));
    const reader = players[(level - 1) % players.length].actorId;
    const adjacent = (a, b) => a !== b && Math.abs(a % size - b % size) <= 1
      && Math.abs(Math.floor(a / size) - Math.floor(b / size)) <= 1;
    const adjacentMarked = k => [...marked].filter(b => adjacent(b, k)).length;
    const deducible = (k, owner = null) => [...numbers].some(([c, n]) =>
      adjacent(c, k) && (owner === null || clues.get(c) === owner) && n === adjacentMarked(c));
    let seq = trusted.seq, tick = trusted.tick, complete = false, uncertainStep = false;
    const seenIds = new Set();
    for (const row of observations) {
      if (!object(row) || !text(row.id) || seenIds.has(row.id)) fail('duplicate_or_missing_id');
      seenIds.add(row.id);
      if (!['runId', 'floorId', 'worldId'].every(k => row[k] === trusted[k])) fail('foreign_scope');
      if (!integer(row.seq, seq + 1, seq + 1)
          || !integer(row.tick, tick, 11999)) fail('stale_or_unordered_observation');
      seq = row.seq; tick = row.tick;
      const p = players.find(p => p.actorId === row.actorId);
      if (!p || p.connectionId !== row.connectionId) fail('foreign_actor_or_connection');
      if (complete || !active.has(p.actorId)) fail('observation_after_terminal');
      if (![row.x, row.y, row.z].every(n => integer(n, -30000000, 30000000))
          || !['stick', 'other'].includes(row.held) || typeof row.sneaking !== 'boolean')
        fail('missing_action_evidence');
      const actor = p.actorId, solo = active.size === 1, half = Math.floor(size / 2);
      // Puzzle.use receives local Y; arena Y=96, so the floor is world Y=95.
      let a = row.x - 2, expected = {kind: 'ignored', probesRemaining: probes.get(actor)};
      if (!( !solo && a === half)) {
        if (!solo && a > half) a--;
        if (a >= 0 && a < size && row.z >= 0 && row.z < size && row.y === 95) {
          const k = row.z * size + a;
          if (opened.has(k) && row.sneaking && clues.get(k) === actor && !shared.has(k)) {
            shared.add(k);
            expected.kind = 'shared';
          }
          if (!opened.has(k) && !marked.has(k) && (solo || (actor === reader) === (a < half))) {
            const probe = row.held === 'stick' && probes.get(actor) > 0;
            if (probe) probes.set(actor, probes.get(actor) - 1);
            expected.probesRemaining = probes.get(actor);
            if (pitSet.has(k)) {
              if (probe) { marked.add(k); expected.kind = 'marked'; }
              else { active.delete(actor); expected.kind = 'lost'; }
            } else {
              const n = pits.filter(b => adjacent(b, k)).length;
              if (!probe && !deducible(k, actor)) {
                // Java HashSet<Integer>: ascending buckets, insertion order within
                // each bucket. Keys are 0..35; no tree bins or hash spreading.
                let capacity = 16;
                while (shared.size > capacity * 0.75) capacity *= 2;
                const ordered = [...shared].sort((a, b) => (a & (capacity - 1)) - (b & (capacity - 1)));
                for (const c of ordered) {
                  if (adjacent(k, c) && clues.get(c) !== actor && numbers.get(c) === adjacentMarked(c)) {
                    connection.set(actor, connection.get(actor) + 1);
                    const owner = clues.get(c);
                    connection.set(owner, connection.get(owner) + 1);
                    break;
                  }
                }
              }
              if (!probe && opened.size > 0 && !deducible(k)) {
                const knownSafe = Array.from({length: cells}, (_, c) => c)
                  .some(c => !opened.has(c) && !marked.has(c) && deducible(c));
                if (!knownSafe) uncertainStep = true;
              }
              opened.add(k); clues.set(k, actor); numbers.set(k, n);
              expected.kind = 'opened'; expected.adjacentPits = n;
              complete = opened.size === cells - pits.length;
            }
          }
        }
      }
      if (!object(row.result) || Object.keys(row.result).length !== Object.keys(expected).length
          || !Object.keys(expected).every(k => same(row.result[k], expected[k])))
        fail('contradictory_or_missing_result');
    }
    // A floor-loss prefix remains partial, not an invented team success.
    return {status: complete ? 'complete' : active.size === 0 ? 'lost' : 'partial', complete,
      score: opened.size / (cells - pits.length), opened: [...opened].sort((a, b) => a - b),
      marked: [...marked].sort((a, b) => a - b), safeTiles: cells - pits.length,
      probesRemaining: Object.fromEntries(probes), connectionCredit: Object.fromEntries(connection),
      uncertainStep, stake: complete ? (uncertainStep ? 2 : 1) : 0,
      evidence: 'offline-only', runnable: false};
  } catch (error) {
    return rejected(error.message);
  }
}
