// Offline provider-boundary tests; requires npm --prefix minds ci --ignore-scripts.
// Uses the production SSE/schema port with injected fetch, never a live model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NATIVE_DECISION_SCHEMA, nativeModelPortFromConfig } from '../native-product.mjs';

for (const role of ['Fast', 'Slow', 'Face', 'Factory']) {
  test(`host can independently select ${role} model without credential/prompt mixing`, async () => {
    const key = 'test-only-not-a-credential', calls = [], usage = [];
    const decision = { reply: `A ${role} model answer.`, action: null };
    const model = `selected-${role.toLowerCase()}-model`;
    const port = await nativeModelPortFromConfig({ env: {
      OPENAI_API_KEY: key, LLM_MODEL: model, OPENAI_BASE_URL: 'https://provider.invalid/v1/',
    }, usageLogger: { record: row => usage.push(row) }, fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const stream = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: JSON.stringify(decision) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
    } });
    const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: '1'.repeat(32),
      payload: { purpose: 'native-minecraft-plan', prompt: 'A real guest prompt goes here.', schema: NATIVE_DECISION_SCHEMA } });
    assert.deepEqual(reply.payload, { reply: decision });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://provider.invalid/v1/chat/completions');
    assert.equal(calls[0].options.headers.get('authorization'), `Bearer ${key}`);
    assert.equal(calls[0].options.redirect, 'error');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.model, model);
    assert.equal(body.stream, true);
    assert.deepEqual(body.response_format.json_schema.schema, {
      ...NATIVE_DECISION_SCHEMA, required: ['action', 'reply', 'thought'],
    });
    assert.equal(calls[0].options.body.includes(key), false);
    assert.equal(JSON.stringify(reply).includes(key), false);
    assert.equal(usage.length, 1);
    assert.equal(JSON.stringify(usage).includes(key), false);
  });
}

test('missing live configuration cannot silently select a recorded or canned model', async () => {
  await assert.rejects(nativeModelPortFromConfig({ env: {} }), /requires OPENAI_API_KEY and LLM_MODEL/);
});

test('provider error text is sanitized before becoming a guest model failure', async () => {
  const port = await nativeModelPortFromConfig({ env: { OPENAI_API_KEY: 'test-key', LLM_MODEL: 'test-model' },
    usageLogger: { record: () => {} }, fetchImpl: async () => { throw Error('private provider detail'); } });
  const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: '1'.repeat(32),
    payload: { purpose: 'native-minecraft-plan', prompt: 'Question', schema: NATIVE_DECISION_SCHEMA } });
  assert.equal(reply.payload.error.code, 'MODEL_FAILURE');
  assert.equal(JSON.stringify(reply).includes('private provider detail'), false);
});

test('decision validation accepts silent status and rejects non-text speech or detailed status payloads', async () => {
  let decision;
  const port = await nativeModelPortFromConfig({ env: { OPENAI_API_KEY: 'test-key', LLM_MODEL: 'test-model' },
    usageLogger: { record: () => {} }, fetchImpl: async () => {
      const choices = [{ index: 0, delta: { content: JSON.stringify(decision) }, finish_reason: 'stop' }];
      return new Response(`data: ${JSON.stringify({ choices })}\n\ndata: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' } });
    } });
  const dispatch = () => port.dispatch({ kind: 'llm.complete', correlation_id: '1'.repeat(32),
    payload: { purpose: 'native-minecraft-plan', prompt: 'Question', schema: NATIVE_DECISION_SCHEMA } });
  for (decision of [{ thought: 'Checking ground', action: null }, { thought: 'Checking ground', reply: null, action: null }]) {
    assert.deepEqual((await dispatch()).payload, { reply: decision });
  }
  for (decision of [{ reply: false, action: null }, { thought: 'a'.repeat(161), action: null }]) {
    assert.equal((await dispatch()).payload.error.code, 'SCHEMA_VIOLATION');
  }
});
