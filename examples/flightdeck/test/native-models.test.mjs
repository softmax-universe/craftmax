import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sanitize } from '../diagnostic-sanitize.mjs';
import { nativeModels, MODEL_ROLES } from '../native-models.mjs';
import { nativeSidecarHTML } from '../ui.mjs';
import { harness, fixture, walk } from './ui-harness.mjs';
import { nativeModelPortFromConfig } from '../native-model-port.mjs';

test('Settings shows and saves only active roles, ignoring deprecated Face configuration', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const selected = { fast: 'quick', slow: 'planner', factory: 'planner' };
  const file = join(directory, 'models.json');
  writeFileSync(file, JSON.stringify({ ...selected, face: 'retired-model' }));
  const models = await nativeModels({ directory,
    env: { LLM_MODEL: 'planner', FAST_LLM_MODEL: 'quick', CRAFTMAX_MODELS: 'quick,planner', CRAFTMAX_FACE_MODEL: 'retired-model' },
    createPort: async ({env}) => ({ dispatch: async () => env.LLM_MODEL }) });
  assert.deepEqual(MODEL_ROLES, ['fast', 'slow', 'factory']);
  assert.deepEqual(models.snapshot().selected, selected);
  assert.deepEqual(models.snapshot().active, MODEL_ROLES);
  assert.doesNotMatch(models.snapshot().note, /Face|reserved/);
  assert.equal(await models.dispatch({payload:{purpose:'native-face'}}), 'quick');
  // Old clients can still send Face, even if its model is no longer configured.
  await models.update({ ...selected, face: 'retired-model' });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), selected);
  const boot = fixture();
  boot.status.models = { ...models.snapshot(), selected: { ...selected, face: 'retired-model' } };
  let submitted;
  const h = harness({ page: nativeSidecarHTML, boot, fetcher: ({path, body}) => {
    assert.equal(path, '/api/models'); submitted = body;
    return {ok:true, text:async () => JSON.stringify(models.snapshot())};
  } });
  assert.deepEqual(walk(h.$('model-pickers')).filter(n => n.tagName === 'SELECT').map(n => n.name), MODEL_ROLES);
  assert.equal(h.$('model-face'), undefined);
  await h.$('native-model-settings').fire('submit');
  assert.deepEqual(submitted, selected);
});

for (const router of [false, true]) {
  test(`ultra-fast routing is request-scoped with shared ${router ? 'OpenRouter' : 'OpenAI'} model ports`, async t => {
    const directory = mkdtempSync(join(tmpdir(), 'priority-models-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const calls = [], model = router ? 'openai/gpt-6.2-sol' : 'gpt-5.4';
    const env = { CRAFTMAX_ULTRA_FAST: '1', CRAFTMAX_MODELS: model, LLM_MODEL: model,
      ...(router ? { OPENROUTER_API_KEY: 'router-fixture' } : { OPENAI_API_KEY: 'openai-fixture' }) };
    const models = await nativeModels({ env, directory, usageLogger: { record() {} },
      createPort: options => nativeModelPortFromConfig({ ...options, fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body));
        return new Response('data: {"choices":[{"index":0,"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } });
      } }) });
    for (const purpose of ['native-minecraft-plan', 'native-fast-concierge', 'native-face', 'native-factory-draft', 'native-minecraft-plan']) {
      const reply = await models.dispatch({ kind: 'llm.complete', correlation_id: purpose,
        payload: { purpose, prompt: 'JSON', schema: { type: 'object', properties: {}, additionalProperties: false } } });
      assert.deepEqual(reply.payload, { reply: {} });
      const body = calls.at(-1), quick = ['native-fast-concierge', 'native-face'].includes(purpose);
      assert.equal(body.model, model);
      assert.equal(body.provider?.sort, router && quick ? 'latency' : undefined);
      assert.equal(body.service_tier, !router && quick ? 'priority' : undefined);
      assert.equal(body.reasoning?.enabled, router && quick ? false : undefined);
      assert.equal(body.reasoning_effort, purpose === 'native-minecraft-plan' ? 'low' : !router && quick ? 'none' : undefined);
    }
    assert.equal(calls.length, 5);
  });
}

