// Offline accounting only. Callers supply the complete expected-run manifest
// and trusted Minecraft outcomes; this module neither executes nor grades runs.
export const LIMITS = Object.freeze({bytes: 1024 * 1024, runs: 5000});
const SPLITS = ['rotating', 'held-out'];
const own = (value, key) => Object.hasOwn(value, key);
function reject() { throw new TypeError('Invalid Minecraft wording-report input'); }
function record(value, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) reject();
  const keys = Reflect.ownKeys(value);
  if (required.some(key => !own(value, key))
      || keys.some(key => ![...required, ...optional].includes(key))) reject();
  // Only JSON data properties, never accessors or hidden fields.
  if (keys.some(key => {
    const d = Object.getOwnPropertyDescriptor(value, key);
    return !d.enumerable || !own(d, 'value');
  })) reject();
}
function array(value) {
  if (!Array.isArray(value) || value.length > LIMITS.runs
      || Object.keys(value).length !== value.length) reject();
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i);
    if (!descriptor || !descriptor.enumerable || !own(descriptor, 'value')) reject();
  }
}
function id(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(value)) reject();
}
function score(value) {
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value)
      || value < 0 || value > 1)) reject();
}

export function parseWordingInput(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > LIMITS.bytes) reject();
  try { return JSON.parse(text); } catch { reject(); }
}

export function wordingReport(input) {
  record(input, ['schemaVersion', 'evidenceKind', 'expectedRuns', 'outcomes']);
  if (input.schemaVersion !== 1
      || !['synthetic-fixture', 'trusted-minecraft-outcomes'].includes(input.evidenceKind)) reject();
  array(input.expectedRuns);
  array(input.outcomes);
  const runs = new Map(), assignments = new Map(), outcomes = new Map();
  for (const run of input.expectedRuns) {
    record(run, ['runId', 'wordingSha256', 'split']);
    id(run.runId);
    if (typeof run.wordingSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(run.wordingSha256)
        || !SPLITS.includes(run.split) || runs.has(run.runId)) reject();
    if (assignments.has(run.wordingSha256) && assignments.get(run.wordingSha256) !== run.split) reject();
    assignments.set(run.wordingSha256, run.split);
    runs.set(run.runId, run);
  }
  for (const outcome of input.outcomes) {
    record(outcome, ['runId'], ['status', 'score']);
    id(outcome.runId);
    if (!runs.has(outcome.runId) || outcomes.has(outcome.runId)) reject();
    if (own(outcome, 'status') && outcome.status !== null
        && !['pass', 'fail', 'unknown'].includes(outcome.status)) reject();
    if (own(outcome, 'score')) score(outcome.score);
    outcomes.set(outcome.runId, outcome);
  }
  // Structural checks above bound work before serialization, and avoid NaN
  // becoming null before validation. This also bounds the direct-object API.
  if (Buffer.byteLength(JSON.stringify(input), 'utf8') > LIMITS.bytes) reject();
  const sets = Object.fromEntries(SPLITS.map(split => [split, {
    denominator: 0, wordingCount: 0, pass: 0, fail: 0, unknown: 0,
    missingOutcomes: 0, scoredOutcomes: 0, passRate: null,
    coverage: 'unknown', result: 'unknown'
  }]));
  for (const split of assignments.values()) sets[split].wordingCount++;
  for (const run of runs.values()) {
    const set = sets[run.split], outcome = outcomes.get(run.runId);
    set.denominator++;
    set[outcome?.status ?? 'unknown']++;
    if (!outcome) set.missingOutcomes++;
    if (outcome && own(outcome, 'score') && outcome.score !== null) set.scoredOutcomes++;
  }
  for (const set of Object.values(sets)) {
    if (set.denominator) set.passRate = set.pass / set.denominator;
    if (set.denominator && !set.unknown) set.coverage = 'complete';
    if (set.fail) set.result = 'fail';
    else if (set.coverage === 'complete') set.result = 'pass';
  }
  return {schemaVersion: 1, evidenceKind: input.evidenceKind,
    scope: 'offline-minecraft-wording-accounting', sets};
}
