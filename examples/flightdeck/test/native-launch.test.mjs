// Pure Node HTTP/SSE composition tests with injected committed-host transport.
// The separate companion product_smoke runs the actual Wasm policy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { persistentBehaviors } from '../test-support/persistent-behaviors.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run.mjs';
import { createHudSync } from '../hud.mjs';
import { rules as replyRules } from '../../../minds/reply-filter/index.js';
import appeared from '../../../spec/v0.1/examples/valid/event.body.appeared.json' with { type: 'json' };
const appearance = appeared.message;

// Real Wasm + generic Factory + SDK worker + HTTP/WS adapter composition.
// Only provider replies and the Minecraft server are offline fixtures.
const factoryBin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
for (const behavior of persistentBehaviors) test(`native executable Factory: ${behavior.name}, Stop, reuse and preemption`, {
  skip: !existsSync(factoryBin) && 'Build the release companion first', timeout: 120000,
}, async t => {
  const adapter = await endpoint(t), body = bodyId(1), owner = 'p_19c2b04d';
  const announce = adapter.announce;
  adapter.announce = (ws, target) => {
    announce(ws, target);
    ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body:target,seq:++ws.seq,at:Date.now(),
      data:{pos:{x:10,y:70,z:10},hp:20,inventory:[],near:[],scan:[],entities:[],task:null,
        owner:{player:owner,online:true,away_work:'off',pos:{x:10,y:70,z:10}}}}}));
  };
  const physical = () => adapter.applications.filter(m => m.method === behavior.op);
  let holdActions = false;
  const pending = [];
  const receipt = (ws, m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',
    code:m.method==='mc.reply'?'shown':m.method==='mc.stop'?'stopped':m.method==='mc.follow'?'deadline_reached':'arrived',note:'',
    evidence:m.method==='mc.reply'?{shown:m.params.args.text,moderation:'passed'}:m.method==='mc.stop'?{cancelled:null}:{pos:{x:10,y:70,z:10}}}}));
  adapter.respond = (ws, m) => {
    if (holdActions && m.method === behavior.op) pending.push(() => receipt(ws, m));
    else receipt(ws, m);
  };
  const holdNextAction = async () => {
    holdActions = true;
    await until(() => pending.length === 1, 2000);
  };
  const releaseLateReceipt = () => {
    assert.equal(pending.length, 1, 'one in-flight action was cancelled');
    pending.shift()();
    holdActions = false;
  };
  const root = mkdtempSync(join(tmpdir(),'native-executable-factory-')), token = join(root,'token');
  writeFileSync(token,adapter.config.token);
  let runtime, factoryCalls=0, plannerCalls=0;
  const id = `learned_${behavior.name}`, details = {title:behavior.name,requested_capability:behavior.name,
    user_intent:behavior.intent,why_missing:'Persistent script is not in the built-in catalog',target_coglet:'product'};
  t.after(async()=>{await runtime?.close();rmSync(root,{recursive:true,force:true});});
  runtime = await launch({COGLET_BIN:factoryBin,CRAFTMAX_INIT:'1',CRAFTMAX_BODY:body,CRAFTMAX_OWNER:owner,
    ADAPTER_TOKEN_FILE:token,ADAPTER_URL:adapter.config.url,COMMAND_DECK_PORT:'0',CRAFTMAX_STATE_ROOT:root},
    {modelPort:{async dispatch(message){
      const prompt = JSON.parse(message.payload.prompt);
      let reply;
      if(message.payload.purpose==='native-fast-concierge') {
        reply={face_reply:{kind:'ack',text:'On it!'},route_slow:{mode:'start',intent:prompt.request.intent,context_hint:''}};
      } else if(message.payload.purpose==='native-factory-skill') {
        factoryCalls++;
        assert.equal(prompt.target.runtime_target,'js-sandbox-v1');
        assert.ok(prompt.target.primitives[behavior.op]);
        assert.match(prompt.goal,new RegExp(behavior.intent));
        reply={outcome:'script',description:behavior.intent,params_schema:{type:'object'},code:behavior.code};
      } else {
        plannerCalls++;
        const installed=prompt.available_catalog?.skills.some(s=>s.id===id);
        if(plannerCalls===1){
          assert.equal(installed,false);
          assert.ok(!JSON.parse(message.payload.systemPrompt).catalog.skills.some(s=>s.id===id));
          reply={reply:null,action:{skill:'request_capability',args_json:JSON.stringify(details)}};
        } else if(prompt.active_request?.includes('Stand still instead')) reply={reply:null,action:null,disposition:'done'};
        else {
          assert.equal(installed,true,'installation must be advertised before automatic execution/reuse');
          reply={reply:null,action:{skill:id,args_json:'{}'}};
        }
      }
      return {kind:'llm.reply',correlation_id:message.correlation_id,payload:{reply}};
    }}});
  await until(()=>{const p=runtime.deck.products.get(body);return p?.current(p.epoch)&&!p.busy;},25000);
  const product=runtime.deck.products.get(body);
  const post=async(path,value)=>{
    const r=await fetch(runtime.origin+path,{method:'POST',headers:{origin:runtime.origin,'content-type':'application/json'},body:JSON.stringify(value)});
    assert.equal(r.status,200,await r.clone().text());return r.json();
  };
  await post('/api/chat',{text:behavior.intent});
  await until(()=>physical().length>=2,25000);
  const first=physical().length, invocation=product.scriptAbort, planners=plannerCalls;
  assert.ok(invocation, 'first script invocation is live');
  await sleep(5100);
  const atBoundary=physical().length;
  await until(()=>physical().length>atBoundary,2000);
  assert.ok(physical().length>first+2,'script must loop across multiple adapter calls');
  assert.equal(product.scriptAbort,invocation,'post-five-second call belongs to the original invocation');
  assert.equal(plannerCalls,planners,'no finite completion/replanning may masquerade as persistence');
  const skill=product.requestMemory.snapshot().skills.find(s=>s.id===id);
  assert.equal(skill.kind,'script');assert.equal(skill.code,behavior.code);assert.equal(skill.status,'ready');
  assert.ok(product.trace().some(e=>e.kind==='factory.patch'&&e.record_hash));
  assert.equal(factoryCalls,1);
  await holdNextAction();
  const stopped=performance.now();
  const cancellation = post('/api/cancel',{});
  await until(()=>!product.scriptAbort,240);
  assert.ok(performance.now()-stopped<250,'Stop must retire the sandbox within 250ms');
  await cancellation;
  assert.ok(adapter.applications.some(m=>m.method==='mc.stop'));
  const afterStop=physical().length;
  releaseLateReceipt();
  await sleep(300);assert.equal(physical().length,afterStop,'no zombie calls after Stop');
  await until(()=>!product.turnBusy);
  await post('/api/chat',{text:behavior.intent});
  await until(()=>physical().length>=afterStop+2,10000);
  assert.equal(factoryCalls,1,'second invocation must reuse the installed learned skill');
  const reusedInvocation=product.scriptAbort, reusedPlanners=plannerCalls;
  assert.ok(reusedInvocation, 'reused script is live before preemption');
  assert.notEqual(reusedInvocation,invocation,'reuse starts a fresh sandbox invocation');
  const beforePreemption=physical().length;
  await until(()=>physical().length>beforePreemption,2000);
  assert.equal(product.scriptAbort,reusedInvocation);
  assert.equal(plannerCalls,reusedPlanners);
  await holdNextAction();
  const preempted=performance.now(), stops=adapter.applications.filter(m=>m.method==='mc.stop').length;
  const preemption = post('/api/chat',{text:'Stand still instead'});
  await until(()=>!product.scriptAbort,240);
  assert.ok(performance.now()-preempted<250,'new command must retire the old sandbox within 250ms');
  await preemption;
  await until(()=>adapter.applications.filter(m=>m.method==='mc.stop').length>stops);
  const afterPreempt=physical().length;
  releaseLateReceipt();
  await sleep(300);assert.equal(physical().length,afterPreempt,'preempted script must never leak calls');
  assert.equal(factoryCalls,1);
});

