// Read-only measurement of Minecraft fact projections, never a memory writer.
import {CAPS} from './index.js';
import {projectPlaces, projectNotes, memoryForReader} from './privacy.js';
import {projectReflections, failureLessons, REFLECTION_BYTES} from './reflections.js';
import {openSync, readSync, closeSync, fstatSync, constants} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const AUDIT_INPUT_BYTES = 1048576;
const bytes = value => Buffer.byteLength(JSON.stringify(value) + '\n');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Bound work before invoking the canonical projections. Reject non-JSON host
// objects/getters rather than executing them. The CLI additionally bounds reads.
function validate(value) {
  const active = new Set();
  let nodes = 0, size = 0;
  function visit(v, depth) {
    if (++nodes > 20000 || depth > 32) throw new TypeError('Invalid audit input');
    if (typeof v === 'string') size += Buffer.byteLength(v);
    else if (typeof v === 'number') { if (!Number.isFinite(v)) throw new TypeError('Invalid audit input'); }
    else if (v !== null && typeof v === 'object') {
      if (active.has(v) || (Array.isArray(v)
        ? Object.getPrototypeOf(v) !== Array.prototype
        : ![Object.prototype, null].includes(Object.getPrototypeOf(v))))
        throw new TypeError('Invalid audit input');
      if (Array.isArray(v) && v.length > 20000) throw new TypeError('Invalid audit input');
      active.add(v);
      for (const key of Reflect.ownKeys(v)) {
        if (Array.isArray(v) && key === 'length') continue;
        const descriptor = Object.getOwnPropertyDescriptor(v, key);
        if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))
          throw new TypeError('Invalid audit input');
        size += Buffer.byteLength(key);
        visit(descriptor.value, depth + 1);
      }
      active.delete(v);
    } else if (v !== null && typeof v !== 'boolean') throw new TypeError('Invalid audit input');
    if (size > AUDIT_INPUT_BYTES) throw new RangeError('Oversized audit input');
  }
  visit(value, 0);
  const inputBytes = bytes(value);
  if (inputBytes > AUDIT_INPUT_BYTES) throw new RangeError('Oversized audit input');
  return inputBytes;
}
function measure(snapshot, reader) {
  const inputBytes = validate(snapshot);
  if (!object(snapshot) || (snapshot.places !== undefined && !object(snapshot.places))
    || (snapshot.notes !== undefined && !Array.isArray(snapshot.notes))
    || (snapshot.reflections !== undefined && !Array.isArray(snapshot.reflections)))
    throw new TypeError('Invalid fact collections');
  const visible = memoryForReader(snapshot, reader);
  const categories = (places, notes, reflections) => {
    const values = {places, notes, reflections};
    return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, {
      bytes: bytes(value), count: name === 'places' ? Object.keys(value).length : value.length,
      limitBytes: name === 'reflections' ? REFLECTION_BYTES : CAPS[name],
    }]));
  };
  const summary = categories => ({categories,
    totalBytes: Object.values(categories).reduce((sum, row) => sum + row.bytes, 0)});
  return {inputBytes,
    persisted: summary(categories(projectPlaces(snapshot.places), projectNotes(snapshot.notes), projectReflections(snapshot.reflections))),
    reader: summary(categories(visible.places, visible.notes, failureLessons(snapshot, reader)))};
}

// A baseline permits no positive projected-byte growth by default. Callers may
// explicitly budget legitimate new facts; negative deltas never offset the other
// surface. Reports contain measurements only, not names, coordinates or prose.
export function auditEpisodicMemory(snapshot, {reader = {}, baseline, maxGrowthBytes = 0} = {}) {
  validate(reader);
  if (!object(reader) || !Number.isSafeInteger(maxGrowthBytes) || maxGrowthBytes < 0 || maxGrowthBytes > AUDIT_INPUT_BYTES)
    throw new TypeError('Invalid audit options');
  const report = measure(snapshot, reader), violations = [];
  for (const surface of ['persisted', 'reader']) {
    for (const [name, row] of Object.entries(report[surface].categories))
      if (row.bytes > row.limitBytes) violations.push(`${surface}.${name}.bytes`);
  }
  let growth = null;
  if (baseline !== undefined) {
    const previous = measure(baseline, reader);
    growth = {limitBytes: maxGrowthBytes};
    for (const surface of ['persisted', 'reader']) {
      growth[`${surface}Bytes`] = report[surface].totalBytes - previous[surface].totalBytes;
      if (growth[`${surface}Bytes`] > maxGrowthBytes) violations.push(`${surface}.growth`);
    }
  }
  return {...report, growth, passed: violations.length === 0, violations};
}

function readInput(file) {
  // Nonblocking open avoids hanging on FIFOs; only regular files are audited.
  // Read at most cap+1 bytes even if a regular file grows after the stat.
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > AUDIT_INPUT_BYTES) throw new TypeError('Invalid audit file');
    const buffer = Buffer.alloc(AUDIT_INPUT_BYTES + 1);
    let used = 0, n;
    while (used < buffer.length && (n = readSync(fd, buffer, used, buffer.length - used, null)) > 0) used += n;
    if (used > AUDIT_INPUT_BYTES) throw new RangeError('Oversized audit input');
    return JSON.parse(buffer.subarray(0, used).toString('utf8'));
  } finally { closeSync(fd); }
}
export function runAuditCLI(args) {
  try {
    const [file, ...flags] = args, options = {}, seen = new Set();
    if (!file || file.startsWith('--') || flags.length % 2) throw new TypeError('Invalid arguments');
    for (let i = 0; i < flags.length; i += 2) {
      const [flag, value] = flags.slice(i, i + 2);
      if (seen.has(flag)) throw new TypeError('Duplicate argument');
      seen.add(flag);
      if (flag === '--baseline') options.baseline = readInput(value);
      else if (flag === '--reader') options.reader = readInput(value);
      else if (flag === '--max-growth-bytes' && /^(0|[1-9][0-9]*)$/.test(value)) options.maxGrowthBytes = Number(value);
      else throw new TypeError('Invalid arguments');
    }
    const report = auditEpisodicMemory(readInput(file), options);
    process.stdout.write(JSON.stringify(report) + '\n');
    return report.passed ? 0 : 1;
  } catch {
    // Never echo source paths, JSON parser excerpts, raw facts or private text.
    process.stderr.write('Invalid or oversized episodic audit input/arguments\n');
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = runAuditCLI(process.argv.slice(2));
