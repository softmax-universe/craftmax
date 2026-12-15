// Standalone OFFLINE inventory comparison, not physical replay qualification (#141).
// Trust is operator-selected, out-of-band: SHA-256 pins commit to the original
// validated replay verdict and independently supplied complete final observations.
// A checksum is not authentication. Never derive trust pins from untrusted inputs.
// No tape changes, production wiring, adapters, network or model calls.
//
// API: verifyFinalOutcome({trust, replayPath, expectedPath, actualPath, outputPath}).
// CLI: node evals/replay/final-outcome.mjs TRUST REPLAY EXPECTED ACTUAL NEW_DIFF
// Use '-' for an absent evidence path. Missing evidence returns unmeasured (exit 3).
// Divergence exits 1, pass 0, invalid input/output 2. stdout/stderr are redacted.
// All input files use encodeEvidence(value): canonical JSON plus one newline.
// The operator's trust file is a local authority decision, NOT self-attestation.
// It binds identity, tape digest, and byte digests of all three evidence files.
// The replay envelope records a prior readTape/replayMind validated verdict; this
// tool does not establish that history itself. Provenance source/revision labels
// plus the independent byte pins are immutable references, not physical proof.
import { openSync, closeSync, readSync, writeSync, fstatSync, fsyncSync, realpathSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const MAX_BYTES = 256 * 1024;
export const MAX_ITEMS = 1024;
const MAX_OUTPUT = 512 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const id = x => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const fail = () => { throw Error('invalid final-outcome evidence'); };

// Strict, work-bounded JSON snapshot: no getters/toJSON, prototypes, aliases,
// symbols, hidden fields, sparse arrays, nonfinite/-0 numbers or silent erasure.
export function encodeEvidence(value) {
  const seen = new WeakSet();
  let nodes = 0, budget = 0;
  const visit = (v, depth) => {
    if (++nodes > 16000 || depth > 16) fail();
    if (typeof v === 'string') {
      budget += Buffer.byteLength(v);
      if (budget > MAX_BYTES) fail();
      return JSON.stringify(v);
    }
    if (v === null || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || Object.is(v, -0)) fail();
      return JSON.stringify(v);
    }
    if (!v || typeof v !== 'object' || seen.has(v) ||
        Object.getPrototypeOf(v) !== (Array.isArray(v) ? Array.prototype : Object.prototype)) fail();
    seen.add(v);
    const keys = Reflect.ownKeys(v);
    if (keys.length > 4096 || keys.some(k => typeof k !== 'string')) fail();
    const descriptors = Object.getOwnPropertyDescriptors(v);
    for (const k of keys) {
      const d = descriptors[k];
      if (!('value' in d) || (!d.enumerable && !(Array.isArray(v) && k === 'length'))) fail();
    }
    const names = Object.keys(v);
    if (Array.isArray(v) && (v.length !== names.length || names.some((k, i) => k !== String(i)))) fail();
    const parts = (Array.isArray(v) ? names : names.sort()).map(k =>
      (Array.isArray(v) ? '' : visit(k, depth + 1) + ':') + visit(descriptors[k].value, depth + 1));
    const raw = Array.isArray(v) ? '[' + parts.join(',') + ']' : '{' + parts.join(',') + '}';
    if (Buffer.byteLength(raw) > MAX_BYTES) fail();
    return raw;
  };
  const raw = visit(value, 0) + '\n';
  if (Buffer.byteLength(raw) > MAX_BYTES) fail();
  return raw;
}
function fields(v, names) {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      JSON.stringify(Object.keys(v).sort()) !== JSON.stringify(names.split(' ').sort())) fail();
}
function identity(v) {
  fields(v, 'body world session');
  if (!Object.values(v).every(id)) fail();
}
function sameIdentity(a, b) {
  identity(a);
  if (['body', 'world', 'session'].some(k => a[k] !== b[k])) fail();
}
function read(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES) fail();
    const buf = Buffer.alloc(stat.size + 1);
    let n = 0;
    while (n < buf.length) {
      const count = readSync(fd, buf, n, buf.length - n, null);
      if (!count) break;
      n += count;
    }
    if (n !== stat.size) fail();
    const raw = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(buf.subarray(0, n));
    const value = JSON.parse(raw);
    // Exact canonical round-trip rejects duplicate/escaped duplicate keys, BOM,
    // rounded numeric lexemes, -0, invalid UTF-8 and all other lossy decoding.
    if (encodeEvidence(value) !== raw) fail();
    return {value, sha256: digest(buf.subarray(0, n))};
  } finally { closeSync(fd); }
}
function observation(v, trustedIdentity) {
  fields(v, 'format version identity phase complete provenance items');
  if (v.format !== 'craftmax-final-observation' || v.version !== 1 ||
      v.phase !== 'final' || v.complete !== true) fail();
  sameIdentity(v.identity, trustedIdentity);
  fields(v.provenance, 'source revision');
  if (!id(v.provenance.source) || !hex(v.provenance.revision)) fail();
  if (!Array.isArray(v.items) || v.items.length > MAX_ITEMS) fail();
  const items = new Map();
  for (const row of v.items) {
    fields(row, 'item count');
    if (!id(row.item) || !Number.isSafeInteger(row.count) || row.count < 0 || items.has(row.item)) fail();
    items.set(row.item, row.count);
  }
  return items;
}
function writeDiff(path, value) {
  // Raw diff is private and must never overwrite an existing path or follow a
  // final symlink. Parent directory is operator-owned; keep it private too.
  const raw = JSON.stringify(value) + '\n';
  if (Buffer.byteLength(raw) > MAX_OUTPUT) fail();
  const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    const bytes = Buffer.from(raw);
    for (let n = 0; n < bytes.length;) {
      const count = writeSync(fd, bytes, n, bytes.length - n);
      if (!count) fail();
      n += count;
    }
    fsyncSync(fd);
  } finally { closeSync(fd); }
}

