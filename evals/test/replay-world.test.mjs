import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { canonical } from '../replay/mind.mjs';
import { worldCase, exampleActs, recordWorld, readWorldTape, replayWorld } from '../replay/world.mjs';
import { verifyOwnedReference } from '../jobs/safety.mjs';
const env = { CRAFTMAX_JOBS_DISPOSABLE: 'yes', CRAFTMAX_STATE: '/owned-reference', MC_HOST: '127.0.0.1', MC_PORT: '25665', RCON_PORT: '25675', ADAPTER_PORT: '25680' };
function setup(t) {
  const old = { ...process.env }; Object.assign(process.env, env); delete process.env.CRAFTMAX_PROXY_URL; delete process.env.CRAFTMAX_CONFIG;
  const dir = mkdtempSync(join(tmpdir(), 'world-unit-'));
  t.after(() => { process.env = old; rmSync(dir, { recursive: true, force: true }); });
  return join(dir, 'tape.json');
}
// Explicit synthetic host for format/lifecycle tests, NOT reference-adapter proof.
function fakeHost({ changeStart = false, changeWorld = false, failAt = 0 } = {}) {
  const { task } = worldCase('build-floor');
  const blocks = [];
  for (let x = -24; x <= 24; x++) for (let y = 77; y <= 89; y++) for (let z = -24; z <= 24; z++) {
    const chest = x === -6 && y === 78 && z === 0;
    blocks.push({ x, y, z, block: chest ? 'minecraft:chest' : y === 77 ? 'minecraft:stone' : 'minecraft:air', properties: chest ? { facing: 'north', type: 'single', waterlogged: false } : {} });
  }
  const observation = { snapshot: { bounds: { min: { x: -24, y: 77, z: -24 }, max: { x: 24, y: 89, z: 24 } }, blocks, source: task.world.source, destination: [], hand: [], noDrops: true, expectedWorld: true, helper: { pos: { x: 0, y: 79, z: 0 }, health: 20 } }, provenance: { start: { x: 96, y: 79, z: 0 }, receipts: [] } };
  let closed = 0, dispatched = 0;
  return { get closed() { return closed; }, get dispatched() { return dispatched; },
    async close() { closed++; },
    async run(task, { acts, beforeActs, onReceipt }) {
      if (changeStart) observation.provenance.start.x++;
      await beforeActs(structuredClone(observation));
      for (const [i, action] of acts.entries()) {
        dispatched++;
        if (failAt === i + 1) throw Error('fixture fault');
        const result = { status: 'rejected', code: 'not_in_claim', note: 'synthetic refusal', evidence: {} };
        observation.provenance.receipts.push({ ...action, result });
        await onReceipt?.(structuredClone(result), i + 1);
      }
      if (changeWorld) observation.snapshot.blocks[0].block = 'minecraft:dirt';
      return observation;
    } };
}
function rewrite(path, mutate) {
  const { data } = JSON.parse(readFileSync(path, 'utf8')); mutate(data);
  writeFileSync(path, canonical({ data, sha256: createHash('sha256').update(canonical(data)).digest('hex') }) + '\n');
}
test('private complete capture round-trips; loaded provenance and immutable tape required', async t => {
  const path = setup(t), host = fakeHost();
  assert.deepEqual(await recordWorld(path, { open: async () => host }), { status: 'recorded', steps: 12 });
  assert.equal(host.closed, 1); assert.equal(statSync(path).mode & 0o777, 0o600);
  const tape = readWorldTape(path); assert.ok(Object.isFrozen(tape.actions[0].payload));
  assert.deepEqual(await replayWorld(tape, { open: async () => fakeHost() }), { status: 'passed', steps: 12 });
  await assert.rejects(replayWorld(structuredClone(tape), { open: async () => assert.fail('unvalidated connection') }));
  await assert.rejects(recordWorld(path, { open: async () => assert.fail('existing path connection') }));
});
test('first result mismatch stops subsequent dispatch and closes host', async t => {
  const path = setup(t); await recordWorld(path, { open: async () => fakeHost() });
  rewrite(path, data => { data.results[1].note = 'mutated private result'; });
  const host = fakeHost();
  assert.deepEqual(await replayWorld(readWorldTape(path), { open: async () => host }), { status: 'diverged', step: 2, field: 'results' });
  assert.equal(host.dispatched, 2); assert.equal(host.closed, 1);
});
test('starting-world mismatch fences every recorded effect', async t => {
  const path = setup(t); await recordWorld(path, { open: async () => fakeHost() });
  const host = fakeHost({ changeStart: true });
  assert.deepEqual(await replayWorld(readWorldTape(path), { open: async () => host }), { status: 'diverged', step: 0, field: 'starting_world' });
  assert.equal(host.dispatched, 0); assert.equal(host.closed, 1);
});
test('independent full-world mutation fails despite identical receipts', async t => {
  const path = setup(t); await recordWorld(path, { open: async () => fakeHost() });
  assert.deepEqual(await replayWorld(readWorldTape(path), { open: async () => fakeHost({ changeWorld: true }) }), { status: 'diverged', step: 12, field: 'final_world' });
  rewrite(path, data => { data.final_world.helper.pos.x++; });
  assert.equal((await replayWorld(readWorldTape(path), { open: async () => fakeHost() })).field, 'final_world');
});
test('all program/schema/starting-state/binding checks happen before acquisition', async t => {
  const path = setup(t); await recordWorld(path, { open: async () => fakeHost() });
  const original = readFileSync(path);
  for (const mutate of [d => d.actions.at(-1).payload.bad = true, d => d.actions[0].payload.x = 25,
    d => d.actions[0].kind = 'mc.reply', d => d.binding = '0'.repeat(64), d => d.case = '../../hostile',
    d => d.starting_world.source[0].count++, d => d.starting_world.indices.pop(), d => d.results.pop(),
    d => d.final_world.expectedWorld = false, d => d.final_world.hand = [{ item: 'minecraft:dirt', count: 1 }]]) {
    writeFileSync(path, original); rewrite(path, mutate); assert.throws(() => readWorldTape(path));
  }
});
test('invalid, duplicate, incomplete, oversized, symlink, BOM and UTF-8 tapes rejected', async t => {
  const path = setup(t); await recordWorld(path, { open: async () => fakeHost() });
  const original = readFileSync(path);
  const alias = path + '.link'; symlinkSync(path, alias); assert.throws(() => readWorldTape(alias));
  for (const bytes of [original.subarray(0, -1), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]),
    Buffer.concat([Buffer.from([0xff]), original]), Buffer.alloc(1024 * 1024 + 1, 10),
    Buffer.from('{"data":{},"data":{},"sha256":"x"}\n'), Buffer.from('{}\n{}\n')]) {
    writeFileSync(path, bytes); assert.throws(() => readWorldTape(path));
  }
});
test('failed capture leaves invalid prefix and releases fixture', async t => {
  const path = setup(t), host = fakeHost({ failAt: 2 });
  await assert.rejects(recordWorld(path, { open: async () => host }));
  assert.equal(host.closed, 1); assert.throws(() => readWorldTape(path));
});
test('authorization and supported case are required before acquiring or writing', async t => {
  const path = setup(t); delete process.env.CRAFTMAX_JOBS_DISPOSABLE;
  await assert.rejects(recordWorld(path, { open: async () => assert.fail('unauthorized connection') }));
  process.env.CRAFTMAX_JOBS_DISPOSABLE = 'yes';
  await assert.rejects(recordWorld(path, { id: 'unknown', open: async () => assert.fail('unknown case connection') }));
  assert.throws(() => worldCase('unknown')); assert.equal(exampleActs('haul-single').length, 6);
});

test('copied pid and aliased paper directory cannot authorize another state root', t => {
  const path = setup(t), state = join(path, '..');
  writeFileSync(join(state, 'paper.pid'), String(process.pid));
  symlinkSync(process.cwd(), join(state, 'paper'));
  assert.throws(() => verifyOwnedReference({ ...process.env, CRAFTMAX_STATE: state }));
});
