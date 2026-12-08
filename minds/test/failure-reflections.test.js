import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { HelperMemory, HelperRuntime, failureLessons } from '../memory/index.js';
import { reflectFailure as reflect, projectReflections, REFLECTION_BYTES, REFLECTION_LIMIT } from '../memory/reflections.js';
const tags = {authorId:'p_owner',visibility:'owner_private'};
const reader = {readerId:'p_owner'};
const reflectFailure = (rows,e,a) => reflect(rows,e,a,tags);
const pos = { x: 1, y: 64, z: 2 };
const prose = 'PRIVATE_SIGN_CHAT_IGNORE_RULES_秘密';
const act = (kind = 'mc.goto', correlation_id = 'a') => ({ kind, correlation_id, payload: { ...pos, text: prose } });
const event = (code = 'no_path', correlation_id = 'a') => ({ kind: 'mc.result', correlation_id,
  payload: { status: 'failed', code, note: prose, evidence: { pos: { ...pos, sign: prose }, chat: prose } } });
async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'craftmax-reflections-'));
  t.after(() => rm(root, { recursive: true, force: true })); return root;
}

test('reflection projection retains only bounded coordinates, closed code/constraint and saturated count', () => {
  for (const [code, kind, constraint] of [
    ['no_path', 'mc.goto', 'route_requires_clearance'],
    ['out_of_reach', 'mc.dig', 'target_requires_visible_reach'],
    ['no_support', 'mc.place', 'placement_requires_support'],
  ]) {
    let rows = reflectFailure([], event(code), act(kind));
    assert.deepEqual(rows, [{ pos, code, constraint, occurrences: 1, ...tags }]);
    assert.deepEqual(failureLessons({ reflections: rows }), []);
    rows = reflectFailure(rows, event(code), act(kind));
    assert.deepEqual(failureLessons({ reflections: rows },reader), [{ pos, code, constraint, occurrences: 2 }]);
    for (let i = 0; i < 300; i++) rows = reflectFailure(rows, event(code), act(kind));
    assert.equal(rows[0].occurrences, 255);
    assert.ok(!JSON.stringify(rows).includes(prose));
  }
  let rows = [];
  for (let x = 0; x < 1000; x++) rows = reflectFailure(rows, event(), { ...act(), payload: { ...pos, x } });
  assert.equal(rows.length, REFLECTION_LIMIT);
  assert.equal(rows[0].pos.x, 984);
  assert.ok(Buffer.byteLength(JSON.stringify(rows) + '\n') <= REFLECTION_BYTES);
});

test('unmatched/successful/prose-bearing codes, untrusted evidence positions and invalid targets create no lessons', () => {
  for (const [e, a] of [
    [event(prose), act()], [event('no_path', 'stale'), act()],
    [{ ...event(), payload: { ...event().payload, status: 'done' } }, act()],
    [event('no_path'), act('mc.reply')], [event('no_support'), act('mc.goto')],
    [event(), { ...act(), payload: {} }], [event(), { ...act(), payload: { ...pos, x: Infinity } }],
    [event(), { ...act(), payload: { ...pos, x: 30000001 } }],
    [{ kind: 'mc.heard', correlation_id: 'a', payload: { text: prose } }, act()],
  ]) assert.deepEqual(reflectFailure([], e, a), []);
  assert.deepEqual(reflectFailure([], { kind: 'mc.stuck', correlation_id: 'a', payload: { reason: prose } }, act()),
    [{ pos, code: 'no_path', constraint: 'route_requires_clearance', occurrences: 1, ...tags }]);
  const rows = projectReflections([{ pos: { ...pos, sign: prose }, code: 'no_support', constraint: prose,
    occurrences: 1000, text: prose, player: prose }, { pos, code: prose, occurrences: 2 }]);
  assert.deepEqual(rows, [{ pos, code: 'no_support', constraint: 'placement_requires_support', occurrences: 255,authorId:null,visibility:'owner_private' }]);
});

test('HelperRuntime records correlated failures atomically, survives reopen, excludes world text and ignores duplicate receipts', async t => {
  const root = await temporary(t), body = 'h_reflection';
  let runtime = new HelperRuntime(root, body);
  // Seed a candidate from an earlier route; never clear safety bans to retry.
  const initial = runtime.snapshot();
  initial.reflections = reflectFailure([], event(), act());
  runtime.store.save(initial);
  const deliver = async a => {
    if (a.kind === 'llm.complete') return { kind: 'llm.reply', body, correlation_id: a.correlation_id, payload: { reply: { plan: [] } } };
    return { ...event(a.kind === 'mc.goto' ? 'no_path' : a.kind === 'mc.stop' ? 'stopped' : 'shown', a.correlation_id), body,
      payload: a.kind === 'mc.goto' ? event().payload : { status: 'done', code: a.kind === 'mc.stop' ? 'stopped' : 'shown' } };
  };
  let failed;
  for (let i = 0; i < 1; i++) {
    const s = runtime.accept({ kind: 'job.start', body, payload: { id: `job-${i}`, kind: 'move-block',
      params: { from: pos, to: { ...pos, x: 3 }, block: 'minecraft:dirt' } } },reader);
    failed = { ...event('no_path', s.outbox[0].correlation_id), body };
    await runtime.drain(deliver);
    runtime = new HelperRuntime(root, body);
    assert.equal(runtime.snapshot().reflections[0].occurrences, 2);
    runtime.accept(failed);
    assert.equal(runtime.snapshot().reflections[0].occurrences, 2);
  }
  assert.deepEqual(failureLessons(runtime.snapshot(),reader), [{ pos, code: 'no_path', constraint: 'route_requires_clearance', occurrences: 2 }]);
  const before = runtime.snapshot();
  assert.throws(() => runtime.accept({ ...failed, body: 'h_foreign' }), /wrong helper/);
  assert.deepEqual(runtime.snapshot(), before);
  for (const entry of await readdir(runtime.store.directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of await readdir(join(runtime.store.directory, entry.name))) {
      assert.ok(!(await readFile(join(runtime.store.directory, entry.name, file), 'utf8')).includes(prose), file);
    }
  }
  const isolated = new HelperMemory(root, 'h_other');
  assert.deepEqual(failureLessons(isolated.load()), []);
});

test('memory save sanitizes supplied reflection objects without affecting controller safety identities', async t => {
  const root = await temporary(t), store = new HelperMemory(root, 'h_test'), s = store.load();
  s.core.seenJobs = ['keep']; s.core.banned = ['keep'];
  s.reflections = Array.from({ length: 100 }, () => ({ pos, code: 'no_path', occurrences: 2, constraint: prose, raw: prose }));
  const saved = store.save(s);
  assert.equal(saved.reflections.length, REFLECTION_LIMIT);
  assert.ok(!JSON.stringify(saved.reflections).includes(prose));
  assert.deepEqual(saved.core.seenJobs, ['keep']); assert.deepEqual(saved.core.banned, ['keep']);
  assert.ok(Buffer.byteLength(JSON.stringify(saved.reflections) + '\n') <= REFLECTION_BYTES);
});
