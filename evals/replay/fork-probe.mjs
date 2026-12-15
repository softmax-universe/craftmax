// Offline reducer-state isolation only; no world effects or receipts are inferred.
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { advanceCheckpoint, canonical, readTape, replayCheckpoint } from './mind.mjs';

const object = x => x !== null && typeof x === 'object';
const freeze = x => {
  if (object(x)) { for (const v of Object.values(x)) freeze(v); Object.freeze(x); }
  return x;
};
function references(x, seen = new Set()) {
  if (object(x) && !seen.has(x)) {
    seen.add(x);
    for (const v of Object.values(x)) references(v, seen);
  }
  return seen;
}
function observe(memory, path) {
  let value = memory;
  for (const key of path) {
    if (!object(value) || !Object.hasOwn(value, key)) return { present: false };
    value = value[key];
  }
  return { present: true, value: structuredClone(value) };
}

/**
 * Run <=64 chosen reducer inputs from verified checkpoint N, never dispatching
 * emitted actions. target.path selects an explicit reducer-state observation;
 * target.equals is a result, or target.item tests inventory slots at that path.
 * isolate is a synchronous mutation-test seam, not a CLI/plugin code loader.
 */
export function probeFork({ tape, body, at, acts, target, isolate } = {}) {
  const checkpoint = replayCheckpoint(tape, { body, at });
  if (!Array.isArray(acts) || acts.length > 64) throw Error('chosen acts limit (64)');
  canonical(acts); canonical(target);
  if (!Array.isArray(target.path) || target.path.length > 32 || target.path.length === 0 ||
      !target.path.every(k => typeof k === 'string' && k.length > 0) ||
      (Object.hasOwn(target, 'equals') === Object.hasOwn(target, 'item')) ||
      (Object.hasOwn(target, 'item') && typeof target.item !== 'string')) throw Error('invalid target');
  for (const act of acts) {
    if (act?.kind === 'mc.result') throw Error('world receipts are not chosen acts');
    if (act?.body !== body) throw Error('act body mismatch');
  }
  const branches = isolate ? isolate(structuredClone(checkpoint)) : {
    control: structuredClone(checkpoint), candidate: structuredClone(checkpoint),
  };
  const report = status => ({ status, at, isolated: status === 'isolated', steps: acts.length });
  if (!object(branches?.control) || !object(branches?.candidate)) return report('missing-observation');
  // Validate before walking any injected state, bounding recursion and rejecting cycles/getters.
  canonical(branches.control); canonical(branches.candidate);
  const refs = references(branches.control);
  if ([...references(branches.candidate)].some(x => refs.has(x))) return report('shared-state');
  if (branches.control.body !== body || branches.candidate.body !== body ||
      !isDeepStrictEqual(branches.control, checkpoint) || !isDeepStrictEqual(branches.candidate, checkpoint)) {
    return report('identity-mismatch');
  }
  const before = structuredClone(branches.control);
  freeze(branches.control); freeze(branches.candidate);
  const control = observe(branches.control, target.path);
  let candidate = branches.candidate;
  for (const act of acts) candidate = advanceCheckpoint(tape.header.mind, act, candidate).memory;
  if (!isDeepStrictEqual(before, branches.control)) return report('control-mutated');
  const result = observe(candidate, target.path);
  if (!control.present || !result.present) return report('missing-observation');
  const matches = observation => {
    if (Object.hasOwn(target, 'equals')) return isDeepStrictEqual(observation.value, target.equals);
    const slots = observation.value;
    if (!Array.isArray(slots) || !slots.every(s => object(s) && typeof s.item === 'string' &&
        Number.isSafeInteger(s.count) && s.count >= 0)) throw Error('invalid inventory observation');
    return slots.some(s => s.item === target.item && s.count > 0);
  };
  if (matches(control)) return report('contaminated');
  return report(matches(result) ? 'isolated' : 'no-result');
}

function parse(args) {
  const out = { file: null, body: null, at: null, item: null, path: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--body') out.body = args[++i];
    else if (args[i] === '--at') out.at = Number(args[++i]);
    else if (args[i] === '--item') out.item = args[++i];
    else if (args[i] === '--path') out.path = String(args[++i] ?? '').split('.');
    else if (!args[i].startsWith('-') && !out.file) out.file = args[i];
    else throw Error('usage');
  }
  if (!out.file || typeof out.body !== 'string' || !Number.isSafeInteger(out.at) || !out.item || !out.path) throw Error('usage');
  return out;
}

export function main(args = process.argv.slice(2)) {
  try {
    const { file, body, at, item, path } = parse(args);
    const result = probeFork({ tape: readTape(file), body, at, acts: [], target: { path, item } });
    console.log(JSON.stringify(result));
    return 0;
  } catch {
    console.error('Fork probe requires one complete private mind tape, --body, --at, --path and --item.');
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();