test('model settings select the next real port, persist all roles, and never expose credentials', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = { LLM_MODEL: 'first', CRAFTMAX_MODELS: 'first,second', OPENAI_API_KEY: 'private-credential' };
  const calls = [];
  const createPort = async ({ env }) => ({ dispatch: async message => {
    calls.push({ model: env.LLM_MODEL, message }); return env.LLM_MODEL;
  } });
  const models = await nativeModels({ env, directory, createPort });
  assert.deepEqual(sanitize(models.snapshot()), models.snapshot());
  const message = { kind: 'llm.complete' };
  assert.equal(await models.dispatch(message), 'first');
  const selected = { fast: 'second', slow: 'second', factory: 'second' };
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

test('unsafe identifiers are refused before creating a port or changing persisted selections', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'models.json');
  const env = { LLM_MODEL: 'valid/model', OPENAI_API_KEY: 'opaque-fixture-value' };
  let ports = 0;
  const open = overrides => nativeModels({ env: { ...env, ...overrides }, directory,
    createPort: async () => { ports++; return {}; } });
  const models = await open();
  const selected = models.snapshot().selected;
  await models.update(selected);
  const persisted = readFileSync(file, 'utf8');
  for (const invalid of ['vendor/sk-fixture', 'vendor/opaque-fixture-value', 'model\ud800', 'model\u007f', '\tmodel']) {
    await assert.rejects(open({ CRAFTMAX_MODELS: 'valid/model,' + invalid }), /model identifier|credentials/);
    await assert.rejects(open({ CRAFTMAX_FAST_MODEL: invalid }), /model identifier|credentials/);
    await assert.rejects(models.update({ ...selected, slow: invalid }), /model identifier|credentials/);
    assert.equal(readFileSync(file, 'utf8'), persisted);
    writeFileSync(file, JSON.stringify({ ...selected, slow: invalid }));
    await assert.rejects(open(), /model identifier|credentials/);
    writeFileSync(file, persisted);
  }
  assert.equal(ports, 1);
  assert.deepEqual((await open()).snapshot(), models.snapshot());
});

test('live models require a configured Slow identifier while injected ports can use the placeholder', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = { OPENAI_API_KEY: 'fixture-key' }, calls = [];
  const createPort = async ({ env }) => { calls.push(env.LLM_MODEL); return {}; };
  assert.equal((await nativeModels({ env, directory, createPort })).snapshot().selected.slow, 'gpt-5.4');
  calls.length = 0;
  await assert.rejects(nativeModels({ env: { ...env, LLM_MODEL: 'host configured' }, directory, createPort }), /real model identifier/);
  assert.deepEqual(calls, []);
  const live = await nativeModels({ env: { ...env, CRAFTMAX_SLOW_MODEL: 'real-slow' }, directory, createPort });
  assert.equal(live.snapshot().selected.slow, 'real-slow');
  assert.deepEqual(calls, ['real-slow']);
  const injected = await nativeModels({ env: {}, directory, modelPort: { dispatch() {} } });
  assert.equal(injected.snapshot().selected.slow, 'host configured');
});

test('retired built-in GPT-4 selections migrate without preventing startup', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'models.json'), JSON.stringify({fast:'gpt-4.1-mini',face:'gpt-4.1-mini',slow:'gpt-4.1',factory:'gpt-4.1'}));
  const models = await nativeModels({env:{OPENAI_API_KEY:'fixture-key'}, directory, createPort:async()=>({})});
  assert.deepEqual(models.snapshot().selected, {fast:'gpt-5.4-mini',slow:'gpt-5.4',factory:'gpt-5.4'});
});

