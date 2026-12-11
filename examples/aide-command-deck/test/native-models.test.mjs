import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeModels } from '../native-models.mjs';

test('model settings select the next real port, persist all roles, and never expose credentials', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = { LLM_MODEL: 'first', CRAFTMAX_MODELS: 'first,second', OPENAI_API_KEY: 'private-credential' };
  const calls = [];
  const createPort = async ({ env }) => ({ dispatch: async message => {
    calls.push({ model: env.LLM_MODEL, message }); return env.LLM_MODEL;
  } });
  const models = await nativeModels({ env, directory, createPort });
  const message = { kind: 'llm.complete' };
  assert.equal(await models.dispatch(message), 'first');
  const selected = { fast: 'second', slow: 'second', face: 'first', factory: 'second' };
  await models.update(selected);
  assert.equal(await models.dispatch(message), 'second');
  const reopened = await nativeModels({ env, directory, createPort });
  assert.deepEqual(reopened.snapshot().selected, selected);
  assert.deepEqual(calls.map(c => c.model), ['first','second']);
  assert.ok(!JSON.stringify(models.snapshot()).includes('private-credential'));
  assert.equal(statSync(join(directory, 'models.json')).mode & 0o777, 0o600);
  await assert.rejects(models.update({ ...selected, slow: 'arbitrary-provider' }), /configured model/);
  await assert.rejects(models.update({ ...selected, endpoint: 'https://foreign.invalid' }), /configured model/);
  assert.deepEqual(models.snapshot().selected, selected);
});
