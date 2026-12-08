import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createModelPort, recordedBackend, recordingKey } from '../model-port/index.js';
import { HelperRuntime, HelperMemory, CAPS } from '../memory/index.js';
const worker = fileURLToPath(new URL('../test-support/memory-worker.js', import.meta.url));
const temp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craftmax-memory-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
function run(dir, boundary = '', count = 0, destination = 'target') {
  return spawnSync(process.execPath, [worker, dir, boundary, String(count), destination], { encoding: 'utf8', timeout: 15000 });
}
function success(result) { assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); }

test('T-MIND-memory: SIGKILL after each of six step commits preserves final world', t => {
  const baseline = success(run(temp(t)));
  assert.equal(baseline.status, 'done'); assert.equal(baseline.world.mutations, 2);
  for (let boundary = 1; boundary <= 6; boundary++) {
    const dir = temp(t), killed = run(dir, 'step', boundary);
    assert.equal(killed.signal, 'SIGKILL', `step ${boundary}: ${killed.stderr}`);
    assert.deepEqual(success(run(dir)), baseline, `restart after step ${boundary}`);
  }
});
test('T-MIND-memory: SIGKILL after each of five external effects before receipt commit retries identical IDs', t => {
  const baseline = success(run(temp(t)));
  for (let boundary = 1; boundary <= 5; boundary++) {
    const dir = temp(t), killed = run(dir, 'delivery', boundary);
    assert.equal(killed.signal, 'SIGKILL', `delivery ${boundary}`);
    assert.deepEqual(success(run(dir)), baseline);
  }
});
test('T-MIND-memory: owner-grounded storage survives a new process/session without asking', t => {
  const dir = temp(t);
  new HelperRuntime(dir, 'helper-memory', {authorId:'p_owner'}).rememberPlace('storage', { x: 4, y: 64, z: 1 });
  const result = success(run(dir, '', 0, 'storage'));
  assert.equal(result.status, 'done');
  assert.deepEqual(result.world.blocks, { '4,64,1': 'minecraft:stone' });
  assert.equal(result.world.reply, 'I moved the block.');
});
test('T-MIND-memory: copying only helper directory to another host resumes mid-job', t => {
  const first = temp(t), second = temp(t);
  assert.equal(run(first, 'step', 3).signal, 'SIGKILL');
  const source = new HelperRuntime(first, 'helper-memory');
  const target = new HelperRuntime(second, 'helper-memory');
  fs.cpSync(source.store.directory, target.store.directory, { recursive: true });
  // The fixture world stands for the same remote adapter, not helper-owned data.
  fs.copyFileSync(path.join(first, 'fixture-world.json'), path.join(second, 'fixture-world.json'));
  assert.deepEqual(success(run(second)), success(run(temp(t))));
});
test('atomic generation selects all three files; orphan/torn snapshots ignored, corrupt committed data fails closed', t => {
  const rt = new HelperRuntime(temp(t), 'h', {authorId:'p_owner'});
  rt.rememberPlace('storage', { x: 1, y: 2, z: 3 });
  const s = rt.snapshot();
  const orphan = path.join(rt.store.directory, 'g-00000000-0000-0000-0000-000000000000');
  fs.mkdirSync(orphan); fs.writeFileSync(path.join(orphan, 'job.json'), '{');
  assert.deepEqual(rt.snapshot(), s);
  rt.rememberPreference('reply-style', 'brief'); assert.equal(fs.existsSync(orphan), false);
  const current = JSON.parse(fs.readFileSync(path.join(rt.store.directory, 'CURRENT')));
  fs.writeFileSync(path.join(rt.store.directory, current, 'places.json'), '{');
  assert.throws(() => rt.snapshot(), SyntaxError);
});
test('helper isolation, path-like IDs, per-file caps and bounded oldest-first preferences', t => {
  const root = temp(t), a = new HelperRuntime(root, '../h', {authorId:'p_owner'}), b = new HelperRuntime(root, 'h');
  a.rememberPlace('storage', { x: 1, y: 2, z: 3 }); assert.deepEqual(b.snapshot().places, {});
  assert.equal(path.dirname(a.store.directory), root);
  for (let i = 0; i < 200; i++) a.rememberPreference('material', `minecraft:block_${i}`);
  const s = a.snapshot();
  assert.ok(Buffer.byteLength(JSON.stringify(s.notes) + '\n') <= CAPS.notes);
  assert.equal(s.notes.at(-1).value, 'minecraft:block_199');
  assert.notEqual(s.notes[0].value, 'minecraft:block_0');
  const prior = a.snapshot(); const tooBig = structuredClone(prior); tooBig.core.banned = ['x'.repeat(CAPS.job)];
  assert.throws(() => a.store.save(tooBig), /cap/); assert.deepEqual(a.snapshot(), prior);
  assert.throws(() => a.rememberPreference('chat', 'other player transcript'), /invalid/);
  assert.throws(() => a.rememberPlace('../escape', { x: 1, y: 2, z: 3 }), /invalid/);
  assert.throws(() => new HelperMemory(root, ''), /invalid/);
});
test('observations and raw result/player text are never retained; wrong helper and unknown place fail', t => {
  const rt = new HelperRuntime(temp(t), 'h');
  rt.accept({ kind: 'mc.state', body: 'h', payload: { entities: [{ name: 'PRIVATE PLAYER' }] } });
  assert.equal(JSON.stringify(rt.snapshot()).includes('PRIVATE'), false);
  assert.throws(() => rt.accept({ body: 'other' }), /wrong helper/);
  assert.throws(() => rt.accept({ kind: 'job.start', body: 'h', payload: { id: 'j', kind: 'move-block', params: { from: { x: 0, y: 0, z: 0 }, to: 'unknown', block: 'minecraft:stone' } } }), /unknown/);
});
test('delivery failure leaves durable outbox intact; invalid receipt fails closed', async t => {
  const rt = new HelperRuntime(temp(t), 'h');
  rt.accept({ kind: 'job.start', body: 'h', payload: { id: 'j', kind: 'move-block', params: { from: { x: 0, y: 0, z: 0 }, to: { x: 1, y: 0, z: 0 }, block: 'minecraft:stone' } } });
  const pending = rt.snapshot();
  await assert.rejects(rt.drain(async () => { throw new Error('disconnected'); }), /disconnected/);
  assert.deepEqual(rt.snapshot(), pending);
  await assert.rejects(rt.drain(async () => ({ body: 'other' })), /invalid delivery/);
  assert.deepEqual(rt.snapshot(), pending);
  assert.throws(() => rt.accept({ kind: 'body.gone', body: 'h' }), /drain/);
});
test('bounded admission reserves receipt/escalation headroom; namespaced evidence survives', t => {
  const rt = new HelperRuntime(temp(t), 'h');
  const start = { kind: 'job.start', body: 'h', payload: { id: 'j', kind: 'move-block', params: { from: { x: 0, y: 0, z: 0 }, to: { x: 1, y: 0, z: 0 }, block: 'mod:stone' } } };
  const huge = structuredClone(start); huge.payload.id = 'x'.repeat(130573);
  assert.throws(() => rt.accept(huge), /bounded/);
  const near = rt.snapshot(); near.core.banned = ['x'.repeat(31000)]; rt.store.save(near);
  rt.accept(start);
  // Check normalized receipts against the pure reducer without external I/O.
  const projected = Object.create(HelperRuntime.prototype);
  projected.store = { save: v => v };
  projected.snapshot = () => ({ ...rt.snapshot(), outbox: [] });
  let s = projected.accept({ kind: 'mc.result', body: 'h', correlation_id: rt.snapshot().core.inFlight.action.correlation_id,
    payload: { status: 'done', code: 'arrived', evidence: { pos: { x: 0, y: 0, z: 0 } } } });
  projected.snapshot = () => ({ ...s, outbox: [] });
  s = projected.accept({ kind: 'mc.result', body: 'h', correlation_id: s.core.inFlight.action.correlation_id,
    payload: { status: 'done', code: 'broken', note: 'PRIVATE PLAYER', evidence: { changed: [{ pos: { x: 0, y: 0, z: 0 }, from: 'mod:stone', to: 'minecraft:air' }] } } });
  assert.equal(s.core.job.dug, true); assert.equal(s.core.inFlight.action.kind, 'mc.goto');
  assert.equal(JSON.stringify(s).includes('PRIVATE'), false);
  projected.snapshot = () => ({ ...s, outbox: [] });
  const failure = projected.accept({ kind: 'mc.result', body: 'h', correlation_id: s.core.inFlight.action.correlation_id,
    payload: { status: 'done', code: 'arrived', evidence: { changed: [null] } } });
  assert.equal(failure.core.job.status, 'stopped');
  assert.doesNotThrow(() => rt.store.save(failure));
  const full = rt.snapshot(); full.core.banned = ['x'.repeat(33000)]; full.outbox = []; rt.store.save(full);
  assert.throws(() => rt.accept(start), /admission capacity/);
});
test('drain excludes concurrent memory writes for the whole awaited delivery', async t => {
  const rt = new HelperRuntime(temp(t), 'h', {authorId:'p_owner'});
  rt.accept({ kind: 'job.start', body: 'h', payload: { id: 'j', kind: 'move-block', params: { from: { x: 0, y: 0, z: 0 }, to: { x: 1, y: 0, z: 0 }, block: 'minecraft:stone' } } });
  let release;
  const delivery = rt.drain(() => new Promise((resolve, reject) => { release = () => reject(new Error('paused')); }));
  assert.throws(() => rt.rememberPreference('reply-style', 'brief'), /in progress/);
  assert.throws(() => rt.rememberPlace('storage', { x: 1, y: 2, z: 3 }), /in progress/);
  await assert.rejects(rt.drain(() => {}), /in progress/);
  release(); await assert.rejects(delivery, /paused/);
  assert.doesNotThrow(() => rt.rememberPreference('reply-style', 'brief'));
});
test('SIGKILL within cleanup, generation writes, fsync and pointer publication selects old or complete new snapshot', t => {
  const dir = temp(t), rt = new HelperRuntime(dir, 'commit-helper', {authorId:'p_owner'});
  rt.rememberPlace('storage', { x: 4, y: 64, z: 1 });
  rt.rememberPreference('reply-style', 'normal');
  const old = rt.snapshot();
  const commitWorker = fileURLToPath(new URL('../test-support/memory-commit-worker.js', import.meta.url));
  const invoke = (root, kill) => spawnSync(process.execPath, [commitWorker, root, String(kill)], { encoding: 'utf8', timeout: 15000 });
  const baselineDir = temp(t); fs.cpSync(dir, baselineDir, { recursive: true });
  const baseline = invoke(baselineDir, 0); assert.equal(baseline.status, 0, baseline.stderr);
  const count = Number(baseline.stdout); assert.ok(count >= 10);
  const updated = new HelperRuntime(baselineDir, 'commit-helper').snapshot();
  for (let boundary = 1; boundary <= count; boundary++) {
    const copy = temp(t); fs.cpSync(dir, copy, { recursive: true });
    assert.equal(invoke(copy, boundary).signal, 'SIGKILL', `commit operation ${boundary}`);
    const recovered = new HelperRuntime(copy, 'commit-helper', {authorId:'p_owner'});
    const observed = recovered.snapshot();
    assert.ok(JSON.stringify(observed) === JSON.stringify(old) || JSON.stringify(observed) === JSON.stringify(updated), `torn checkpoint at operation ${boundary}`);
    recovered.rememberPreference('reply-style', 'brief');
    assert.equal(recovered.snapshot().notes.at(-1).value, 'brief');
  }
  console.log(`atomic commit SIGKILL boundaries: ${count}`);
});
test('durable escalation uses recorded model port; missing recording preserves request across restart', async t => {
  const root = temp(t), recordings = temp(t), rt = new HelperRuntime(root, 'h');
  rt.accept({ kind: 'job.start', body: 'h', payload: { id: 'j', kind: 'move-block', params: { from: { x: 0, y: 0, z: 0 }, to: { x: 1, y: 0, z: 0 }, block: 'minecraft:stone' } } });
  const port = createModelPort({ backend: recordedBackend({ directory: recordings }) });
  const deliver = async a => {
    if (a.kind === 'llm.complete') return { ...await port.dispatch(a), body: a.body };
    return { kind: 'mc.result', body: a.body, correlation_id: a.correlation_id, payload: {
      status: a.kind === 'mc.goto' ? 'rejected' : 'done',
      code: a.kind === 'mc.stop' ? 'stopped' : a.kind === 'mc.reply' ? 'shown' : 'no_path',
      note: 'PRIVATE PLAYER TEXT', evidence: {},
    } };
  };
  await assert.rejects(rt.drain(deliver), /Missing model recording/);
  const pending = rt.snapshot();
  assert.equal(pending.outbox[0].kind, 'llm.complete');
  assert.equal(pending.core.stop, null);
  assert.equal(JSON.stringify(pending).includes('PRIVATE'), false);
  const request = pending.outbox[0].payload;
  fs.writeFileSync(path.join(recordings, `${recordingKey(request)}.json`), JSON.stringify({ version: 1, request, reply: { plan: [] } }));
  const resumed = new HelperRuntime(root, 'h');
  const final = await resumed.drain(deliver);
  assert.equal(final.core.job.status, 'needs-help');
  assert.equal(final.core.job.escalated, true);
  assert.equal(final.outbox.length, 0);
  assert.equal(final.core.banned.length, 1);
});