test('default catalog exposes OpenAI and OpenRouter models by provider key, routing each to its own provider', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const seen = [];
  const createPort = async ({ env }) => ({ dispatch: async () => { seen.push({ model: env.LLM_MODEL, base: env.OPENAI_BASE_URL, key: env.OPENAI_API_KEY }); } });
  const both = await nativeModels({ env: { LLM_MODEL: 'gpt-5.4', OPENAI_API_KEY: 'openai-fixture', OPENROUTER_API_KEY: 'router-fixture' }, directory, createPort });
  const choices = both.snapshot().choices;
  for (const model of ['gpt-5.4', 'gpt-5.4-nano', 'gpt-5.4-mini', 'openai/gpt-6.2-sol', 'openai/gpt-6.3-astra', 'openai/gpt-6-luna', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku-5.5', 'google/gemini-3.8-flash', 'google/gemini-4-neon']) assert.ok(choices.includes(model), model);
  assert.equal(new Set(choices).size, choices.length);
  assert.ok(!choices.includes('gpt-6.3-astra'));
  await both.update({ ...both.snapshot().selected, slow: 'openai/gpt-6.3-astra' });
  await both.dispatch({});
  assert.deepEqual(seen.at(-1), { model: 'openai/gpt-6.3-astra', base: 'https://openrouter.ai/api/v1', key: 'router-fixture' });
  const selected = { fast: 'gpt-5.4-nano', slow: 'anthropic/claude-sonnet-5.5', face: 'gpt-5.4-mini', factory: 'gpt-5.4' };
  await both.update(selected);
  await both.dispatch({});
  assert.deepEqual(seen.at(-1), { model: 'anthropic/claude-sonnet-5.5', base: 'https://openrouter.ai/api/v1', key: 'router-fixture' });
  await both.update({ ...selected, slow: 'gpt-5.4-mini' }); await both.dispatch({});
  assert.deepEqual(seen.at(-1), { model: 'gpt-5.4-mini', base: undefined, key: 'openai-fixture' });
  assert.ok(!JSON.stringify(both.snapshot()).includes('fixture'));
  // Only OpenAI key: no OpenRouter choices. Explicit CRAFTMAX_MODELS still wins.
  const dir2 = mkdtempSync(join(tmpdir(), 'deck-models-')); t.after(() => rmSync(dir2, { recursive: true, force: true }));
  const only = await nativeModels({ env: { LLM_MODEL: 'gpt-5.4', OPENAI_API_KEY: 'openai-fixture' }, directory: dir2, createPort });
  assert.deepEqual(only.snapshot().choices, ['gpt-5.4', 'gpt-5.4-nano', 'gpt-5.4-mini']);
  // OpenRouter-only: Slow defaults to the frontier model, and LLM_MODEL still overrides it.
  const dir4 = mkdtempSync(join(tmpdir(), 'deck-models-')); t.after(() => rmSync(dir4, { recursive: true, force: true }));
  const router = await nativeModels({ env: { OPENROUTER_API_KEY: 'router-fixture' }, directory: dir4, createPort });
  assert.equal(router.snapshot().selected.slow, 'openai/gpt-6.2-sol');
  assert.ok(router.snapshot().choices.includes('google/gemini-4-neon'));
  const dir5 = mkdtempSync(join(tmpdir(), 'deck-models-')); t.after(() => rmSync(dir5, { recursive: true, force: true }));
  const overridden = await nativeModels({ env: { OPENROUTER_API_KEY: 'router-fixture', LLM_MODEL: 'google/gemini-3.8-flash' }, directory: dir5, createPort });
  assert.equal(overridden.snapshot().selected.slow, 'google/gemini-3.8-flash');
  const dir3 = mkdtempSync(join(tmpdir(), 'deck-models-')); t.after(() => rmSync(dir3, { recursive: true, force: true }));
  const pinned = await nativeModels({ env: { LLM_MODEL: 'x', CRAFTMAX_MODELS: 'x', OPENAI_API_KEY: 'openai-fixture' }, directory: dir3, createPort });
  assert.deepEqual(pinned.snapshot().choices, ['x']);
});
test('retired persisted defaults migrate before startup',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'migration-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  writeFileSync(join(directory,'models.json'),JSON.stringify({fast:'gpt-4.1-mini',slow:'gpt-4.1',face:'o4-mini',factory:'gpt-4.1'}));
  const models=await nativeModels({env:{OPENAI_API_KEY:'fixture'},directory,createPort:async()=>({})});
  assert.equal(models.snapshot().selected.fast,'gpt-5.4-mini');assert.equal(models.snapshot().selected.slow,'gpt-5.4');
});