export function verifyFinalOutcome({trust, replayPath, expectedPath, actualPath, outputPath}) {
  // Snapshot and validate the authority before reading evidence; caller mutation
  // cannot change the pins/identity mid-verification.
  trust = JSON.parse(encodeEvidence(trust));
  fields(trust, 'format version identity tapeSha256 replaySha256 expectedSha256 actualSha256');
  if (trust.format !== 'craftmax-final-trust' || trust.version !== 1) fail();
  identity(trust.identity);
  for (const k of ['tapeSha256', 'replaySha256', 'expectedSha256', 'actualSha256']) {
    if (trust[k] !== null && !hex(trust[k])) fail();
  }
  if (!replayPath || !expectedPath || !actualPath ||
      ['tapeSha256', 'replaySha256', 'expectedSha256', 'actualSha256'].some(k => trust[k] === null)) {
    return {status: 'unmeasured', scope: 'offline-final-inventory', reason: 'missing-evidence'};
  }
  let replay, expected, actual;
  try {
    replay = read(replayPath); expected = read(expectedPath); actual = read(actualPath);
  } catch (error) {
    if (error.code === 'ENOENT') return {status: 'unmeasured', scope: 'offline-final-inventory', reason: 'missing-evidence'};
    throw error;
  }
  if (replay.sha256 !== trust.replaySha256 || expected.sha256 !== trust.expectedSha256 ||
      actual.sha256 !== trust.actualSha256) fail();
  const r = replay.value;
  fields(r, 'format version identity tapeSha256 verdict');
  if (r.format !== 'craftmax-validated-replay-verdict' || r.version !== 1 || r.tapeSha256 !== trust.tapeSha256) fail();
  sameIdentity(r.identity, trust.identity);
  if (r.verdict?.status === 'diverged') {
    fields(r.verdict, 'status step field');
    if (!Number.isSafeInteger(r.verdict.step) || r.verdict.step < 1 || r.verdict.step > 100000 ||
        !['actions', 'memory'].includes(r.verdict.field)) fail();
  } else {
    fields(r.verdict, 'status steps');
    if (r.verdict.status !== 'passed' || !Number.isSafeInteger(r.verdict.steps) ||
        r.verdict.steps < 1 || r.verdict.steps > 100000) fail();
  }
  const e = observation(expected.value, trust.identity), a = observation(actual.value, trust.identity);
  if (r.verdict.status !== 'passed') return {status: 'unmeasured', scope: 'offline-final-inventory', reason: 'replay-not-passed'};
  // Complete inventories treat omitted item types as zero, never unknown counts.
  const diff = [...new Set([...e.keys(), ...a.keys()])].sort().flatMap(item => {
    const expected = e.get(item) ?? 0, actual = a.get(item) ?? 0;
    return expected === actual ? [] : [{item, expected, actual, delta: actual - expected}];
  });
  if (diff.length) {
    writeDiff(outputPath, {format: 'craftmax-final-outcome-diff', version: 1, identity: trust.identity,
      tapeSha256: trust.tapeSha256, replaySha256: trust.replaySha256,
      expectedSha256: trust.expectedSha256, actualSha256: trust.actualSha256, diff});
  }
  // Bounded aggregates only: never print private IDs, item names, values or paths.
  return {status: diff.length ? 'diverged' : 'passed', scope: 'offline-final-inventory', differences: diff.length};
}
export function main(args = process.argv.slice(2)) {
  try {
    if (args.length !== 5) fail();
    const [trustPath, ...paths] = args;
    const [replayPath, expectedPath, actualPath, outputPath] = paths.map(p => p === '-' ? null : p);
    const result = verifyFinalOutcome({trust: read(trustPath).value, replayPath, expectedPath, actualPath, outputPath});
    console.log(JSON.stringify(result));
    return {passed: 0, diverged: 1, unmeasured: 3}[result.status];
  } catch {
    console.error('Final-outcome verification rejected; no passing measurement.');
    return 2;
  }
}
if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(new URL(import.meta.url))).href) process.exitCode = main();
