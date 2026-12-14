// Offline provider-boundary tests; requires npm --prefix minds ci --ignore-scripts.
// Uses the production SSE/schema port with injected fetch, never a live model.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMessage } from '../../../driver/src/schema.mjs';
import { NATIVE_DECISION_SCHEMA, nativeModelPortFromConfig } from '../native-product.mjs';

for (const role of ['Fast', 'Slow', 'Face', 'Factory']) {
  test(`host can independently select ${role} model without credential/prompt mixing`, async () => {
    const key = 'test-only-not-a-credential', calls = [], usage = [];
    const decision = { reply: `A ${role} model answer.`, action: null, disposition: 'done' };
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
      ...NATIVE_DECISION_SCHEMA, required: Object.keys(NATIVE_DECISION_SCHEMA.properties).sort(),
    });
    assert.equal(calls[0].options.body.includes(key), false);
    assert.equal(JSON.stringify(reply).includes(key), false);
    assert.equal(usage.length, 1);
    assert.equal(JSON.stringify(usage).includes(key), false);
  });
}

test('native Fast gpt-4.1-mini retries a 429 and sends only supported OpenAI parameters', async () => {
  let calls = 0; const rows = [];
  const port = await nativeModelPortFromConfig({env:{OPENAI_API_KEY:'test-only',LLM_MODEL:'gpt-4.1-mini'},
    usageLogger:{record:r=>rows.push(r)},fetchImpl:async(_url,options)=>{
      const body=JSON.parse(options.body);
      assert.equal('reasoning_effort' in body,false);
      assert.equal(body.max_tokens,4096); assert.equal('max_completion_tokens' in body,false);
      assert.deepEqual(body.response_format,{type:'json_object'});
      if(++calls===1)return new Response('private detail test-only',{status:429});
      return new Response(`data: ${JSON.stringify({choices:[{index:0,delta:{content:'{"ok":true}'}}]})}\n\ndata: [DONE]\n\n`,{headers:{'content-type':'text/event-stream'}});
    }});
  const result=await port.dispatch({kind:'llm.complete',correlation_id:'fast',payload:{purpose:'native-fast-concierge',prompt:'JSON',reasoningEffort:'low',schema:{type:'object'}}});
  assert.deepEqual(result.payload,{reply:{ok:true}});assert.equal(calls,2);
  assert.equal(rows[0].error.http_status,429);assert.equal(rows[1].status,'ok');
  assert.equal(JSON.stringify(rows).includes('test-only'),false);
});

test('missing live configuration cannot silently select a recorded or canned model', async () => {
  await assert.rejects(nativeModelPortFromConfig({ env: {} }), /requires OPENAI_API_KEY and LLM_MODEL/);
});

test('provider error text is sanitized before becoming a guest model failure', async () => {
  const port = await nativeModelPortFromConfig({ env: { OPENAI_API_KEY: 'test-key', LLM_MODEL: 'test-model' },
    usageLogger: { record: () => {} }, fetchImpl: async () => { throw Error('private provider detail'); } });
  const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: '1'.repeat(32),
    payload: { purpose: 'native-minecraft-plan', prompt: 'Question', schema: NATIVE_DECISION_SCHEMA } });
  assert.equal(reply.payload.error.code, 'MODEL_NETWORK');
  assert.equal(reply.payload.error.retries_exhausted, true);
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
  for (decision of [{ thought: 'Checking ground', action: null, disposition: 'needs_help' }, { thought: 'Checking ground', reply: null, action: null, disposition: 'needs_help' }]) {
    assert.deepEqual((await dispatch()).payload, { reply: decision });
  }
  for (decision of [{ reply: false, action: null, disposition: 'done' }, { thought: 'a'.repeat(161), action: null, disposition: 'done' }]) {
    assert.equal((await dispatch()).payload.error.code, 'SCHEMA_VIOLATION');
  }
  const args = { x: -30000000, y: 2047, z: 30000000, x2: -30000000, y2: 2047, z2: 30000000, floor_y: 2046,
    blocks: Array.from({ length: 16 }, (_, i) => 'test:' + String(i).padStart(2, '0') + 'a'.repeat(121)) };
  assert.equal(validateMessage('to_adapter', { jsonrpc: '2.0', id: 'clear', method: 'mc.clear_area',
    params: { body: 'h_pip', deadline_s: 10, args } }).ok, true);
  decision = { action: { skill: 'clear_area', args_json: JSON.stringify(args) }, disposition: 'needs_help' };
  assert.ok(decision.action.args_json.length > 2048);
  assert.deepEqual((await dispatch()).payload, { reply: decision });
  decision = { action: null, disposition: 'done', build_brief: 'A grounded stone house',
    actions: Array.from({length:32}, () => ({skill:'place',args_json:'{}'})) };
  assert.deepEqual((await dispatch()).payload, { reply: decision });
  decision.actions.push({skill:'place',args_json:'{}'});
  assert.equal((await dispatch()).payload.error.code, 'SCHEMA_VIOLATION');
  decision.actions.pop(); decision.build_brief = 'x'.repeat(2049);
  assert.equal((await dispatch()).payload.error.code, 'SCHEMA_VIOLATION');
  decision = { action: { skill:'clear_area', args_json: JSON.stringify(args).padEnd(4097) }, disposition:'done' };
  assert.equal((await dispatch()).payload.error.code, 'SCHEMA_VIOLATION');
});