function hostFactory(capture) {
  return options => ({
    boot: async () => ({ state: 'ready' }), close() {}, trace: () => capture,
    async event(guest, event) {
      capture.push({ guest, ...event });
      if (guest === 'product' && event.kind === 'user.request') {
        options.onOutput({ type: 'llm.complete', guest, request: { id: '2'.repeat(32),
          correlation_id: event.correlation_id, model: 'minecraft-planner', input: { prompt: event.payload.intent } } });
      }
      if (guest === 'product' && event.kind === 'model.result') {
        options.onOutput({ type: 'face.say', guest, action: { id: '3'.repeat(32), correlation_id: event.correlation_id,
          args: { text: JSON.parse(event.payload.decision_json).reply } } });
      }
      if (guest === 'face') options.onOutput({ type: 'speech.speak_chunk', guest,
        action: { id: '4'.repeat(32), correlation_id: event.correlation_id, args: event.payload } });
    },
  });
}

async function readEvent(reader, matches) {
  const decoder = new TextDecoder();
  let sse = '';
  while (!matches(sse)) {
    const { done, value } = await reader.read();
    assert.equal(done, false, 'SSE ended before the expected event');
    sse += decoder.decode(value, { stream: true });
  }
  return sse;
}

test('native HTTP/SSE oracle rejects premature EOF', async () => {
  const reader = new ReadableStream({ start(controller) { controller.close(); } }).getReader();
  await assert.rejects(readEvent(reader, text => text.includes('chat.message')), /SSE ended/);
});

test('native HTTP/SSE oracle aborts a stream that never publishes its reply', { timeout: 3000 }, async t => {
  const server = createHttpServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write('event: snapshot\ndata: {}\n\n');
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const signal = AbortSignal.timeout(500);
  const response = await fetch(`http://127.0.0.1:${server.address().port}`, { signal });
  const reader = response.body.getReader();
  await readEvent(reader, text => text.includes('event: snapshot'));
  await assert.rejects(readEvent(reader, text => text.includes('chat.message')), { name: 'TimeoutError' });
});

