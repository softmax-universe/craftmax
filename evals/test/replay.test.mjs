import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, statSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { MindTape, readTape, replayMind } from '../replay/mind.mjs';
import { initialMemory, step } from '../../minds/core/index.js';
import { body, start, done } from '../../minds/test-support/core-harness.js';
import { createModelPort } from '../../minds/model-port/index.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'craftmax-replay-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'mind.jsonl');
}
function record(path, events) {
  const tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
  for (const event of events) tape.advance(event);
  tape.finish();
}

test('offline replay: 1000 existing golden steps, actions and full memory agree', t => {
  const path = fixture(t);
  const golden = readFileSync(new URL('../../minds/test/fixtures/pure-1000.jsonl', import.meta.url), 'utf8').trim().split('\n').map(JSON.parse);
  const tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
  for (const row of golden) {
    const out = tape.advance(row.event);
    assert.deepEqual(out.actions, row.actions);
  }
  tape.finish();
  const loaded = readTape(path);
  assert.equal(loaded.steps.length, 1000);
  assert.deepEqual(loaded.steps.map(s => s.memory_sha256), golden.map(s => s.memory_sha256));
  assert.deepEqual(replayMind(loaded, { body }), { status: 'passed', steps: 1000 });
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test('decision mutation reports the first changed action at the exact step', t => {
  const path = fixture(t); record(path, [start(), { kind: 'mc.state', body, payload: {} }]);
  const altered = (event, memory) => {
    const out = step(event, memory);
    if (event.kind === 'mc.state') out.actions.push({ kind: 'mc.stop', body, payload: {} });
    return out;
  };
  assert.deepEqual(replayMind(readTape(path), { body, step: altered }), { status: 'diverged', step: 2, field: 'actions' });
});

test('memory-only drift is detected before a later decision changes', t => {
  const path = fixture(t); record(path, [start()]);
  const altered = (e, m) => { const out = step(e, m); out.memory.extra = true; return out; };
  assert.deepEqual(replayMind(readTape(path), { body, step: altered }), { status: 'diverged', step: 1, field: 'memory' });
});

test('recorded llm.reply replays offline without dispatching a model', async t => {
  const path = fixture(t);
  const tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
  let out = tape.advance(start());
  for (let i = 0; i < 3; i++) out = tape.advance(done(out.memory.inFlight));
  out = tape.advance({ kind: 'mc.result', body, correlation_id: out.memory.inFlight.action.correlation_id,
    payload: { status: 'rejected', code: 'occupied', note: 'placement blocked', evidence: {} } });
  const request = out.actions.find(a => a.kind === 'llm.complete');
  assert.ok(request);
  const reply = { ...await createModelPort().dispatch(request), body };
  tape.advance(reply);
  tape.advance(done(out.memory.stop));
  tape.finish();
  assert.deepEqual(replayMind(readTape(path), { body }), { status: 'passed', steps: 7 });
});

test('incomplete capture and crash tails never pass as a shorter session', t => {
  const path = fixture(t);
  const tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
  tape.advance(start()); tape.close();
  assert.throws(() => readTape(path), /incomplete/);
  assert.throws(() => tape.finish(), /closed/);
});

test('checksum corruption, extra lines and unsupported wire logs fail closed', t => {
  const path = fixture(t); record(path, [start()]);
  const raw = readFileSync(path, 'utf8');
  writeFileSync(path, raw.replace('move-1', 'move-2'));
  assert.throws(() => readTape(path), /checksum/);
  writeFileSync(path, raw + '{}\n'); assert.throws(() => readTape(path));
  writeFileSync(path, '{"version":1,"kind":"wire"}\n'); assert.throws(() => readTape(path), /format/);
  writeFileSync(path, raw.slice(0, -1)); assert.throws(() => readTape(path), /incomplete/);
});

test('a prepended UTF-8 BOM cannot disappear before byte-checksum verification', t => {
  const path = fixture(t); record(path, [start()]);
  const raw = readFileSync(path);
  writeFileSync(path, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), raw]));
  assert.throws(() => readTape(path), /BOM|checksum|JSON/);
});

