// Offline scoring only. The caller, not a JSON label, establishes world trust.
import { open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const MAX_CELLS = 4096;
export const MAX_INPUT_BYTES = 1024 * 1024;
const colors = 'white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black'.split(' ');
const wool = new Set(colors.map(c => `minecraft:${c}_wool`));
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v, names) => object(v) && Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v, k));
const integer = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const id = v => typeof v === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
const material = v => typeof v === 'string' && /^minecraft:[a-z0-9_]{1,64}$/.test(v);
const cellKey = c => `${c.x},${c.y},${c.z}`;
function cells(value, target = false) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_CELLS) return false;
  const seen = new Set();
  // Iteration visits sparse slots too; Array.every would silently skip them.
  for (const c of value) {
    if (!keys(c, ['x', 'y', 'z', 'block']) || !integer(c.x, -30000000, 30000000) ||
        !integer(c.y, -64, 319) || !integer(c.z, -30000000, 30000000) ||
        !(target ? wool.has(c.block) : material(c.block)) || seen.has(cellKey(c))) return false;
    seen.add(cellKey(c));
  }
  return true;
}
function validFixture(f) {
  return keys(f, ['version', 'event', 'runId', 'dimension', 'actorId', 'startMs', 'deadlineMs', 'targets']) &&
    f.version === 1 && f.event === 'wool' && id(f.runId) && id(f.dimension) && id(f.actorId) &&
    integer(f.startMs, 0, Number.MAX_SAFE_INTEGER) && integer(f.deadlineMs, 0, Number.MAX_SAFE_INTEGER) &&
    f.deadlineMs > f.startMs && f.deadlineMs - f.startMs <= 600000 && cells(f.targets, true);
}
const invalid = reason => ({ version: 1, event: 'wool', status: 'invalid', completed: false,
  reason, initialCorrect: null, finalCorrect: null, targetCount: null, physicalExecution: 'unverified' });

/** Grade complete trusted snapshots, never receipts, actor prose or placement counts. */
export function scoreWool(fixture, observations) {
  if (!validFixture(fixture)) return invalid('malformed_fixture');
  if (!Array.isArray(observations) || observations.length !== 2) return invalid('missing_or_extra_observations');
  const byPhase = new Map();
  const targetKeys = new Set(fixture.targets.map(cellKey));
  for (const o of observations) {
    if (!keys(o, ['phase', 'source', 'runId', 'dimension', 'actorId', 'observedAtMs', 'complete', 'cells']) ||
        !['initial', 'final'].includes(o.phase) || o.source !== 'trusted-world' || o.complete !== true ||
        !integer(o.observedAtMs, 0, Number.MAX_SAFE_INTEGER) || !cells(o.cells)) return invalid('malformed_observation');
    if (byPhase.has(o.phase)) return invalid('conflicting_observations');
    if (['runId', 'dimension', 'actorId'].some(k => o[k] !== fixture[k])) return invalid('attribution_mismatch');
    if (o.cells.length !== targetKeys.size || o.cells.some(c => !targetKeys.has(cellKey(c)))) return invalid('incomplete_cell_coverage');
    byPhase.set(o.phase, o);
  }
  const initial = byPhase.get('initial'), final = byPhase.get('final');
  if (!initial || !final) return invalid('missing_phase');
  // The fixture's start snapshot is the baseline, not an arbitrary later scan.
  if (initial.observedAtMs !== fixture.startMs || final.observedAtMs <= initial.observedAtMs ||
      final.observedAtMs > fixture.deadlineMs) return invalid('out_of_window');
  const correct = o => {
    const blocks = new Map(o.cells.map(c => [cellKey(c), c.block]));
    return fixture.targets.filter(c => blocks.get(cellKey(c)) === c.block).length;
  };
  const initialCorrect = correct(initial), finalCorrect = correct(final), targetCount = fixture.targets.length;
  const completed = initialCorrect < targetCount && finalCorrect === targetCount;
  return { version: 1, event: 'wool', status: completed ? 'complete' : 'incomplete', completed,
    reason: initialCorrect === targetCount ? 'precompleted' : completed ? 'exact_final_monument' : 'monument_incomplete',
    initialCorrect, finalCorrect, targetCount, physicalExecution: 'unverified' };
}

export async function readWoolInput(path) {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_INPUT_BYTES) throw new Error('invalid_input_file');
    // Read one byte beyond the cap, bounding growth after stat as well.
    const buffer = Buffer.alloc(MAX_INPUT_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_INPUT_BYTES) throw new Error('input_too_large');
    const input = JSON.parse(buffer.subarray(0, size).toString('utf8'));
    if (!keys(input, ['fixture', 'observations'])) throw new Error('invalid_input_envelope');
    return input;
  } finally { await handle.close(); }
}

async function main(args) {
  if (args.length !== 1 || args[0].startsWith('-')) {
    console.error('Usage: node evals/colympics/wool-score.mjs INPUT.json');
    process.exitCode = 2;
    return;
  }
  try {
    const { fixture, observations } = await readWoolInput(args[0]);
    const result = scoreWool(fixture, observations);
    console.log(JSON.stringify(result));
    process.exitCode = result.status === 'invalid' ? 2 : result.completed ? 0 : 1;
  } catch {
    // Do not echo paths, input bodies or parser diagnostics into shared logs.
    console.log(JSON.stringify(invalid('invalid_input')));
    process.exitCode = 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