test('native launch: HTTP chat -> model -> Face -> SSE, voice HUD and trace export, without harness env', { timeout: 3000 }, async t => {
  const start = performance.now(), root = mkdtempSync(join(tmpdir(), 'native-deck-test-'));
  const abort = new AbortController();
  const signal = AbortSignal.any([t.signal, abort.signal]);
  const wait = predicate => until(() => { signal.throwIfAborted(); return predicate(); },
    Math.max(0, 3000 - (performance.now() - start)));
  t.after(() => abort.abort());
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const adapter = await endpoint(t), body = bodyId(1), capture = [], hudCommands = [];
  adapter.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } } }));
  const original = adapter.announce;
  adapter.announce = (ws, target) => {
    original(ws, target);
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: { body: target, seq: ++ws.seq, at: Date.now(),
      data: { pos: { x: 0, y: 64, z: 0 }, hp: 20, inventory: [], near: [], scan: [], entities: [], owner: { player: 'p_19c2b04d', online: true, away_work: 'off' }, task: null } } }));
  };
  const token = join(root, 'adapter-token'); writeFileSync(token, adapter.config.token);
  const runtime = await launch({ CRAFTMAX_BODY: body, CRAFTMAX_OWNER: 'p_19c2b04d',
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root,
    LLM_MODEL: 'model-one', CRAFTMAX_MODELS: 'model-one,model-two' },
  { createHost: hostFactory(capture), createHud: target => createHudSync({ body: target, delayMs: 1, minDwellMs: 0,
    send: async command => { hudCommands.push(command); } }), modelPort: { dispatch: async m => {
    if (m.payload.purpose === 'native-fast-concierge') throw Error('fixture has no Fast model');
    return { kind: 'llm.reply', correlation_id: m.correlation_id,
      payload: { reply: { reply: 'Native Face answer', action: null } } }; } } });
  t.after(() => runtime.close());
  await wait(() => runtime.sidecar.view.status.connected);
  const get = path => fetch(runtime.origin + path, { signal });
  const post = (path, value) => fetch(runtime.origin + path, { signal, method: 'POST', headers: {
    origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
  assert.equal((await (await get('/api/overview')).json()).status.mode, 'coglet');
  const page = await (await get('/')).text();
  assert.match(page, /id="native-model-settings"/);
  assert.match(page, /post\('\/api\/models'/);
  assert.doesNotMatch(page, /id="tab-settings"|\/api\/settings/);
  assert.equal((await get('/api/settings')).status, 404);
  assert.equal((await post('/api/settings', {})).status, 404);
  const settings = await (await get('/api/models')).json();
  assert.deepEqual(Object.keys(settings.selected), ['fast','slow','factory']);
  const changed = { ...settings.selected, slow: 'model-two' };
  assert.equal((await post('/api/models', changed)).status, 200);
  assert.deepEqual((await (await get('/api/models')).json()).selected, changed);
  // Legacy Face input is ignored, not persisted or exposed as an active role.
  assert.equal((await post('/api/models', { ...changed, face: 'unknown' })).status, 200);
  assert.deepEqual((await (await get('/api/models')).json()).selected, changed);
  assert.equal((await post('/api/models', { ...changed, slow: 'unknown' })).status, 400);
  const stream = await fetch(runtime.origin + '/api/stream', { signal });
  const reader = stream.body.getReader();
  await readEvent(reader, text => text.includes('event: snapshot'));
  const response = await post('/api/chat', { text: 'Hello Pip' });
  assert.equal(response.status, 200); assert.equal((await response.json()).accepted, true);
  await readEvent(reader, text => /^event: chat\.message\ndata: .*"text":"Native Face answer".*\n\n/m.test(text));
  assert.equal(runtime.sidecar.view.chat.find(m => m.text === 'Native Face answer').receipt, true);
  assert.equal(adapter.applications.find(m => m.method === 'mc.reply').params.args.text, 'Native Face answer');
  assert.ok(capture.some(e => e.guest === 'face' && e.kind === 'face.say'));
  assert.ok(hudCommands.filter(command=>command.startsWith('helper hud')).every(command => command.endsWith(' clear')), 'Face answer never fills ActionBar');
  const trace = await (await get('/api/trace')).json();
  assert.ok(trace.entries.some(e => JSON.stringify(e).includes('Hello Pip')));
  assert.match(await (await get('/api/trace?format=md')).text(), /Native Face answer/);
  assert.equal((await post('/api/voice/hud', { state: 'listening', turn: 'turn1' })).status, 200);
  await wait(() => hudCommands.some(command => command.includes('🎙️ [->Pip] ▌')));
  assert.ok(hudCommands.every(command => command.startsWith(`helper hud ${body} `)||command.startsWith(`helper mood ${body} `)));
  assert.equal((await post('/api/helper', { body: 'h_foreign' })).status, 400);
  assert.ok(performance.now() - start < 3000, 'HTTP/SSE native composition must remain under 3s');
  abort.abort();
});

async function launchWithAdapter(t, adapter, createHost, { env = {}, ...dependencies } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'native-connector-'));
  const token = join(root, 'adapter-token');
  writeFileSync(token, adapter.config.token);
  const runtime = await launch({ CRAFTMAX_BODY: bodyId(1), CRAFTMAX_OWNER: 'p_19c2b04d',
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0',
    CRAFTMAX_STATE_ROOT: root, LLM_MODEL: 'one', ...env }, {
    createHost, modelPort: { dispatch() { throw Error('unexpected inference'); } }, ...dependencies,
  });
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  await until(() => runtime.sidecar.view.status.connected);
  const post = async (path, value) => {
    const response = await fetch(runtime.origin + path, { method: 'POST', headers: {
      origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    return { status: response.status, data: await response.json() };
  };
  return { ...runtime, post };
}

for (const dataClass of ['adult', 'minor']) test('native Face caps Minecraft replies for ' + dataClass, async t => {
  const limits = { minor: 120, adult: 300 };
  const adapter = await endpoint(t, { limits: { reply_chars: limits } });
  if (dataClass === 'minor') {
    adapter.announce = (ws, body) => {
      const message = structuredClone(appearance);
      Object.assign(message.params, { body, at: Date.now(), seq: ++ws.seq });
      message.params.data.owner.data_class = 'minor';
      ws.send(JSON.stringify(message));
    };
  }
  const limit = limits[dataClass], original = 'a'.repeat(limit - 1) + '😀' + 'b'.repeat(80 + 300 - limit);
  const shown = 'Exact text from the shown receipt';
  adapter.respond = (ws, frame) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown, moderation: 'passed' } } }));
  const labels = [];
  const runtime = await launchWithAdapter(t, adapter, hostFactory([]), {
    createHud: body => createHudSync({ body, delayMs: 1, minDwellMs: 0,
      send: async command => { labels.push(command); } }),
    modelPort: { dispatch: async message => {
      if (message.payload.purpose === 'native-fast-concierge') throw Error('fixture has no Fast model');
      return { kind: 'llm.reply', correlation_id: message.correlation_id,
        payload: { reply: { reply: original, action: null } } }; } },
  });
  const proposals = [], act = runtime.connector.act.bind(runtime.connector);
  runtime.connector.act = (op, target, args, options) => {
    if (op === 'mc.reply') proposals.push(args.text);
    return act(op, target, args, options);
  };
  const response = await runtime.post('/api/chat', { text: 'Hello' });
  assert.equal(response.status, 200);
  await until(() => runtime.sidecar.view.chat.some(message => message.shown_text === shown));
  assert.ok(labels.filter(label=>label.startsWith('helper hud')).every(label => label.endsWith(' clear')), 'helper replies never appear in ActionBar');
  await runtime.deck.products.get(bodyId(1)).idle;
  assert.equal(adapter.applications.length, 1);
  const frame = adapter.applications[0];
  assert.equal(frame.method, 'mc.reply');
  assert.deepEqual(proposals, ['a'.repeat(limit - 1)]);
  assert.equal(frame.params.args.text, dataClass === 'adult' ? proposals[0] : replyRules.fallback);
  const replies = runtime.sidecar.view.chat.filter(message => message.role === 'cogent');
  assert.deepEqual(replies.map(message => [message.text, message.receipt, message.message_id]),
    [[original, false, response.data.id]]);
  assert.equal(replies[0].shown_text, shown);
  assert.equal(replies[0].source, 'adapter');
  assert.equal(replies[0].supplemental, undefined);
  assert.equal(replies[0].body, bodyId(1));
});