test('explicit helper binding and nonempty sessions are mandatory', t => {
  const path = fixture(t); record(path, [start()]);
  assert.throws(() => replayMind(readTape(path), { body: 'other' }), /body/);
  assert.throws(() => replayMind(readTape(path)), /body/);
  const empty = fixture(t), tape = new MindTape(empty, { body, initialMemory: initialMemory(body) });
  assert.throws(() => tape.finish(), /empty/); tape.close();
  assert.throws(() => readTape(empty));
});

test('capture never overwrites evidence or follows a symlink', t => {
  const path = fixture(t); record(path, [start()]);
  assert.throws(() => new MindTape(path, { body, initialMemory: initialMemory(body) }));
  symlinkSync(path, path + '.link');
  assert.throws(() => new MindTape(path + '.link', { body, initialMemory: initialMemory(body) }));
  assert.throws(() => readTape(path + '.link'));
});

test('foreign events and lossy JSON poison the capture rather than silently drop data', t => {
  for (const event of [{ kind: 'mc.state', body: 'other', payload: {} }, { ...start(), extra: undefined },
    { ...start(), bad: NaN }, { ...start(), bad: -0 }, { ...start(), bad: new Date() }]) {
    const path = fixture(t), tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
    assert.throws(() => tape.advance(event));
    assert.throws(() => tape.finish()); tape.close();
    assert.throws(() => readTape(path));
  }
});

test('caller mutations cannot change recorder memory or captured inputs', t => {
  const path = fixture(t), memory = initialMemory(body);
  const tape = new MindTape(path, { body, initialMemory: memory });
  memory.body = 'other';
  const event = start(), out = tape.advance(event);
  event.payload.id = 'changed'; out.memory.body = 'other'; out.actions.length = 0;
  tape.advance({ kind: 'mc.state', body, payload: {} }); tape.finish();
  assert.deepEqual(replayMind(readTape(path), { body }), { status: 'passed', steps: 2 });
});

test('structurally invalid tapes fail even with a recomputed valid checksum', t => {
  const path = fixture(t); record(path, [start()]);
  const original = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
  for (const mutate of [r => { r[0].version = 2; }, r => { r[0].mind = 'untrusted-code'; },
    r => { r[1].seq = 2; }, r => { r[1].event.body = 'other'; }, r => { r[1].extra = true; },
    r => { r[1].actions = {}; }, r => { r[1].memory_sha256 = 'x'; }, r => { r.at(-1).steps = 0; }]) {
    const rows = structuredClone(original); mutate(rows);
    const prefix = rows.slice(0, -1).map(JSON.stringify).join('\n') + '\n';
    rows.at(-1).sha256 = createHash('sha256').update(prefix).digest('hex');
    writeFileSync(path, prefix + JSON.stringify(rows.at(-1)) + '\n');
    assert.throws(() => readTape(path));
  }
});

test('unvalidated API tapes, excessive nesting and oversized events never pass', t => {
  assert.throws(() => replayMind({ header: { body }, steps: [] }, { body }), /validation/);
  for (const payload of ['x'.repeat(1024 * 1024), Array.from({ length: 1 }).reduce(v => {
    for (let i = 0; i < 130; i++) v = { nested: v }; return v;
  }, {})]) {
    const path = fixture(t), tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
    assert.throws(() => tape.advance({ kind: 'mc.state', body, payload }));
    assert.throws(() => tape.finish()); assert.throws(() => readTape(path));
  }
});

test('JSON accessors, nonenumerable fields, sparse arrays and cycles are rejected without evaluation', t => {
  const accessor = { ...start() }; let accessed = false;
  Object.defineProperty(accessor, 'hidden', { get() { accessed = true; return 'secret'; }, enumerable: true });
  const hidden = { ...start() }; Object.defineProperty(hidden, 'hidden', { value: 'lost' });
  const cyclic = start(); cyclic.payload.self = cyclic;
  for (const e of [accessor, hidden, { ...start(), payload: Array(1) }, cyclic]) {
    const path = fixture(t), tape = new MindTape(path, { body, initialMemory: initialMemory(body) });
    assert.throws(() => tape.advance(e)); assert.throws(() => tape.finish());
  }
  assert.equal(accessed, false);
});

test('array subclasses with inherited toJSON cannot produce a false capture baseline', t => {
  class Rewritten extends Array { toJSON() { return ['rewritten']; } }
  const memory = initialMemory(body); memory.banned = new Rewritten();
  const path = fixture(t);
  assert.throws(() => new MindTape(path, { body, initialMemory: memory }), /lossy|prototype/);
});