test('frontier defaults separate intelligence and latency without legacy models',async t=>{
  for(const router of [false,true]) {
    const directory=mkdtempSync(join(tmpdir(),'frontier-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
    const env=router?{OPENROUTER_API_KEY:'fixture'}:{OPENAI_API_KEY:'fixture'};
    const models=await nativeModels({env,directory,createPort:async()=>({})});
    const snapshot=models.snapshot();
    assert.deepEqual(snapshot.selected,{slow:router?'openai/gpt-6.2-sol':'gpt-5.4',factory:router?'openai/gpt-6.2-sol':'gpt-5.4',
      fast:router?'anthropic/claude-haiku-5.5':'gpt-5.4-mini'});
    assert.ok(snapshot.choices.every(m=>!/gpt-4|o4-mini/.test(m)));
  }
});
test('retired OpenRouter settings migrate and pinned Factory retains global fallback',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'retired-models-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const env={OPENROUTER_API_KEY:'router-fixture'};
  writeFileSync(join(directory,'models.json'),JSON.stringify({fast:'google/gemini-4-argon',slow:'openai/gpt-6.1-sol',face:'google/gemini-4-argon',factory:'openai/gpt-6.1-sol'}));
  const models=await nativeModels({env,directory,createPort:async()=>({})});
  assert.equal(models.snapshot().selected.slow,'openai/gpt-6.2-sol');
  assert.equal(models.snapshot().selected.fast,'anthropic/claude-haiku-5.5');
  rmSync(join(directory,'models.json'));
  const pinned=await nativeModels({env:{LLM_MODEL:'pinned',CRAFTMAX_SLOW_MODEL:'slow',CRAFTMAX_MODELS:'pinned,slow'},directory,createPort:async()=>({})});
  assert.equal(pinned.snapshot().selected.factory,'pinned');
});

test('timeline rollups route to Fast and extract preferences only at L1', async t => {
  const { timelineSummarizer } = await import('../native-models.mjs');
  const directory = mkdtempSync(join(tmpdir(), 'timeline-model-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const calls = [], preferences = [];
  const models = await nativeModels({ directory,
    env: { LLM_MODEL: 'slow', FAST_LLM_MODEL: 'anthropic/claude-haiku-5.5', CRAFTMAX_MODELS: 'slow,anthropic/claude-haiku-5.5' },
    createPort: async ({env}) => ({dispatch: async message => {
      calls.push({model:env.LLM_MODEL,message});
      return {kind:'llm.reply',payload:{reply:{summary:'Observed episode',preferences:['Likes oak']}}};
    }}) });
  const summarize = timelineSummarizer(models, {onPreferences: rows => preferences.push(...rows)});
  for (const level of [1,2]) assert.equal(await summarize({level,items:[['e1','Owner prefers oak']]}), 'Observed episode');
  assert.deepEqual(calls.map(c=>c.model), ['anthropic/claude-haiku-5.5','anthropic/claude-haiku-5.5']);
  assert.deepEqual(preferences,['Likes oak']);
  assert.equal(calls[0].message.payload.purpose,'native-timeline-summary');
});