test('native HTTP restart restores scoped public history without delivering it again', async t => {
  const adapter = await endpoint(t);
  adapter.respond = (ws, frame) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id,
    result: { status: 'done', code: 'shown', note: '', evidence: { shown: frame.params.args.text, moderation: 'passed' } } }));
  const root = mkdtempSync(join(tmpdir(), 'native-conversation-')), token = join(root, 'token');
  writeFileSync(token, adapter.config.token);
  const env = { CRAFTMAX_BODY: bodyId(1), CRAFTMAX_OWNER: 'p_19c2b04d',
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root };
  const events = [], calls = [];
  const dependencies = { createHost: hostFactory(events), modelPort: { async dispatch(message) {
    calls.push(message);
    if (message.payload.purpose === 'native-fast-concierge') throw Error('fixture has no Fast model');
    return { kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: { reply: 'Public answer', action: null } } };
  } } };
  let runtime;
  t.after(async () => { await runtime?.close(); rmSync(root, { recursive: true, force: true }); });
  const history = async () => (await fetch(runtime.origin + '/api/history')).json();
  runtime = await launch(env, dependencies);
  await until(() => runtime.sidecar.view.status.connected);
  const response = await fetch(runtime.origin + '/api/chat', { method: 'POST',
    headers: { origin: runtime.origin, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Public question' }) });
  assert.equal(response.status, 200);
  const { thread } = await response.json();
  await until(() => runtime.sidecar.view.chat.length === 2);
  const before = await history();
  assert.equal(before.thread, thread);
  assert.deepEqual(before.messages.map(message => message.text), ['Public question', 'Public answer']);
  assert.equal(before.messages[1].receipt, true);
  await runtime.close();

  for (const changed of [{ CRAFTMAX_OWNER: 'p_other' }, { CRAFTMAX_BODY: bodyId(2) },
    { ADAPTER_URL: 'ws://127.0.0.1:1' }]) {
    await assert.rejects(launch({ ...env, ...changed }, dependencies), /scope mismatch/);
  }
  events.length = 0;
  runtime = await launch(env, dependencies);
  await until(() => runtime.sidecar.view.status.connected);
  await runtime.deck.products.get(bodyId(1)).idle;
  assert.deepEqual(await history(), before);
  assert.equal(calls.filter(call => call.payload.purpose !== 'native-fast-concierge').length, 1);
  assert.equal(events.some(event => event.kind === 'user.request' || event.guest === 'face'), false);
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.reply']);
});

for (const expected of ['arrived', 'stopped', 'paced']) test('real Connector first dispatch after Face: ' + expected, async t => {
  const adapter = await endpoint(t, { limits: { actions_per_s_body: 2 } });
  const outcomes = [];
  const respond = adapter.respond;
  adapter.respond = (ws, frame) => {
    if (frame.method === 'mc.stop') return respond(ws, frame);
    const result = frame.method === 'mc.reply'
      ? { code: 'shown', evidence: { shown: frame.params.args.text, moderation: 'passed' } }
      : { code: 'arrived', evidence: { pos: { x: 0, y: 64, z: 0 } } };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result: { status: 'done', note: '', ...result } }));
  };
  const runtime = await launchWithAdapter(t, adapter, options => ({
    boot: async () => {}, close() {}, trace: () => [],
    async event(guest, event) {
      const output = (type, args) => options.onOutput({ type, guest, action: {
        id: 'a'.repeat(32), correlation_id: event.correlation_id, args,
      } });
      if (event.kind === 'user.request') {
        output('face.say', { text: 'Coming to you' });
        output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
      }
      if (event.kind === 'face.say') output('speech.speak_chunk', event.payload);
      if (event.kind === 'body.receipt') outcomes.push(JSON.parse(event.payload.outcome_json));
    },
  }));
  let competing;
  if (expected === 'paced') {
    const log = runtime.connector.options.log;
    runtime.connector.options.log = entry => {
      log(entry);
      if (entry.direction === 'to_adapter' && entry.message.method === 'mc.goto' && !entry.message.params.args.r) {
        competing = runtime.connector.act('mc.goto', bodyId(1), { r: 2 });
      }
    };
  }
  assert.equal((await runtime.post('/api/chat', { text: 'Come to me' })).status, 200);
  if (expected === 'stopped') {
    await until(() => runtime.sidecar.snapshot().recent_events.some(e => e.type === 'action.start' && e.data.op === 'mc.goto'));
    assert.equal((await runtime.post('/api/cancel', {})).data.paused, true);
    assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.reply', 'mc.stop']);
    assert.deepEqual(outcomes, []);
  } else {
    await until(() => outcomes.length === 1);
    assert.equal(outcomes[0].result.code, expected);
    if (expected === 'paced') {
      assert.equal(outcomes[0].source, 'local');
      assert.equal((await competing).result.code, 'arrived');
      assert.deepEqual(adapter.applications.filter(frame => frame.method === 'mc.goto')
        .map(frame => frame.params.args), [{ r: 2 }]);
    } else {
      assert.equal(outcomes[0].source, 'adapter');
      assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.reply', 'mc.goto']);
    }
  }
});

test('real Connector releases bad_args before reconnect but retains an uncertain Follow', async t => {
  const adapter = await endpoint(t, { hold: true });
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => [], event: async () => {},
  }));
  const follow = args => runtime.post('/api/action', { op: 'mc.follow', args: { player: 'p_19c2b04d', dist: 3, seconds: 5, ...args } });
  const result = code => runtime.sidecar.snapshot().recent_events.some(e =>
    e.type === 'action.result' && e.data.op === 'mc.follow' && e.data.receipt?.result?.code === code);
  const reconnect = async () => {
    const connections = adapter.connections;
    adapter.latest.terminate();
    await until(() => adapter.connections > connections && runtime.sidecar.view.status.connected);
  };
  assert.equal((await follow({ invalid_property: true })).status, 200);
  await until(() => result('bad_args'));
  assert.equal(adapter.applications.length, 0);
  await reconnect();
  // Reannouncement boots a fresh journal owner. Confirm its recovery Stop
  // before admitting chat; the previous Follow was definitively not sent.
  adapter.hold = false;
  assert.equal((await runtime.post('/api/chat', { text: 'Fresh turn' })).status, 200);
  adapter.hold = true;
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.stop']);
  adapter.applications.length = 0;
  await until(() => !runtime.sidecar.view.status.busy);

  await new Promise(resolve => setTimeout(resolve, 1100)); // Recovery Stop uses the adapter action pacing window.
  assert.equal((await follow({})).status, 200);
  await until(() => adapter.applications.length === 1);
  await reconnect();
  assert.ok(result('disconnected'));
  assert.equal((await runtime.post('/api/chat', { text: 'Still reserved' })).status, 400);
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.follow']);
});

