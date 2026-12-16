// Authored offline fixtures only. No physical capture/replay qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync, readFileSync, statSync, symlinkSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {encodeEvidence, verifyFinalOutcome, MAX_BYTES, MAX_ITEMS} from '../replay/final-outcome.mjs';
import {MindTape, readTape, replayMind} from '../replay/mind.mjs';
import {initialMemory} from '../../minds/core/index.js';
import {body, start} from '../../minds/test-support/core-harness.js';
const CLI = fileURLToPath(new URL('../replay/final-outcome.mjs', import.meta.url));
const sha = x => createHash('sha256').update(x).digest('hex');
const identity = {body: 'private-helper', world: 'private-world', session: 'private-session'};
const revision = 'a'.repeat(64), tapeSha256 = 'b'.repeat(64);
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'final-outcome-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const replay = {format: 'craftmax-validated-replay-verdict', version: 1, identity,
    tapeSha256, verdict: {status: 'passed', steps: 7}};
  const observation = () => ({format: 'craftmax-final-observation', version: 1,
    identity: {...identity}, phase: 'final', complete: true,
    provenance: {source: 'authored-offline-fixture', revision},
    items: [{item: 'minecraft:stone', count: 64}, {item: 'minecraft:dirt', count: 4}]});
  const expected = observation(), actual = observation();
  const trust = {format: 'craftmax-final-trust', version: 1, identity, tapeSha256,
    replaySha256: null, expectedSha256: null, actualSha256: null};
  const args = {trust, replayPath: join(dir, 'replay'), expectedPath: join(dir, 'expected'),
    actualPath: join(dir, 'actual'), outputPath: join(dir, 'private-diff')};
  function save() {
    for (const [name, value] of Object.entries({replay, expected, actual})) {
      const raw = encodeEvidence(value);
      writeFileSync(args[name + 'Path'], raw);
      trust[name + 'Sha256'] = sha(raw);
    }
    writeFileSync(join(dir, 'trust'), encodeEvidence(trust));
  }
  function rawActual(raw) { writeFileSync(args.actualPath, raw); trust.actualSha256 = sha(raw); }
  save();
  return {dir, replay, expected, actual, trust, args, save, rawActual};
}
test('real authored MindTape validation/parity is independent of final observation equality', t => {
  const f = fixture(t), path = join(f.dir, 'mind-tape');
  const tape = new MindTape(path, {body, initialMemory: initialMemory(body)});
  tape.advance(start()); const seal = tape.finish();
  const loaded = readTape(path, {expectedSha256: seal});
  const verdict = replayMind(loaded, {body});
  assert.deepEqual(verdict, {status: 'passed', steps: 1});
  f.replay.verdict = verdict; f.replay.tapeSha256 = seal;
  for (const value of [f.replay, f.expected, f.actual]) value.identity = {...identity, body};
  f.trust.identity = {...identity, body}; f.trust.tapeSha256 = seal; f.save();
  assert.equal(verifyFinalOutcome(f.args).status, 'passed');
  const originalSteps = structuredClone(loaded.steps);
  f.actual.items[0].count--; f.save();
  assert.equal(verifyFinalOutcome(f.args).status, 'diverged');
  assert.deepEqual(loaded.steps, originalSteps);
  assert.deepEqual(replayMind(loaded, {body}), verdict);
});
test('same validated replay and steps: changed inventory diverges with exact private diff', t => {
  const f = fixture(t);
  const originalReplay = readFileSync(f.args.replayPath);
  f.actual.items = [{item: 'minecraft:stone', count: 62}, {item: 'minecraft:apple', count: 1}];
  f.save();
  assert.deepEqual(readFileSync(f.args.replayPath), originalReplay);
  assert.deepEqual(verifyFinalOutcome(f.args), {status: 'diverged', scope: 'offline-final-inventory', differences: 3});
  assert.deepEqual(JSON.parse(readFileSync(f.args.outputPath)), {
    format: 'craftmax-final-outcome-diff', version: 1, identity, tapeSha256,
    replaySha256: f.trust.replaySha256, expectedSha256: f.trust.expectedSha256, actualSha256: f.trust.actualSha256,
    diff: [{item: 'minecraft:apple', expected: 0, actual: 1, delta: 1},
      {item: 'minecraft:dirt', expected: 4, actual: 0, delta: -4},
      {item: 'minecraft:stone', expected: 64, actual: 62, delta: -2}]
  });
  assert.equal(statSync(f.args.outputPath).mode & 0o777, 0o600);
});
test('equal complete inventories pass independent of item order and explicit zeros', t => {
  const f = fixture(t); f.actual.items.reverse(); f.actual.items.push({item: 'minecraft:air', count: 0}); f.save();
  assert.equal(verifyFinalOutcome(f.args).status, 'passed');
  assert.throws(() => statSync(f.args.outputPath), {code: 'ENOENT'});
});
test('replay verdict step bounds match the validated MindTape ceiling', t => {
  const f = fixture(t);
  // mind.mjs MAX_STEPS is 100000; longer verdicts cannot come from readTape.
  f.replay.verdict.steps = 100000; f.save();
  assert.equal(verifyFinalOutcome(f.args).status, 'passed');
  f.replay.verdict.steps = 100001; f.save();
  assert.throws(() => verifyFinalOutcome(f.args));
  f.replay.verdict = {status: 'diverged', step: 100000, field: 'memory'}; f.save();
  assert.equal(verifyFinalOutcome(f.args).status, 'unmeasured');
  f.replay.verdict.step = 100001; f.save();
  assert.throws(() => verifyFinalOutcome(f.args));
});
test('absent evidence or pins never pass, even with successful step replay', t => {
  const f = fixture(t);
  for (const k of ['replayPath', 'expectedPath', 'actualPath']) {
    assert.equal(verifyFinalOutcome({...f.args, [k]: null}).status, 'unmeasured');
  }
  for (const k of ['tapeSha256', 'replaySha256', 'expectedSha256', 'actualSha256']) {
    assert.equal(verifyFinalOutcome({...f.args, trust: {...f.trust, [k]: null}}).status, 'unmeasured');
  }
  rmSync(f.args.actualPath);
  assert.equal(verifyFinalOutcome(f.args).status, 'unmeasured');
});
test('trusted pins prevent substituted observations and replay verdicts', t => {
  const f = fixture(t);
  f.actual.items[0].count--; writeFileSync(f.args.actualPath, encodeEvidence(f.actual));
  assert.throws(() => verifyFinalOutcome(f.args));
  f.save(); f.replay.verdict.steps++; writeFileSync(f.args.replayPath, encodeEvidence(f.replay));
  assert.throws(() => verifyFinalOutcome(f.args));
});
test('identity, provenance, completeness, phase and replay validation fail closed', t => {
  const f = fixture(t);
  const mutations = [
    () => {f.actual.identity.body = 'foreign';},
    () => {f.actual.identity.world = 'foreign';},
    () => {f.actual.identity.session = 'foreign';},
    () => {f.actual.complete = false;}, () => {f.actual.phase = 'initial';},
    () => {delete f.actual.provenance;}, () => {f.actual.provenance.revision = 'mutable-main';},
    () => {f.actual.items[0].count = -1;}, () => {f.actual.items[0].count = 1.5;},
    () => {f.actual.items[0].count = Number.MAX_SAFE_INTEGER + 1;},
    () => {f.actual.items.push({...f.actual.items[0]});},
    () => {f.replay.tapeSha256 = 'c'.repeat(64);},
    () => {f.replay.identity = {...identity, world: 'foreign'};},
    () => {f.replay.verdict.status = 'recorded';},
    () => {f.replay.verdict.steps = 0;}
  ];
  const a = structuredClone(f.actual), r = structuredClone(f.replay);
  for (const mutate of mutations) {
    Object.keys(f.actual).forEach(k => delete f.actual[k]); Object.assign(f.actual, structuredClone(a));
    Object.keys(f.replay).forEach(k => delete f.replay[k]); Object.assign(f.replay, structuredClone(r));
    mutate(); f.save(); assert.throws(() => verifyFinalOutcome(f.args));
  }
});
test('non-passing actual replayMind verdict cannot qualify final equality', t => {
  const f = fixture(t), path = join(f.dir, 'diverged-tape');
  const tape = new MindTape(path, {body, initialMemory: initialMemory(body)});
  tape.advance(start()); tape.finish();
  f.replay.verdict = replayMind(readTape(path), {body, step: (_event, memory) => ({
    memory, actions: [{kind: 'mc.stop', body, payload: {}}]
  })});
  assert.deepEqual(f.replay.verdict, {status: 'diverged', step: 1, field: 'actions'});
  f.save(); assert.equal(verifyFinalOutcome(f.args).status, 'unmeasured');
});
test('field-name delimiter collisions cannot bypass identity validation', t => {
  const f = fixture(t);
  for (const value of [f.trust, f.replay, f.expected, f.actual]) value.identity = {'body session world': 'x'};
  f.save(); assert.throws(() => verifyFinalOutcome(f.args));
  f.trust.identity = identity; f.save();
  assert.throws(() => verifyFinalOutcome(f.args));
});
test('strict JSON rejects lossy input values without invoking accessors', () => {
  let invoked = false;
  const getter = Object.defineProperty({}, 'x', {enumerable: true, get() {invoked = true; return 1;}});
  const hidden = Object.defineProperty({}, 'x', {value: 1});
  const cycle = {}; cycle.x = cycle;
  for (const v of [undefined, NaN, Infinity, -Infinity, -0, new Date(), getter, hidden, cycle,
    [1,,3], Object.assign([], {extra: 1}), {x: undefined}, {[Symbol('x')]: 1}, Object.create(null)]) {
    assert.throws(() => encodeEvidence(v));
  }
  assert.equal(invoked, false);
});
test('duplicate JSON members, numeric rounding, invalid UTF8, BOM and malformed input rejected', t => {
  const f = fixture(t), raw = encodeEvidence(f.actual);
  for (const bad of [raw.replace('"count":64', '"count":64,"count":64'),
    raw.replace('"count":64', '"count":64,"co\\u0075nt":64'),
    raw.replace('"count":64', '"count":64.00000000000000001'),
    raw.replace('"count":64', '"count":1e999'), raw.replace('"count":64', '"count":-0'),
    '\ufeff' + raw, raw.slice(0, -2), Buffer.from([0xff]), '[]\n']) {
    f.rawActual(bad); assert.throws(() => verifyFinalOutcome(f.args));
  }
});
test('bounded bytes, item count, depth and expanded JSON work', t => {
  const f = fixture(t);
  f.rawActual(' '.repeat(MAX_BYTES + 1)); assert.throws(() => verifyFinalOutcome(f.args));
  f.actual.items = Array.from({length: MAX_ITEMS + 1}, (_, i) => ({item: `minecraft:i${i}`, count: 0}));
  f.save(); assert.throws(() => verifyFinalOutcome(f.args));
  let nested = {}; for (let i = 0; i < 18; i++) nested = {nested};
  assert.throws(() => encodeEvidence(nested));
  assert.throws(() => encodeEvidence('x'.repeat(MAX_BYTES + 1)));
  const shared = {x: 1}; assert.throws(() => encodeEvidence([shared, shared]));
});
test('input symlinks, directories, existing diff and output symlink are rejected', t => {
  const f = fixture(t), link = join(f.dir, 'link'); symlinkSync(f.args.actualPath, link);
  assert.throws(() => verifyFinalOutcome({...f.args, actualPath: link}));
  assert.throws(() => verifyFinalOutcome({...f.args, actualPath: f.dir}));
  f.actual.items[0].count--; f.save();
  writeFileSync(f.args.outputPath, 'preserve');
  assert.throws(() => verifyFinalOutcome(f.args)); assert.equal(readFileSync(f.args.outputPath, 'utf8'), 'preserve');
  rmSync(f.args.outputPath); symlinkSync(f.args.actualPath, f.args.outputPath);
  assert.throws(() => verifyFinalOutcome(f.args));
});
test('symlink CLI invocation verifies mismatches rather than silently succeeding', t => {
  const f = fixture(t), link = join(f.dir, 'cli.mjs');
  symlinkSync(CLI, link);
  f.actual.items[0].count--; f.save();
  const result = spawnSync(process.execPath, [link, join(f.dir, 'trust'), f.args.replayPath,
    f.args.expectedPath, f.args.actualPath, f.args.outputPath], {encoding: 'utf8'});
  assert.equal(result.status, 1); assert.equal(JSON.parse(result.stdout).status, 'diverged');
  assert.equal(JSON.parse(readFileSync(f.args.outputPath)).diff.length, 1);
});
test('CLI returns bounded redacted summaries and fixed invalid diagnostic', t => {
  const f = fixture(t);
  const run = paths => spawnSync(process.execPath, [CLI, ...paths], {encoding: 'utf8'});
  const paths = [join(f.dir, 'trust'), f.args.replayPath, f.args.expectedPath, f.args.actualPath, f.args.outputPath];
  assert.equal(run(paths).status, 0);
  f.actual.items = Array.from({length: MAX_ITEMS}, (_, i) => ({item: `private:item${i}`, count: i})); f.save();
  const result = run(paths); assert.equal(result.status, 1); assert.ok(result.stdout.length < 160);
  assert.ok(!/private|minecraft|helper|world|session/.test(result.stdout));
  assert.ok(statSync(f.args.outputPath).size < 512 * 1024);
  const bad = run(paths); assert.equal(bad.status, 2); assert.equal(bad.stdout, '');
  assert.equal(bad.stderr, 'Final-outcome verification rejected; no passing measurement.\n');
  paths[3] = '-'; assert.equal(run(paths).status, 3);
});
