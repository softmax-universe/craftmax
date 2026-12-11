import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FixtureAide, config } from './fixture.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { runPolicy, atomicJSON } from '../policy.mjs';

async function interrupted(t) {
  const dir = await mkdtemp(join(tmpdir(), 'crash-evidence-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'saved.json');
  const task = { id: 'interrupted', skill: 'go-to', params: { player: 'p_owner' } };
  const io = new FixtureAide();
  // Leave the actual durable pre-dispatch checkpoint behind while the original
  // process is suspended inside IO. No caught receipt exception creates evidence.
  io.act = () => new Promise(() => {});
  let savedIntent;
  const ready = new Promise(resolve => { savedIntent = resolve; });
  const original = new MinecraftRunner({ io, config, task, save: async state => {
    await atomicJSON(file, state);
    if (state.status === 'in_flight') savedIntent();
  } });
  void original.tick();
  await ready;
  const snapshot = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(snapshot.status, 'in_flight');
  assert.equal(snapshot.evidence, undefined);
  return { dir, file, task, snapshot };
}

test('restored pre-dispatch checkpoint persists unknown task evidence without IO or replay', async t => {
  const { file, task, snapshot } = await interrupted(t);
  const io = new FixtureAide();
  const restored = new MinecraftRunner({ io, config, task, snapshot, save: state => atomicJSON(file, state) });
  assert.equal(restored.result().evidence.outcome, 'unknown');
  for (let i = 0; i < 2; i++) {
    const result = await restored.tick();
    assert.equal(result.unknown, true);
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(saved.status, 'outcome_unknown');
    assert.deepEqual(saved.evidence, { task: task.id, skill: task.skill, outcome: 'unknown', reason: 'interrupted action' });
    assert.deepEqual(saved.intent, snapshot.intent);
    assert.deepEqual(saved.mem, snapshot.mem);
  }
  assert.deepEqual(io.calls, []);
});

test('policy refuses interrupted current task after durably recording unknown evidence', async t => {
  const { dir, task, snapshot } = await interrupted(t);
  const dataDir = join(dir, 'policy');
  await mkdir(join(dataDir, 'tasks'), { recursive: true });
  const file = join(dataDir, 'tasks', `${task.id}.json`);
  await atomicJSON(file, snapshot);
  await atomicJSON(join(dataDir, 'current.json'), { id: task.id });
  const io = new FixtureAide();
  for (let i = 0; i < 2; i++) {
    await assert.rejects(runPolicy({ io, config, dataDir, taskFile: join(dir, 'absent.json'), once: true }), /outcome unknown/);
    const saved = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(saved.status, 'outcome_unknown');
    assert.equal(saved.evidence.task, task.id);
    assert.equal(saved.evidence.skill, task.skill);
    assert.equal(saved.evidence.outcome, 'unknown');
    assert.deepEqual(saved.intent, snapshot.intent);
    assert.deepEqual(JSON.parse(await readFile(join(dataDir, 'current.json'), 'utf8')), { id: task.id });
  }
  assert.deepEqual(io.calls, []);
});