test('real Connector helper selection preserves direct Follow until body.gone', async t => {
  const first = bodyId(1), second = bodyId(2);
  const adapter = await endpoint(t, { bodies: [first, second], hold: true });
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => [], event: async () => {},
  }));
  const follow = () => runtime.post('/api/action', {
    op: 'mc.follow', args: { player: 'p_19c2b04d', dist: 3, seconds: 5 },
  });
  assert.equal((await follow()).status, 200);
  await until(() => adapter.applications.length === 1 && runtime.deck.isLive(second));
  assert.equal((await runtime.post('/api/helper', { body: second })).status, 200);
  assert.equal(adapter.applications.length, 1, 'switch does not stop the previous Follow');
  adapter.gone(adapter.latest, first);
  await until(() => !runtime.deck.isLive(first));
  assert.equal(runtime.sidecar.view.status.body, second);
  assert.equal(runtime.sidecar.view.status.busy, false);
  assert.equal((await runtime.post('/api/helper', { body: second })).status, 200);
  assert.deepEqual(adapter.applications.map(frame => [frame.method, frame.params.body]),
    [['mc.follow', first]]);
});

test('same-route owner Stop clears direct work and waits for state with the new stop epoch', async t => {
  const body = bodyId(1), player = 'p_19c2b04d', events = [];
  const adapter = await endpoint(t, { hold: true });
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => events,
    event: async (_guest, event) => { events.push(event.kind); },
  }));
  const route = runtime.connector.routes.get(body), ws = adapter.latest;
  const notify = (method, data) => {
    const delivery = once(runtime.connector, 'notification');
    ws.send(JSON.stringify({ jsonrpc: '2.0', method, params: { body, seq: ++ws.seq, at: Date.now(), data } }));
    return delivery;
  };
  const state = stop_epoch => notify('mc.state', {
    pos: { x: 0, y: 64, z: 0 }, task: null, hp: 20, inventory: [], near: [], scan: [], entities: [],
    owner: { player, online: true, away_work: 'off', stop_epoch },
  });
  await state('before');
  const oldVoice = runtime.deck.controls.captureVoiceChat();
  assert.equal((await runtime.post('/api/action', {
    op: 'mc.follow', args: { player, dist: 3, seconds: 5 },
  })).status, 200);
  await until(() => adapter.applications.length === 1);
  await notify('body.stopped', { reason: 'owner_stop', stop_epoch: 'after' });
  assert.equal(runtime.deck.isLive(body), false);
  await state('before');
  assert.equal(runtime.deck.isLive(body), false);
  assert.equal((await runtime.post('/api/chat', { text: 'Too early' })).status, 400);
  await state('after');
  assert.equal(runtime.connector.routes.get(body), route);
  assert.equal(runtime.deck.isLive(body), true);
  assert.throws(() => oldVoice('Stale transcript'), /discarded transcript/);
  assert.equal((await runtime.post('/api/chat', { text: 'Fresh chat' })).status, 200);
  await runtime.deck.products.get(body).idle;
  assert.deepEqual(events.filter(kind => ['host.cancel', 'user.request'].includes(kind)), ['host.cancel', 'user.request']);
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.follow']);
});

for (const change of ['selection', 'route']) test('HTTP Duplex discards a transcript after a change of ' + change, async t => {
  const first = bodyId(1), second = bodyId(2), events = [];
  const adapter = await endpoint(t, { bodies: [first, second] });
  const mint = Promise.withResolvers();
  let started = false;
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => events,
    async event(_guest, event) { events.push(event); },
  }), { voice: { realtime: { mint: () => { started = true; return mint.promise; } } } });
  const pending = runtime.post('/api/voice/session', { consent: true });
  await until(() => started && runtime.deck.isLive(second));
  if (change === 'selection') {
    assert.equal((await runtime.post('/api/helper', { body: second })).status, 200);
  } else {
    const route = runtime.connector.routes.get(first);
    adapter.latest.terminate();
    await until(() => runtime.deck.isLive(first) && runtime.connector.routes.get(first) !== route);
  }
  mint.resolve({ value: 'ephemeral-fixture', expires_at: Date.now() / 1000 + 60 });
  const stale = await pending;
  assert.equal(stale.status, 200);
  const submit = (session, text) => runtime.post('/api/voice/turn', { session, id: 'turn-1', text });
  const result = await submit(stale.data.id, 'Old transcript');
  assert.equal(result.status, 409);
  assert.equal(result.data.code, 'voice_session_ended');
  assert.match(result.data.error, /Transcript discarded.*Select Duplex again/);
  assert.equal(runtime.sidecar.view.chat.length, 0);
  assert.equal(events.some(event => event.kind === 'user.request'), false);
  const fresh = await runtime.post('/api/voice/session', { consent: true });
  assert.equal(fresh.status, 200);
  assert.equal((await submit(fresh.data.id, 'Fresh transcript')).status, 200);
  await until(() => events.some(event => event.kind === 'user.request' && event.payload.intent === 'Fresh transcript'));
  assert.equal(runtime.sidecar.view.chat[0].body, change === 'selection' ? second : first);
});

for (const change of ['selection', 'route']) test('HTTP STT discards a transcript after a change of ' + change, async t => {
  const first = bodyId(1), second = bodyId(2), events = [];
  const adapter = await endpoint(t, { bodies: [first, second] });
  const transcription = Promise.withResolvers();
  let started = false;
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => {}, close() {}, trace: () => events,
    async event(_guest, event) { events.push(event); },
  }), { voice: { transcribe: () => { started = true; return transcription.promise; } } });
  const start = await fetch(runtime.origin + '/api/voice/stt', {
    method: 'POST', headers: { origin: runtime.origin, 'X-CraftMax-PTT': 'start' },
  });
  assert.equal(start.status, 200);
  const { id } = await start.json();
  const pending = fetch(runtime.origin + '/api/voice/stt', {
    method: 'POST', headers: { origin: runtime.origin, 'content-type': 'audio/wav', 'X-CraftMax-PTT': id },
    body: Buffer.from('fixture'),
  });
  await until(() => started);
  if (change === 'selection') {
    assert.equal((await runtime.post('/api/helper', { body: second })).status, 200);
    assert.equal((await runtime.post('/api/helper', { body: first })).status, 200);
  } else {
    const route = runtime.connector.routes.get(first);
    adapter.latest.terminate();
    await until(() => runtime.deck.isLive(first) && runtime.connector.routes.get(first) !== route);
  }
  transcription.resolve('Old transcript');
  const response = await pending;
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /discarded transcript/);
  assert.equal(runtime.sidecar.view.chat.length, 0);
  assert.equal(events.filter(e => e.kind === 'user.request').length, 0);
  assert.equal((await runtime.post('/api/chat', { text: 'Fresh chat' })).status, 200);
  await until(() => events.some(e => e.kind === 'user.request' && e.payload.intent === 'Fresh chat'));
});

