import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamingModelBackend } from '../model-stream.mjs';
import { FakeClock } from '../../minds/test-support/stream-clock.js';
import { createModelPort, modelPortFromConfig } from '../../minds/model-port/index.js';

for (const [provider,model] of [['openai','gpt-5.4-nano'],['openrouter','anthropic/claude-haiku-5.5']]) {
  test(`ultra-fast ${provider} routes priority/latency and disables Fast reasoning`,async()=>{
    const f=fixture({provider,model,ultraFast:true});
    const pending=f.backend.complete({...request,purpose:'native-fast-concierge'});
    await f.clock.flush();f.delta({content:'{"ok":true}'});f.done();await pending;
    const body=JSON.parse(f.init.body);
    if(provider==='openai'){assert.equal(body.service_tier,'priority');assert.equal(body.reasoning_effort,'none');}
    else {assert.equal(body.provider.sort,'latency');assert.equal(body.reasoning.enabled,false);assert.equal(body.service_tier,undefined);}
  });
}
test('priority tier rejection retries once; quota/auth/schema refusals never retry',async()=>{
  for(const [status,error,retries] of [[400,'service_tier unsupported',1],[422,'priority unavailable',1],[401,'priority unauthorized',0],[429,'priority limited',0],[400,'schema invalid',0],[400,JSON.stringify({error:{param:'messages',message:'priority unavailable'}}),0],[400,JSON.stringify({error:{param:'service_tier',message:'unsupported value'}}),1]]) {
    const calls=[];
    const backend=streamingModelBackend({url:'https://api.openai.com/v1/chat/completions',model:'gpt-5.4',ultraFast:true,
      usageLogger:{record(){}},fetchImpl:async(_url,init)=>{
        calls.push(JSON.parse(init.body));
        if(calls.length===1)return new Response(error,{status});
        return new Response('data: {"choices":[{"index":0,"delta":{"content":"{}"}}]}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
      }});
    if(retries)await backend.complete({...request,purpose:'native-fast-concierge'});else await assert.rejects(backend.complete({...request,purpose:'native-fast-concierge'}),/refused/);
    assert.equal(calls.length,1+retries);assert.equal(calls[0].service_tier,'priority');
    if(retries)assert.equal(calls[1].service_tier,undefined);
  }
});
test('Astra Fast uses its minimum supported effort and prices response snapshots by configured alias',async()=>{
  const rows=[];const f=fixture({provider:'openai',model:'gpt-6.3-astra',ultraFast:true,usageLogger:{record:r=>rows.push(r)}});
  const pending=f.backend.complete({...request,purpose:'native-face'});await f.clock.flush();
  assert.equal(JSON.parse(f.init.body).reasoning_effort,'low');
  f.bytes('data: '+JSON.stringify({model:'gpt-6.3-astra-2026-12-01',usage:{prompt_tokens:10,completion_tokens:2},choices:[]})+'\n\n');
  f.delta({content:'{}'});f.done();await pending;assert.equal(rows[0].model,'gpt-6.3-astra');
});
test('oversized tier refusals are bounded and never retried',async()=>{
  let calls=0;
  const backend=streamingModelBackend({url:'https://api.openai.com/v1/chat/completions',model:'gpt-5.4',ultraFast:true,usageLogger:{record(){}},fetchImpl:async()=>{calls++;return new Response('service_tier unsupported'+ 'x'.repeat(70000),{status:400});}});
  await assert.rejects(backend.complete({...request,purpose:'native-fast-concierge'}),/size limit/);assert.equal(calls,1);
});
const request = { purpose: 'test' , prompt: 'JSON', schema: { type: 'object' }, reasoningEffort: 'high' };
function fixture(options = {}) {
  const clock = new FakeClock();
  let input, init, cancelled = 0, controller;
  const body = new ReadableStream({ start(c) { controller = c; }, cancel() { cancelled++; } });
  const backend = streamingModelBackend({ url: 'https://example.com/chat/completions', model: 'test', clock,
    inactivityTimeoutMs: 10, maxWallMs: 50, headers: { authorization: 'Bearer host-only' },
    fetchImpl: async (u, o) => { input = u; init = o; return new Response(body, { headers: { 'content-type': 'text/event-stream' } }); }, ...options });
  return { clock, backend,
    bytes(text) { controller.enqueue(new TextEncoder().encode(text)); },
    delta(delta) { this.bytes(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\r\n\r\n`); },
    done() { this.bytes('data: [DONE]\r\n\r\n'); },
    end() { controller.close(); },
    get init() { return init; }, get cancelled() { return cancelled; }, get input() { return input; } };
}

for (const type of ['content', 'reasoning_content', 'reasoning', 'arguments']) {
  test(`SSE ${type} token activity permits slow completion`, async () => {
    const f = fixture(); const pending = f.backend.complete(request);
    for (let i = 0; i < 4; i++) {
      await f.clock.advance(8);
      const text = ['{', '"ok"', ':true', '}'][i];
      f.delta(type === 'arguments' ? { tool_calls: [{ index: 0, function: { arguments: text } }] }
        : { [type]: type.startsWith('reasoning') ? 'thinking' : text });
    }
    if (type.startsWith('reasoning')) f.delta({ content: '{"ok":true}' });
    f.done();
    assert.deepEqual(await pending, { ok: true });
    assert.equal(f.clock.now(), 32);
    assert.equal(f.clock.timers.size, 0);
    assert.ok(f.cancelled > 0);
    assert.equal(f.init.signal.aborted, true);
    assert.equal(f.init.redirect, 'error');
    const sent = JSON.parse(f.init.body);
    assert.equal(sent.stream, true); assert.equal(sent.reasoning_effort, 'high');
    assert.equal(sent.model, 'test');
  });
}

for (const [maxTokens, expected] of [[undefined, 4096], [null, 4096], [1024, 1024]]) {
  test(`request sends max_tokens ${expected} for maxTokens ${maxTokens}`, async () => {
    const f = fixture();
    const pending = f.backend.complete({ ...request, maxTokens });
    await f.clock.flush();
    f.delta({ content: '{"ok":true}' }); f.done();
    assert.deepEqual(await pending, { ok: true });
    assert.equal(JSON.parse(f.init.body).max_tokens, expected);
  });
}

for (const [model, reasoningModel] of [
  ['gpt-5.4', true], ['gpt-5.2', true], ['o1', true], ['o3-mini', true], ['o4-mini', true],
  ['openai/gpt-5.4', true], ['openai/o4-mini', true],
  ['gpt-4.1', false], ['openai/gpt-6.3-astra', true], ['other/gpt-5.4', false],
  ['anthropic/claude-sonnet-4', false],
]) {
  for (const url of ['https://api.openai.com/v1/chat/completions', 'https://example.com/chat/completions',
    'https://openrouter.ai/api/v1/chat/completions']) {
    for (const maxTokens of [undefined, null, 1024]) {
      const tokenKey = reasoningModel ? 'max_completion_tokens' : 'max_tokens';
      test(`${model} at ${new URL(url).hostname} sends only ${tokenKey} for maxTokens ${maxTokens}`, async () => {
        const f = fixture({ model, url });
        const pending = f.backend.complete({ ...request, maxTokens });
        await f.clock.flush();
        f.delta({ content: '{"ok":true}' }); f.done();
        assert.deepEqual(await pending, { ok: true });
        const sent = JSON.parse(f.init.body);
        assert.equal(sent.model, model);
        assert.equal(sent[tokenKey], maxTokens ?? (reasoningModel ? 16384 : 4096));
        assert.equal(Object.hasOwn(sent, reasoningModel ? 'max_tokens' : 'max_completion_tokens'), false);
      });
    }
  }
}

test('core concierge uses JSON-object wire mode, other purposes retain strict schemas',async()=>{
 for(const purpose of ['native-fast-concierge','native-minecraft-plan']) {
  const f=fixture(), pending=f.backend.complete({...request,purpose});
  await f.clock.flush();f.delta({content:'{"ok":true}'});f.done();await pending;
  const format=JSON.parse(f.init.body).response_format;
  assert.equal(format.type,purpose==='native-fast-concierge'?'json_object':'json_schema');
  if(purpose!=='native-fast-concierge')assert.equal(format.json_schema.strict,true);
 }
});

for (const status of [401, 402, 429, 500]) {
  test(`HTTP ${status} is surfaced and the refused response body is cancelled`, async () => {
    let cancelled = false;
    const body = new ReadableStream({ cancel() { cancelled = true; } });
    const f = fixture({ fetchImpl: async () => new Response(body, {
      status, headers: { 'content-type': 'application/json' },
    }) });
    await assert.rejects(f.backend.complete(request), {
      message: `Model streaming response refused (HTTP ${status})`,
    });
    assert.equal(cancelled, true);
    assert.equal(f.clock.timers.size, 0);
  });
}

test('silent SSE stalls release reader, abort request, return structured timeout without partial output', async () => {
  const f = fixture();
  const port = createModelPort({ mode: 'live', backend: f.backend, clock: f.clock, inactivityTimeoutMs: 10, maxWallMs: 50 });
  const pending = port.dispatch({ kind: 'llm.complete', correlation_id: 'c', payload: request });
  await f.clock.flush(); f.delta({ content: '{"private":' });
  await f.clock.advance(10);
  assert.equal((await pending).payload.error.code, 'model_inactivity_timeout');
  assert.equal(f.init.signal.aborted, true);
  assert.ok(f.cancelled > 0);
  assert.equal(f.clock.timers.size, 0);
});

test('hard wall terminates continuous reasoning even after valid JSON', async () => {
  const f = fixture({ maxWallMs: 25 }); const pending = f.backend.complete(request);
  const rejected = assert.rejects(pending, { code: 'model_max_wall_timeout' });
  await f.clock.flush(); f.delta({ content: '{"ok":true}' });
  for (let i = 0; i < 3; i++) { await f.clock.advance(8); f.delta({ reasoning_content: 'more' }); }
  await f.clock.advance(1); await rejected;
  assert.equal(f.clock.timers.size, 0); assert.equal(f.init.signal.aborted, true); assert.ok(f.cancelled > 0);
});

test('comments, usage, role, tool names and fragmented bytes do not count as progress', async () => {
  for (const text of [': ping\n\n', 'data: {"usage":{"tokens":1}}\n\n',
    'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""}}]}\n\n',
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"reply"}}]}}]}\n\n',
    'data: {"choices":']) {
    const f = fixture(); const pending = f.backend.complete(request);
    const rejected = assert.rejects(pending, { code: 'model_inactivity_timeout' });
    await f.clock.advance(7); f.bytes(text); await f.clock.advance(3); await rejected;
    assert.equal(f.clock.timers.size, 0); assert.ok(f.cancelled > 0);
  }
});

test('arbitrarily fragmented CRLF SSE/UTF8 completes; no network chunk is a token', async () => {
  const f = fixture(); const pending = f.backend.complete(request);
  const text = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '{"word":"café"}' } }] })}\r\n\r\ndata: [DONE]\r\n\r\n`;
  for (const char of text) { f.bytes(char); await f.clock.flush(); }
  assert.deepEqual(await pending, { word: 'café' });
  assert.equal(f.clock.timers.size, 0);
});

test('fetch headers stall, cancellation, and late fetch response are bounded', async () => {
  const clock = new FakeClock(); let signal;
  const backend = streamingModelBackend({ url: 'https://example.com/api', model: 'test', clock, inactivityTimeoutMs: 10,
    fetchImpl: (_url, o) => { signal = o.signal; return new Promise(() => {}); } });
  const pending = backend.complete(request); const rejected = assert.rejects(pending, { code: 'model_inactivity_timeout' });
  await clock.advance(10); await rejected;
  assert.equal(signal.aborted, true); assert.equal(clock.timers.size, 0);
  const f = fixture(), controller = new AbortController();
  const cancelled = f.backend.complete(request, { signal: controller.signal });
  const cancellation = assert.rejects(cancelled, /cancelled/);
  await f.clock.flush(); controller.abort(); await cancellation;
  await f.clock.flush(); assert.ok(f.cancelled > 0); assert.equal(f.clock.timers.size, 0);
});

test('malformed JSON, ambiguous/multiple outputs and missing terminator fail closed', async () => {
  for (const text of ['data: private malformed text\n\n',
    'data: {"choices":[{"index":1,"delta":{"content":"{}"}}]}\n\n',
    'data: {"choices":[{"index":0,"delta":{"content":"{}","tool_calls":[{"index":0,"function":{"arguments":"{}"}}]}}]}\n\ndata: [DONE]\n\n',
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{}"}},{"index":1,"function":{"arguments":"{}"}}]}}]}\n\n']) {
    const f = fixture(); const pending = f.backend.complete(request); const rejected = assert.rejects(pending);
    await f.clock.flush(); f.bytes(text); await rejected;
    assert.equal(f.clock.timers.size, 0); assert.ok(f.cancelled > 0);
  }
});

test('port config alone controls connector inactivity, without nested adapter timers', async () => {
  const f = fixture({ inactivityTimeoutMs: 120_000, maxWallMs: 600_000 });
  const port = await modelPortFromConfig({ env: {}, adapter: f.backend,
    config: { backend: 'live', clock: f.clock, inactivityTimeoutMs: 10, maxWallMs: 50 } });
  const pending = port.dispatch({ kind: 'llm.complete', correlation_id: 'host-config', payload: request });
  await f.clock.advance(9);
  assert.equal(f.clock.timers.size, 2);
  await f.clock.advance(1);
  assert.equal((await pending).payload.error.code, 'model_inactivity_timeout');
  assert.equal(f.init.signal.aborted, true);
  assert.equal(f.clock.timers.size, 0);
  assert.ok(f.cancelled > 0);
});

test('provider truncation and filtering never deliver or record even valid buffered JSON', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sse-model-recordings-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const reason of ['length', 'content_filter', 'unknown']) {
    const f = fixture();
    const port = createModelPort({ mode: 'live', backend: f.backend, record: true, directory, clock: f.clock, inactivityTimeoutMs: 10, maxWallMs: 50 });
    const pending = port.dispatch({ kind: 'llm.complete', correlation_id: 'terminal', payload: request });
    await f.clock.flush();
    f.bytes(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: '{"ok":true}' }, finish_reason: reason }] })}\n\n`);
    f.done();
    assert.deepEqual((await pending).payload, { error: { code: 'MODEL_FAILURE', message: 'Model backend failed to produce JSON' } });
    assert.equal(f.clock.timers.size, 0);
    assert.ok(f.cancelled > 0);
  }
  assert.deepEqual(await readdir(directory), []);
});

test('EOF without SSE terminator discards valid JSON', async () => {
  const f = fixture(); const pending = f.backend.complete(request);
  const rejected = assert.rejects(pending, /Truncated/);
  await f.clock.flush(); f.delta({ content: '{"ok":true}' }); f.end();
  await rejected; assert.equal(f.clock.timers.size, 0);
});

const successSSE = `data: ${JSON.stringify({choices:[{index:0,delta:{content:JSON.stringify({ok:true})}}]})}\n\ndata: [DONE]\n\n`;

test('gpt-4.1-mini Fast Concierge omits unsupported reasoning and completion-token parameters', async () => {
  for (const model of ['gpt-4.1-mini', 'openai/gpt-4.1-mini']) {
    const f = fixture({ model });
    const pending = f.backend.complete({ ...request, purpose: 'native-fast-concierge' });
    await f.clock.flush(); f.delta({ content: '{"ok":true}' }); f.done();
    await pending;
    const sent = JSON.parse(f.init.body);
    assert.equal(sent.max_tokens, 4096);
    assert.equal('max_completion_tokens' in sent, false);
    assert.equal('reasoning_effort' in sent, false);
    assert.deepEqual(sent.response_format, {type:'json_object'});
  }
});

for (const failure of ['429', '503', 'network', 'drop', 'empty', 'timeout']) {
  test(`transient ${failure} retries with backoff and discards partial drafts`, async () => {
    const clock = new FakeClock(), rows = []; let calls = 0;
    const backend = streamingModelBackend({ url: 'https://example.com/api', model: 'gpt-4.1-mini', clock,
      inactivityTimeoutMs: 10, maxWallMs: 2000, maxRetries: 2, usageLogger: {record:r=>rows.push(r)},
      fetchImpl: async () => {
        if (++calls === 1) {
          if (failure === 'network') throw Error('Bearer secret owner prompt');
          if (failure === 'timeout') return new Response(new ReadableStream({}), {headers:{'content-type':'text/event-stream'}});
          if (/^\d+$/.test(failure)) return new Response('secret', {status:Number(failure)});
          return new Response(failure === 'empty' ? 'data: [DONE]\n\n' : 'data: {"choices":[{"index":0,"delta":{"content":"partial"}}]}\n\n', {headers:{'content-type':'text/event-stream'}});
        }
        return new Response(successSSE, {headers:{'content-type':'text/event-stream'}});
      } });
    const pending = backend.complete(request);
    await clock.flush(); if (failure === 'timeout') await clock.advance(10);
    await clock.advance(249); assert.equal(calls, 1);
    await clock.advance(1);
    assert.deepEqual(await pending, {ok:true}); assert.equal(calls, 2);
    assert.equal(rows.length, 2); assert.equal(rows[0].error.retryable, true);
    assert.equal(JSON.stringify(rows).includes('secret'), false);
    assert.equal(clock.timers.size, 0);
  });
}

test('retry budget and cancellation prevent further model admission', async () => {
  for (const cancel of [false, true]) {
    const clock = new FakeClock(), controller = new AbortController(); let calls = 0;
    const backend = streamingModelBackend({url:'https://example.com/api',model:'gpt-5.4',clock,
      maxWallMs:2000,maxRetries:2,usageLogger:{record(){}},fetchImpl:async()=>{calls++;return new Response('',{status:503});}});
    const pending = backend.complete(request,{signal:controller.signal});
    const rejected = assert.rejects(pending, cancel ? /cancelled/ : /503/);
    await clock.flush();
    if (cancel) controller.abort();
    await clock.advance(250); await clock.advance(500); await rejected;
    assert.equal(calls,cancel ? 1 : 3); assert.equal(clock.timers.size,0);
  }
});

for (const status of [400,401,403]) test(`permanent HTTP ${status} is not retried and retains safe detail`,async()=>{
  let calls=0;const rows=[];
  const backend=streamingModelBackend({url:'https://example.com/api',model:'gpt-4.1-mini',maxRetries:2,
    usageLogger:{record:r=>rows.push(r)},fetchImpl:async()=>{calls++;return new Response('private prompt Bearer abc',{status});}});
  await assert.rejects(backend.complete(request),new RegExp(String(status)));
  assert.equal(calls,1);assert.equal(rows[0].error.http_status,status);assert.equal(rows[0].error.retryable,false);
  assert.equal(JSON.stringify(rows).includes('private'),false);
});

test('explicit refusal is terminal and never logs provider refusal text', async () => {
  let calls = 0; const rows = [];
  const backend = streamingModelBackend({url:'https://example.com/api',model:'gpt-4.1-mini',maxRetries:2,
    usageLogger:{record:r=>rows.push(r)},fetchImpl:async()=>{
      calls++;
      return new Response(`data: ${JSON.stringify({choices:[{index:0,delta:{refusal:'private refusal text'},finish_reason:'stop'}]})}\n\ndata: [DONE]\n\n`,
        {headers:{'content-type':'text/event-stream'}});
    }});
  await assert.rejects(backend.complete(request), /declined/);
  assert.equal(calls, 1);
  assert.equal(rows[0].error.code, 'MODEL_REFUSAL');
  assert.equal(rows[0].error.retryable, false);
  assert.equal(JSON.stringify(rows).includes('private refusal'), false);
});

test('reject unsafe endpoint and unbounded deadlines before fetch', () => {
  for (const url of ['http://example.com/api', 'https://u:p@example.com/api', 'https://example.com/api?token=x']) {
    assert.throws(() => streamingModelBackend({ url, model: 'test' }), /Invalid/);
  }
  for (const opts of [{ inactivityTimeoutMs: 0 }, { maxWallMs: Infinity }, { inactivityTimeoutMs: 120_001 }]) {
    assert.throws(() => streamingModelBackend({ url: 'https://example.com/api', model: 'test', ...opts }), /Invalid/);
  }
});
