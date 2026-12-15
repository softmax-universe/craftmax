import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { MindTape, readTape, replayMind } from '../replay/mind.mjs';
import { probeFork } from '../replay/fork-probe.mjs';
import { initialMemory } from '../../minds/core/index.js';
import { body, start } from '../../minds/test-support/core-harness.js';

const diamond = 'minecraft:diamond';
const gem = () => start('gem-1', {
  params: { from: { x: 1, y: 64, z: 1 }, to: { x: 4, y: 64, z: 1 }, block: diamond },
});
const held = () => ({ ...initialMemory(body), inventory: [{ item: diamond, count: 1 }] });

function sealed(t, { events = [start()], memory = initialMemory(body) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fork-probe-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private.jsonl');
  const tape = new MindTape(path, { body, initialMemory: memory });
  for (const event of events) tape.advance(event);
  tape.finish();
  return { path, loaded: readTape(path) };
}

test('positive fork: candidate-only chosen act; untouched control lacks the result', t => {
  const { loaded } = sealed(t);
  const r = probeFork({
    tape: loaded, body, at: 0, acts: [gem()], target: { path: ['seenJobs'], equals: ['gem-1'] },
  });
  assert.deepEqual(r, { status: 'isolated', at: 0, isolated: true, steps: 1 });
  assert.deepEqual(replayMind(loaded, { body }), { status: 'passed', steps: 1 });
});

test('fails if the untouched control already has the target item', t => {
  const { loaded } = sealed(t, { memory: held() });
  const r = probeFork({
    tape: loaded, body, at: 0, acts: [], target: { path: ['inventory'], item: diamond },
  });
  assert.equal(r.status, 'contaminated');
  assert.equal(r.isolated, false);
});

test('shared-state mutant is rejected before candidate acts can poison control', t => {
  const { loaded } = sealed(t);
  const shared = structuredClone(loaded.header.initial_memory);
  const r = probeFork({
    tape: loaded, body, at: 0, acts: [gem()], target: { path: ['seenJobs'], equals: ['gem-1'] },
    isolate: () => ({ control: shared, candidate: shared }),
  });
  assert.equal(r.status, 'shared-state');
  assert.equal(r.isolated, false);
});

test('nested shared mutable refs and missing observations fail closed', t => {
  const { loaded } = sealed(t);
  const inner = { body };
  const r = probeFork({
    tape: loaded, body, at: 0, acts: [gem()], target: { path: ['seenJobs'], equals: ['gem-1'] },
    isolate: () => ({ control: { body, inner }, candidate: { body, inner } }),
  });
  assert.equal(r.status, 'shared-state');
  const missing = probeFork({
    tape: loaded, body, at: 0, acts: [gem()], target: { path: ['seenJobs'], equals: ['gem-1'] },
    isolate: () => ({ control: null, candidate: { body } }),
  });
  assert.equal(missing.status, 'missing-observation');
});

test('branch identity mismatch and world-receipt acts are rejected', t => {
  const { loaded } = sealed(t);
  const mismatch = probeFork({
    tape: loaded, body, at: 0, acts: [gem()], target: { path: ['seenJobs'], equals: ['gem-1'] },
    isolate: memory => ({ control: { ...memory, body: 'other' }, candidate: structuredClone(memory) }),
  });
  assert.equal(mismatch.status, 'identity-mismatch');
  assert.throws(() => probeFork({
    tape: loaded, body, at: 0, target: { path: ['seenJobs'], equals: ['gem-1'] },
    acts: [{ kind: 'mc.result', body, payload: { status: 'done', code: 'placed', note: '', evidence: {} } }],
  }), /receipts/);
});

test('canonical tape replay still matches; CLI stays offline and silent on secrets', t => {
  const { path, loaded } = sealed(t);
  assert.deepEqual(replayMind(loaded, { body }), { status: 'passed', steps: 1 });
  const cli = fileURLToPath(new URL('../replay/fork-probe.mjs', import.meta.url));
  const run = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const ok = run([path, '--body', body, '--at', '0', '--path', 'inventory', '--item', diamond]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { status: 'missing-observation', at: 0, isolated: false, steps: 0 });
  writeFileSync(path, 'secret malformed input');
  const invalid = run([path, '--body', body, '--at', '0', '--path', 'inventory', '--item', diamond]);
  assert.equal(invalid.status, 2);
  assert.equal(invalid.stdout, '');
  assert.ok(!invalid.stderr.includes(path) && !invalid.stderr.includes('secret'));
  assert.throws(() => probeFork({ tape: { header: { body }, steps: [] }, body, at: 0, acts: [], target: { path: ['inventory'], item: diamond } }), /validation/);
});