async function hudEndpoint(t) {
  const commands = [], sockets = new Set(), fixture = { commands, response: 'helper: HUD updated' };
  const server = createServer(socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    const send = (id, text = '') => {
      const bytes = Buffer.from(text), packet = Buffer.alloc(14 + bytes.length);
      packet.writeInt32LE(10 + bytes.length); packet.writeInt32LE(id, 4); bytes.copy(packet, 12);
      socket.write(packet);
    };
    socket.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readInt32LE()) {
        const end = 4 + buffer.readInt32LE(), id = buffer.readInt32LE(4), type = buffer.readInt32LE(8);
        const text = buffer.toString('utf8', 12, end - 2);
        buffer = buffer.subarray(end);
        if (type === 3 && fixture.holdAuth) {
          fixture.holdAuth = false;
          fixture.releaseAuth = () => send(id);
        } else if (type === 2) {
          commands.push(text); send(id, fixture.response);
        } else send(id);
      }
    });
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return { fixture, env: { RCON_PORT: String(server.address().port), RCON_PASSWORD: 'fixture' } };
}

for (const revoke of [false, true]) test('native HUD fences delayed RCON and publishes confirmed writes only (revoke=' + revoke + ')', async t => {
  const adapter = await endpoint(t), { fixture, env } = await hudEndpoint(t);
  const runtime = await launchWithAdapter(t, adapter, hostFactory([]), { env });
  const hud = () => runtime.sidecar.view.recent_events.filter(event => event.type === 'hud.update');
  await until(() => hud().some(event => event.data.source === 'clear'));
  if (revoke) fixture.holdAuth = true;
  else fixture.response = 'helper: HUD body unavailable';
  assert.equal((await runtime.post('/api/voice/hud', { state: 'listening', turn: 'voice' })).status, 200);
  if (revoke) {
    await until(() => fixture.releaseAuth);
    adapter.gone(adapter.latest, bodyId(1));
    await until(() => !runtime.deck.isLive(bodyId(1)));
    fixture.releaseAuth();
  }
  await until(() => runtime.sidecar.view.errors.some(e => e.data?.message?.includes('HUD sync failed')));
  if(!revoke)assert.ok(runtime.sidecar.view.errors.some(e=>e.data?.message?.includes('HUD command rejected: helper: HUD body unavailable')));
  assert.equal(fixture.commands.some(command => command.endsWith('🎙️ [->Pip] ▌')), !revoke);
  assert.ok(hud().every(event => event.data.source !== 'voice'));
});

test('native launch fences Clear at final Connector admission and projects Paper fleet, claim and scoped floor', {timeout:7000}, async t => {
  const root=mkdtempSync(join(tmpdir(),'native-spatial-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const body=bodyId(1), sibling=bodyId(2), owner='p_19c2b04d', epoch='stop-1';
  const adapter=await endpoint(t,{bodies:[body,sibling],ops:['mc.preview','mc.clear_area','mc.place','mc.stop']});
  const box={min:{x:1,y:63,z:2},max:{x:3,y:65,z:2}};
  const publishState=(target,pos,claim,stop_epoch=epoch)=>{
    const ws=adapter.latest;
    ws.send(JSON.stringify({jsonrpc:'2.0',method:'mc.state',params:{body:target,seq:++ws.seq,at:Date.now(),
      data:{pos,claim,hp:20,inventory:[],near:[],scan:[],entities:[],owner:{player:owner,online:true,stop_epoch},task:null}}}));
  };
  let draft={state:'draft',id:'initial',digest:'b'.repeat(64),source:null,revision:'r1',count:3,
    owner_stop_epoch:epoch,expires_at:Date.now()+6_000,bbox:box,cells:[],cursor:0,next_cursor:null};
  const response=(ws,m,result)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{note:'',...result}}));
  let held;
  adapter.respond=(ws,m)=>{
    if (m.method==='mc.preview') {
      const preview=m.params.args.op==='cancel' ? {state:'cancelled'} : draft;
      return response(ws,m,{status:'done',code:'previewed',evidence:{preview}});
    }
    if (m.method==='mc.clear_area') { held={ws,m}; return; }
    return response(ws,m,{status:'rejected',code:'out_of_reach',evidence:{}});
  };
  const token=join(root,'token');writeFileSync(token,adapter.config.token);
  const requests=[];
  const runtime=await launch({CRAFTMAX_BODY:body,CRAFTMAX_OWNER:owner,ADAPTER_TOKEN_FILE:token,
    ADAPTER_URL:adapter.config.url,COMMAND_DECK_PORT:'0',CRAFTMAX_STATE_ROOT:root,LLM_MODEL:'fixture'},{
    createHost:()=>({boot:async()=>{},close(){},trace:()=>[],async event(_guest,event){
      if(event.kind==='user.request')requests.push(event.payload.intent);
    }}), modelPort:{dispatch:async()=>{throw Error('Unexpected model dispatch');}},
  });
  t.after(()=>runtime.close());
  const {connector,sidecar}=runtime;
  const get=async path=>(await fetch(runtime.origin+path,{signal:t.signal})).json();
  const post=(path,data)=>fetch(runtime.origin+path,{method:'POST',signal:t.signal,
    headers:{origin:runtime.origin,'content-type':'application/json'},body:JSON.stringify(data)});
  await until(()=>sidecar.view.bodies.length===2);
  publishState(body,{x:1,y:64,z:2},box);
  publishState(sibling,{x:8,y:66,z:3},null);
  await until(()=>sidecar.view.bodies.find(item=>item.body===sibling)?.pos?.x===8);
  const overview=await get('/api/overview');
  assert.equal(overview.state.body,body);
  assert.deepEqual(overview.bodies.find(item=>item.body===sibling).pos,{x:8,y:66,z:3});
  assert.deepEqual((await get('/api/build-plan')).spatial.claim,box);
  publishState(body,{x:1,y:64,z:2},null);
  await until(()=>sidecar.spatialFor(body).claim===null);

  const action=(op,args)=>connector.act(op,body,args,{waitForPacing:true});
  assert.equal((await action('mc.preview',{op:'status'})).source,'adapter');
  const tuple={decision:'clear',body,preview_id:draft.id,digest:draft.digest,owner_stop_epoch:epoch};
  assert.equal((await post('/api/preview',{...tuple,decision:'approve'})).status,400);
  const log=connector.options.log, clock=connector.options.now;
  let replaceAtFinalClock=false, finalClockReached=false;
  connector.options.log=entry=>{
    log(entry);
    if(entry.direction==='to_adapter' && entry.message.method==='mc.preview' && entry.message.params.args.op==='cancel')
      replaceAtFinalClock=true;
  };
  connector.options.now=()=>{
    if(replaceAtFinalClock) {
      replaceAtFinalClock=false;finalClockReached=true;
      draft={...draft,id:'successor'};
      sidecar.emit('trace.action',{phase:'result',body,op:'mc.preview',receipt:{source:'adapter',
        result:{status:'done',code:'previewed',evidence:{preview:draft}}}});
    }
    return clock();
  };
  assert.equal((await post('/api/preview',tuple)).status,400);
  assert.equal(finalClockReached,true);
  assert.equal(adapter.applications.filter(m=>m.params.args.op==='cancel').length,0);
  connector.options.log=log;connector.options.now=clock;
  assert.equal((await post('/api/preview',{...tuple,preview_id:draft.id})).status,200);
  assert.deepEqual(adapter.applications.find(m=>m.params.args.op==='cancel').params.args,
    {op:'cancel',preview_id:'successor',digest:draft.digest,owner_stop_epoch:epoch});
  assert.equal((await get('/api/build-plan')).spatial.preview,null);

  const clear=action('mc.clear_area',{x:3,y:65,z:2,x2:1,y2:63,z2:2,floor_y:63});
  await until(()=>held);
  assert.deepEqual((await get('/api/build-plan')).spatial.floor_bounds,box);
  response(held.ws,held.m,{status:'rejected',code:'not_in_claim',evidence:{}});
  await clear;
  assert.equal((await get('/api/build-plan')).spatial.floor_y,null);

  for(const x of [0,1,4]) await action('mc.place',{x,y:64,z:0,block:'minecraft:stone'});
  const plan=await get('/api/build-plan');
  let steer={body,scope:plan.steering_scope,revision:plan.revision,job_id:plan.job_id??null,mode:'retry',
    seed:'0,64,0',part_id:null,cells:['0,64,0','1,64,0']};
  assert.equal((await post('/api/helper',{body:sibling})).status,200);
  assert.equal((await post('/api/chat',{text:'Retry',steer})).status,400);
  assert.equal((await post('/api/helper',{body})).status,200);
  assert.equal((await post('/api/chat',{text:'Retry',steer})).status,400);
  steer={...steer,scope:(await get('/api/build-plan')).steering_scope};
  assert.equal((await post('/api/chat',{text:'Retry',steer:{...steer,cells:[...steer.cells,'4,64,0']}})).status,400);
  assert.equal((await post('/api/chat',{text:'Retry',steer})).status,200);
  assert.equal((await post('/api/chat',{text:'Retry',steer})).status,400);
  await until(()=>requests.length===1);
  assert.match(requests[0],/"cells":\["0,64,0","1,64,0"\]/);
  await action('mc.place',{x:2,y:64,z:0,block:'minecraft:stone'});
  assert.equal((await post('/api/chat',{text:'Steer',steer:{...steer,mode:'steer'}})).status,400);
  adapter.gone(adapter.latest,sibling);
  await until(()=>!sidecar.view.bodies.some(row=>row.body===sibling));
  assert.equal((await get('/api/overview')).bodies.length,1);
  assert.equal(requests.length,1);
});