test('header and event identity getters are rejected before invocation', t => {
  let calls = 0;
  const memory = initialMemory(body);
  Object.defineProperty(memory, 'body', { enumerable: true, get() { calls++; return body; } });
  assert.throws(() => new MindTape(fixture(t), { body, initialMemory: memory }));
  for (const key of ['kind', 'body']) {
    const tape = new MindTape(fixture(t), { body, initialMemory: initialMemory(body) });
    const e = start();
    Object.defineProperty(e, key, { enumerable: true, get() { calls++; return key === 'kind' ? 'job.start' : body; } });
    assert.throws(() => tape.advance(e)); assert.throws(() => tape.finish());
  }
  assert.equal(calls, 0);
});

test('newline-dense bounded files return invalid-input instead of exhausting a small heap', t => {
  const path = fixture(t); writeFileSync(path, Buffer.alloc(32 * 1024 * 1024, 10));
  const cli = new URL('../replay/run.mjs', import.meta.url).pathname;
  const result = spawnSync(process.execPath, ['--max-old-space-size=128', cli, 'mind', path, '--body', body],
    { encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.signal, null);
  assert.equal(result.stdout, '');
});

test('duplicate JSON members, including escaped nested reply keys, fail closed', t => {
  const path = fixture(t); record(path, [start()]);
  const original = readFileSync(path, 'utf8').trim().split('\n');
  for (const change of [line => line.replace('"seq":1', '"seq":9,"seq":1'),
    line => line.replace('"move-1"', '"move-1"').replace('"id":"move-1"', '"id":"wrong","\\u0069d":"move-1"')]) {
    const lines = [...original]; lines[1] = change(lines[1]);
    assert.notEqual(lines[1], original[1]);
    const prefix = lines.slice(0, -1).join('\n') + '\n';
    const end = JSON.parse(lines.at(-1)); end.sha256 = createHash('sha256').update(prefix).digest('hex');
    writeFileSync(path, prefix + JSON.stringify(end) + '\n');
    assert.throws(() => readTape(path), /duplicate/);
  }
});

test('expanded DAG payload is bounded before serialization and poisons capture promptly', t => {
  const path = fixture(t);
  const code = `import assert from 'node:assert/strict';
    import {MindTape} from ${JSON.stringify(new URL('../replay/mind.mjs', import.meta.url).href)};
    import {initialMemory} from ${JSON.stringify(new URL('../../minds/core/index.js', import.meta.url).href)};
    const tape = new MindTape(${JSON.stringify(path)}, {body:'dag', initialMemory:initialMemory('dag')});
    let payload = {}; for(let i=0;i<28;i++) payload = {a:payload,b:payload};
    assert.throws(()=>tape.advance({kind:'mc.state',body:'dag',payload}));
    assert.throws(()=>tape.finish());`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 5000 });
  assert.equal(out.status, 0, out.stderr); assert.equal(out.signal, null);
});

test('CLI runs mind offline, rejects a mind tape in world mode and returns nonzero on invalid input', t => {
  const path = fixture(t); record(path, [start()]);
  const cli = new URL('../replay/run.mjs', import.meta.url).pathname;
  const env = { ...process.env, NODE_OPTIONS: `--require=${new URL('../../minds/test-support/no-network.cjs', import.meta.url).pathname}` };
  const run = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env });
  const ok = run(['mind', path, '--body', body]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { status: 'passed', steps: 1 });
  for (const args of [['world', path], ['mind', path], ['mind', path, '--body', 'other']]) assert.equal(run(args).status, 2);
  const rows = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse);
  rows[1].actions = [];
  const prefix = rows.slice(0, -1).map(JSON.stringify).join('\n') + '\n';
  rows.at(-1).sha256 = createHash('sha256').update(prefix).digest('hex');
  writeFileSync(path, prefix + JSON.stringify(rows.at(-1)) + '\n');
  const diverged = run(['mind', path, '--body', body]);
  assert.equal(diverged.status, 1, diverged.stderr);
  assert.deepEqual(JSON.parse(diverged.stdout), { status: 'diverged', step: 1, field: 'actions' });
});
