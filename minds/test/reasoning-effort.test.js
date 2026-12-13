import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createModelPort, modelPortFromConfig, recordedBackend, recordingKey } from '../model-port/index.js';
const schema = { type: 'object', additionalProperties: false };
const action = (purpose, reasoningEffort) => ({ kind: 'llm.complete', correlation_id: 'test',
  payload: { purpose, prompt: 'Checked input', schema, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) } });

test('live model-port routes routine replies, planning/repair and program/skill synthesis budgets', async () => {
  const seen = [];
  const port = await modelPortFromConfig({ env: {}, config: { backend: 'live' }, adapter: { complete: r => { seen.push(r); return {}; } } });
  for (const [purpose, expected] of [
    ['owner-how-to', 'none'], ['owner-status', 'none'], ['villager-line', 'none'], ['village-conversation', 'none'],
    ['instruction-grounding', 'medium'], ['move-block-replan', 'medium'], ['program-owner-grounding', 'medium'],
    ['native-minecraft-plan', 'low'], ['arc-program', 'high'], ['program-repair', 'high'], ['skill-synthesis', 'high'], ['unknown', undefined],
  ]) {
    assert.deepEqual((await port.dispatch(action(purpose))).payload, { reply: {} });
    assert.equal(seen.at(-1).reasoningEffort, expected);
    assert.equal(Object.hasOwn(seen.at(-1), 'reasoningEffort'), expected !== undefined);
  }
  await port.dispatch(action('skill-synthesis', 'medium'));
  assert.equal(seen.at(-1).reasoningEffort, 'medium', 'explicit hint overrides live purpose default');
});

test('optional hints are validated before backend use, snapshotted and forwarded in scripted mode', async () => {
  let seen;
  const port = createModelPort({ backend: { complete: r => { seen = r; return {}; } } });
  const a = action('arc-program', 'high');
  const result = port.dispatch(a); a.payload.reasoningEffort = 'none';
  assert.deepEqual((await result).payload, { reply: {} });
  assert.equal(seen.reasoningEffort, 'high');
  assert.deepEqual((await port.dispatch(action('test', 'low'))).payload, { reply: {} });
  assert.equal(seen.reasoningEffort, 'low');
  for (const invalid of [null, '', 'minimal', 'HIGH', 1, {}, ['high']]) {
    const before = seen;
    await assert.rejects(port.dispatch(action('test', invalid)), /Invalid reasoningEffort/);
    assert.equal(seen, before);
  }
  await port.dispatch(action('owner-how-to'));
  assert.equal(Object.hasOwn(seen, 'reasoningEffort'), false, 'legacy scripted/replay requests are unchanged');
});

test('recording identity separates hints and live inferred hints replay exactly with explicit budget', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'craftmax-effort-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const keys = [undefined, 'none', 'medium', 'high'].map(h => recordingKey(action('arc-program', h).payload));
  assert.equal(new Set(keys).size, 4);
  const port = await modelPortFromConfig({ env: {}, config: { backend: 'live', record: true, recordings: directory },
    adapter: { complete: () => ({}) } });
  const expected = await port.dispatch(action('arc-program'));
  const files = await readdir(directory);
  assert.equal(files.length, 1);
  const recording = JSON.parse(await readFile(join(directory, files[0]), 'utf8'));
  assert.equal(recording.request.reasoningEffort, 'high');
  assert.equal(files[0], `${recordingKey(recording.request)}.json`);
  const replay = createModelPort({ backend: recordedBackend({ directory }) });
  assert.deepEqual(await replay.dispatch(action('arc-program', 'high')), expected);
  await assert.rejects(replay.dispatch(action('arc-program', 'medium')), /Missing model recording/);
  await assert.rejects(replay.dispatch(action('arc-program')), /Missing model recording/);
  const routedReplay = await modelPortFromConfig({ env: {}, config: { recordings: directory, routeReasoning: true } });
  assert.deepEqual(await routedReplay.dispatch(action('arc-program')), expected);
  await assert.rejects(modelPortFromConfig({ env: {}, config: { routeReasoning: 'yes' } }), /routeReasoning must be a boolean/);
});