for (const race of ['shutdown', 'startup cleanup']) test(`native HUD clear survives held RCON during ${race}`, async t => {
  const first = bodyId(1), second = bodyId(2);
  const adapter = await endpoint(t, { bodies: [first, second] }), { fixture, env } = await hudEndpoint(t);
  const boot = Promise.withResolvers();
  let firstBoots = 0;
  const runtime = await launchWithAdapter(t, adapter, ({ stateRoot }) => ({
    async boot() { if (stateRoot.endsWith(first) && ++firstBoots === 2) await boot.promise; },
    close() {}, trace: () => [], async event() {},
  }), { env });
  await until(() => runtime.deck.isLive(second));
  const clear = `helper hud ${first} clear`;
  await until(() => fixture.commands.includes(clear));
  runtime.deck.voiceHud({ state: 'listening', turn: 'held-clear' });
  await until(() => fixture.commands.at(-1)?.endsWith('🎙️ [->Pip] ▌'));
  if (race === 'startup cleanup') {
    const ws = adapter.latest, message = structuredClone(appearance);
    Object.assign(message.params, { body: first, seq: ++ws.seq, at: Date.now() });
    message.params.data.name = 'Replacement';
    ws.send(JSON.stringify(message));
    await until(() => firstBoots === 2);
  }
  const before = fixture.commands.filter(command => command === clear).length;
  fixture.holdAuth = true;
  const selecting = runtime.deck.controls.selectHelper(second);
  const selected = race === 'shutdown' ? assert.rejects(selecting, /Helper unavailable/) : selecting;
  let closing, closed = false;
  try {
    await until(() => fixture.releaseAuth);
    if (race === 'shutdown') {
      closing = runtime.deck.close().then(() => { closed = true; });
      await tick();
      assert.equal(closed, false, 'shutdown waits for the clear started by selection');
    } else {
      boot.reject(Error('replacement boot failed'));
      await until(() => !runtime.deck.products.has(first));
    }
    assert.equal(fixture.commands.filter(command => command === clear).length, before);
  } finally {
    boot.resolve();
    fixture.releaseAuth?.();
    await selected;
    await closing;
  }
  assert.equal(fixture.commands.filter(command => command === clear).length, before + 1);
});
// Real loopback HTTP + NativeProduct orchestration; deferred guest stands in for Slow build.
test('switching during a Slow build preserves its turn and routes fresh chat/voice to next helper', {timeout:5000}, async t => {
  const adapter=await endpoint(t), pip=bodyId(1), dot=bodyId(2);
  const announce=adapter.announce;
  adapter.announce=(ws,body)=>{announce(ws,body);if(body===pip)announce(ws,dot);};
  const build=Promise.withResolvers(), events=[];
  t.after(()=>build.resolve());
  const runtime=await launchWithAdapter(t,adapter,({stateRoot})=>{
    const body=stateRoot.split('/').at(-1);
    return {boot:async()=>{},close(){},trace:()=>[],async event(_guest,event){
      events.push([body,event.kind,event.payload.intent]);
      if(body===pip && event.kind==='user.request')await build.promise;
    }};
  });
  await until(()=>runtime.sidecar.view.bodies.length===2);
  assert.equal((await runtime.post('/api/chat',{text:'Build a 50x50 house'})).status,200);
  await until(()=>runtime.deck.products.get(pip)?.turnBusy);
  const product=runtime.deck.products.get(pip),epoch=product.epoch;
  const voice=runtime.deck.controls.captureVoiceChat();
  assert.equal((await runtime.post('/api/helper',{body:dot})).status,200);
  assert.equal(runtime.sidecar.view.status.body,dot);
  assert.equal(product.turnBusy,true);
  assert.equal(product.epoch,epoch);
  assert.equal(product.closed,false);
  assert.throws(()=>voice('Old recording'),/discarded transcript/);
  assert.equal((await runtime.post('/api/chat',{text:'Hello next helper'})).status,200);
  await until(()=>events.some(([body,kind])=>body===dot && kind==='user.request'));
  assert.equal((await runtime.deck.controls.captureVoiceChat()('Fresh voice')).accepted,true);
  await until(()=>events.some(([body,kind,text])=>body===dot && kind==='user.request' && text==='Fresh voice'));
  const dotProduct=runtime.deck.products.get(dot);
  await until(()=>!dotProduct.turnBusy);
  // Idle Dot's direct controls remain usable while Pip builds.
  adapter.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
    result:{status:'done',code:'queried',note:'',evidence:{what:'inventory',inventory:[]}}}));
  assert.equal(runtime.deck.controls.action('mc.query',{what:'inventory'}).accepted,true);
  assert.equal(product.turnBusy,true);
  // Selecting the busy helper must not wait for its idle promise either.
  const back=await runtime.post('/api/helper',{body:pip});
  assert.equal(back.status,200,JSON.stringify(back.data));
  assert.equal(product.turnBusy,true);
  assert.equal(events.some(([,kind])=>kind==='host.cancel'),false);
  assert.equal(adapter.applications.some(f=>f.method==='mc.stop'),false);
  build.resolve();
  await until(()=>!product.turnBusy);
  assert.equal(product.epoch,epoch);
});

test('revoked inference credential has a typed zero-step terminal in UI and trace', async t => {
  const adapter = await endpoint(t), capture = [];
  const runtime = await launchWithAdapter(t, adapter, hostFactory(capture), { modelPort: {
    probe: async () => 'credential_rejected',
    dispatch: async m => ({ kind: 'llm.reply', correlation_id: m.correlation_id,
      payload: { error: { code: 'CREDENTIAL_REJECTED', message: 'Never export provider body' } } }),
  } });
  const response = await runtime.post('/api/chat', { text: 'Build a tower' });
  assert.equal(response.status, 200);
  await until(() => runtime.sidecar.view.status.last_terminal?.terminal.reason === 'credential_rejected');
  const terminal = runtime.sidecar.view.status.last_terminal;
  assert.equal(terminal.id, response.data.id);
  assert.deepEqual(terminal.terminal, { reason: 'credential_rejected', provider_route: 'host-configured' });
  assert.equal(adapter.applications.length, 0);
  const trace = await (await fetch(runtime.origin + '/api/trace')).json();
  assert.ok(trace.entries.some(e => e.kind === 'terminal' || JSON.stringify(e).includes('credential_rejected')));
  assert.doesNotMatch(JSON.stringify(trace), /Never export provider body/);
  const health = await fetch(runtime.origin + '/health');
  assert.equal(health.status, 503);
  assert.equal((await health.json()).inference_status, 'credential_rejected');
});

test('companion bootstrap failure remains diagnosable before and after a zero-step turn', async t => {
  const adapter = await endpoint(t);
  const runtime = await launchWithAdapter(t, adapter, () => ({
    boot: async () => { throw Error('private bootstrap detail'); }, close() {}, trace: () => [],
  }), { modelPort: { probe: async () => 'authenticated', dispatch: async () => { throw Error('unavailable'); } } });
  const before = await fetch(runtime.origin + '/health');
  assert.equal(before.status, 503);
  assert.deepEqual((await before.json()).dependencies, { fabric_adapter: 'ready', helper: 'ready', companion: 'missing' });
  const result = await runtime.post('/api/chat', { text: 'Build a tower' });
  assert.equal(result.status, 400);
  assert.equal(runtime.sidecar.view.status.last_terminal.terminal.reason, 'bootstrap_timeout');
  assert.equal(adapter.applications.length, 0);
});

test('dependency-backed health is ready only with bound helper, companion and authenticated inference', async t => {
  const adapter = await endpoint(t); let probes = 0;
  const runtime = await launchWithAdapter(t, adapter, hostFactory([]), { modelPort: {
    probe: async () => { probes++; return 'authenticated'; }, dispatch: async () => { throw Error('unused'); },
  } });
  const health = async () => (await fetch(runtime.origin + '/health')).json();
  assert.deepEqual(await health(), { status: 'ready', dependencies: { fabric_adapter: 'ready', helper: 'ready', companion: 'ready' },
    inference_route: 'host-configured', inference_status: 'authenticated' });
  const count = probes;
  await health(); await health();
  assert.equal(probes, count, 'idle polls reuse authenticated probe within five seconds');
  adapter.gone(adapter.latest, bodyId(1));
  await until(() => !runtime.deck.isLive(bodyId(1)));
  assert.equal((await health()).status, 'degraded');
  assert.equal((await health()).dependencies.helper, 'missing');
});

test('selecting an idle helper republishes its inspector context through overview', async t => {
  const first = bodyId(1), second = bodyId(2);
  const adapter = await endpoint(t,{bodies:[first,second]});
  const runtime = await launchWithAdapter(t,adapter,() => ({
    boot:async () => {},close() {},trace: () => [],async event() {},
  }));
  const overview = async () => (await fetch(runtime.origin + '/api/overview')).json();
  assert.equal((await overview()).native.body,first);
  for (const target of [second,first]) {
    assert.equal((await runtime.post('/api/helper',{body:target})).status,200);
    const snapshot = await overview();
    assert.equal(snapshot.status.body,target);
    assert.equal(snapshot.native.body,target);
  }
});