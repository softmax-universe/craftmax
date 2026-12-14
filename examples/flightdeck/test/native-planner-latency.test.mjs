// In-process/provider-boundary regression, not live latency or Paper proof.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import { plannerMessages, PLANNER_PROMPT_BYTES } from '../native-planner-prompt.mjs';
import { NativeProduct, NATIVE_DECISION_SCHEMA, nativeModelPortFromConfig } from '../native-product.mjs';
import { createUsageLogger } from '../../../minds/model-port/usage.js';
import { recordingKey } from '../../../minds/model-port/port.js';
const catalog = JSON.parse(readFileSync(new URL('../../../coglets/minecraft-product/catalog.json', import.meta.url)));
const policySource = readFileSync(new URL('../../../coglets/minecraft-product/src/lib.rs', import.meta.url), 'utf8');
const instruction = policySource.split('\"instruction\": concat!(')[1].split('        ),')[0].split('\n')
  .map(line => line.trim()).filter(line => line.startsWith('\"')).map(line => JSON.parse(line.replace(/,$/, ''))).join('');
const base = { instruction, catalog,
  output: { reply: 'Acknowledge on round 1' }, finish: 'Never invent completion', round: 1,
  owner_request: 'Build a house', active_request: 'Build a house', command_owner_snapshot: { target: 'house' },
  observation_wire_json: '{"ground":64}', adapter_receipts_json: [] };

test('concurrent steering preserves adjustment order across held observation commit', async () => {
  const product = Object.create(NativeProduct.prototype);
  let release, entered;
  const held = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const seen = [];
  Object.assign(product, { steering: [], outputs: [], activeGoal: 'Build', epoch: 1,
    turnBusy: true, requestCommitted: true, turnCorrelation: '1'.repeat(32),
    check() {}, async flushObservation() { entered(); await held; },
    async native(_guest, _source, _kind, payload, _correlation, goal) { seen.push({ text: payload.text, goal }); } });
  const first = product.steer('first');
  const drain = product.steeringFlush, firstGoal = product.activeGoal;
  await started;
  const second = product.steer('second');
  assert.equal(product.steeringFlush, drain, 'one drain owns adjustment order');
  release();
  await Promise.all([first, second]);
  assert.deepEqual(seen, [{ text: 'first', goal: firstGoal }, { text: 'second', goal: product.activeGoal }]);
});

test('custom JSON values retain prompt-only compatibility', () => {
  for (const prompt of ['null', '42', '"custom text"', '[1,2]', '{"custom":true}'])
    assert.deepEqual(plannerMessages(prompt, {}), { prompt, userPrompt: prompt });
});

test('capabilities, learned skills and Factory guidance change only user context', () => {
  const a = plannerMessages(JSON.stringify(base), {});
  const b = plannerMessages(JSON.stringify({ ...base, catalog: { ...catalog, skills: [
    { ...catalog.skills[0], factory_guidance: 'New guidance' },
    { id: 'learned-test', op: 'learned.recipe', description: 'learned recipe' },
  ] } }), {});
  assert.equal(a.systemPrompt, b.systemPrompt);
  assert.notEqual(a.userPrompt, b.userPrompt);
  assert.match(b.userPrompt, /New guidance/);
});

test('budget includes final provider required fields at the boundary', () => {
  const schema = { type: 'object', properties: { reply: { type: 'string' }, action: { type: 'null' } }, required: [] };
  assert.throws(() => plannerMessages(JSON.stringify('x'.repeat(PLANNER_PROMPT_BYTES - 100)), { ...schema, properties: Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['field' + i, { type: 'string' }])) }), /budget/);
  const doc = { ...base, adapter_receipts_json: ['old'.repeat(16000), 'latest'] };
  const result = plannerMessages(JSON.stringify(doc), schema);
  const wireSchema = { ...schema, required: Object.keys(schema.properties) };
  assert.ok(Buffer.byteLength(result.systemPrompt + result.userPrompt + JSON.stringify(wireSchema)) < PLANNER_PROMPT_BYTES);
});

test('50 skills, 50 timeline entries and 20 builds remain below 64KB including schema; evict oldest deterministically', () => {
  const doc = { ...base, adapter_receipts_json: Array.from({ length: 50 }, (_, i) => `${i}:` + 'r'.repeat(1000)),
    recent_timeline: { entries: Array.from({ length: 50 }, (_, i) => ({ text: `${i}:` + 't'.repeat(500) })) },
    world_memory: { builds: Array.from({ length: 20 }, (_, i) => ({ name: `build-${i}`, note: 'b'.repeat(100) })) } };
  const skills = Array.from({ length: 50 }, (_, i) => ({ id: `skill-${i}`, description: 'A skill', requires: ['mc.place'], data: 'blob'.repeat(5000) }));
  const input = JSON.stringify(doc), result = plannerMessages(input, NATIVE_DECISION_SCHEMA, skills);
  const total = Buffer.byteLength(result.systemPrompt + result.userPrompt + JSON.stringify(NATIVE_DECISION_SCHEMA));
  assert.ok(total < PLANNER_PROMPT_BYTES, String(total));
  assert.deepEqual(result, plannerMessages(input, NATIVE_DECISION_SCHEMA, skills));
  const user = JSON.parse(result.userPrompt);
  assert.ok(user.adapter_receipts_json.at(-1).startsWith('49:'));
  assert.ok(user.recent_timeline.entries.at(-1).text.startsWith('49:'));
  assert.equal(user.command_owner_snapshot.target, 'house');
  assert.equal(user.observation_wire_json, base.observation_wire_json);
  assert.equal(user.skill_memory.length, 50);
  assert.equal('data' in user.skill_memory[0], false);
  assert.equal(doc.adapter_receipts_json.length, 50, 'projection cannot mutate guest evidence');
  assert.throws(() => plannerMessages(JSON.stringify({ ...base, observation_wire_json: 'x'.repeat(PLANNER_PROMPT_BYTES) }), {}), /essential context/);
});

test('dense state samples fit beside latest receipt without losing mandatory grounding', () => {
  const observation = { method: 'mc.state', params: { body: 'h_pip', data: {
    pos: { x: 0, y: 70, z: 0 }, owner: { player: 'p_owner', online: true },
    scan: Array.from({ length: 190 }, (_, x) => ({ pos: { x, y: 69, z: 0 }, block: 'minecraft:stone' })),
    near: [], entities: [],
  } } };
  const wire = JSON.stringify(observation), receipt = JSON.stringify({ source: 'adapter', result: { status: 'done', code: 'queried', evidence: { note: 'r'.repeat(7900) } } });
  const input = JSON.stringify({ ...base, architecture_guidance: 'g'.repeat(25000), observation_wire_json: wire, adapter_receipts_json: [receipt] });
  const result = plannerMessages(input, NATIVE_DECISION_SCHEMA);
  const user = JSON.parse(result.userPrompt), state = JSON.parse(user.observation_wire_json);
  assert.ok(Buffer.byteLength(result.systemPrompt + result.userPrompt + JSON.stringify(NATIVE_DECISION_SCHEMA)) < PLANNER_PROMPT_BYTES);
  assert.equal(state.params.data.truncated, true);
  assert.deepEqual(state.params.data.pos, observation.params.data.pos);
  assert.deepEqual(state.params.data.owner, observation.params.data.owner);
  assert.ok(state.params.data.scan.length > 0 && state.params.data.scan.length < observation.params.data.scan.length);
  assert.equal(user.adapter_receipts_json[0], receipt);
  assert.equal(JSON.parse(input).observation_wire_json, wire);
});

test('multi-episode landmarks, advisory plans and a single large receipt fit without changing evidence', () => {
  const receipt = { op: 'mc.query', prompt_summary: 'Observed the site, not completed the build',
    outcome: { source: 'adapter', result: { status: 'done', code: 'queried', summary: 'Site sampled',
      evidence: { samples: '雪'.repeat(30000) } } } };
  const doc = { ...base,
    world_memory: { builds: Array.from({ length: 10 }, (_, i) => ({ name: `episode-${i}` })),
      landmarks: Array.from({ length: 30 }, (_, i) => ({ name: `landmark-${i}`, notes: '木'.repeat(2000) })) },
    build_plan: { kind: 'site_plan', advisory: true, request: 'Build a house',
      anchor: { x: 1, y: 64, z: 2 }, dimensions: { width: 9, depth: 11 },
      zones: ['detail'.repeat(15000)] },
    finishing_plan: { kind: 'finishing_pass', brief: { notes: 'detail'.repeat(15000) } },
    adapter_receipts_json: [JSON.stringify(receipt)] };
  const input = JSON.stringify(doc);
  const result = plannerMessages(input, NATIVE_DECISION_SCHEMA);
  const user = JSON.parse(result.userPrompt);
  const wireSchema = { ...NATIVE_DECISION_SCHEMA, required: Object.keys(NATIVE_DECISION_SCHEMA.properties) };
  assert.equal(PLANNER_PROMPT_BYTES, 64000);
  assert.ok(Buffer.byteLength(result.systemPrompt + result.userPrompt + JSON.stringify(wireSchema)) < PLANNER_PROMPT_BYTES);
  assert.ok(user.world_memory.landmarks.length < doc.world_memory.landmarks.length);
  assert.deepEqual(user.build_plan.anchor, doc.build_plan.anchor);
  assert.deepEqual(user.build_plan.dimensions, doc.build_plan.dimensions);
  assert.equal(user.build_plan.zones, undefined);
  assert.equal(user.build_plan.truncated, true);
  assert.equal(user.finishing_plan.brief, undefined);
  const compact = JSON.parse(user.adapter_receipts_json[0]);
  assert.equal(compact.op, receipt.op);
  assert.equal(compact.prompt_summary, receipt.prompt_summary);
  assert.equal(compact.outcome.source, 'adapter');
  assert.equal(compact.outcome.result.status, 'done');
  assert.equal(compact.outcome.result.code, 'queried');
  assert.equal(compact.outcome.result.summary, 'Site sampled');
  assert.equal(compact.truncated, true);
  assert.deepEqual(user.command_owner_snapshot, base.command_owner_snapshot);
  assert.equal(user.observation_wire_json, base.observation_wire_json);
  assert.equal(user.active_request, base.active_request);
  assert.equal(JSON.stringify(doc), input);
  assert.deepEqual(result, plannerMessages(input, NATIVE_DECISION_SCHEMA));
});

test('last oversized landmark is optional and newest landmarks survive oldest-first eviction', () => {
  const landmarks = Array.from({ length: 30 }, (_, i) => ({ name: `landmark-${i}`, notes: '木'.repeat(2000) }));
  const user = JSON.parse(plannerMessages(JSON.stringify({ ...base, world_memory: { landmarks } }), NATIVE_DECISION_SCHEMA).userPrompt);
  assert.ok(user.world_memory.landmarks.length > 0 && user.world_memory.landmarks.length < landmarks.length);
  assert.deepEqual(user.world_memory.landmarks, landmarks.slice(-user.world_memory.landmarks.length));
  const single = JSON.parse(plannerMessages(JSON.stringify({ ...base, world_memory: { landmarks: [{ notes: '木'.repeat(30000) }] } }), NATIVE_DECISION_SCHEMA).userPrompt);
  assert.deepEqual(single.world_memory.landmarks, []);
});

test('oversized latest receipt projections preserve terminal truth for supported JSON envelopes', () => {
  for (const status of ['done', 'partial', 'uncertain', 'timed_out', 'refused']) {
    const result = { status, code: 'observed_code', summary: 'Not proof of full completion',
      evidence: { completed: 3, changed: 2, skipped: [{ code: 'blocked' }], samples: 'r'.repeat(90000) } };
    for (const receipt of [{ op: 'mc.fill', result }, { op: 'mc.fill', outcome: { source: 'adapter', result } }, { op: 'mc.fill', ...result }]) {
      const raw = JSON.stringify(receipt);
      const user = JSON.parse(plannerMessages(JSON.stringify({ ...base, adapter_receipts_json: [raw] }), NATIVE_DECISION_SCHEMA).userPrompt);
      const projected = JSON.parse(user.adapter_receipts_json[0]);
      const outcome = projected.outcome?.result ?? projected.result ?? projected;
      assert.equal(projected.op, 'mc.fill');
      assert.equal(outcome.status, status);
      assert.equal(outcome.code, result.code);
      assert.equal(outcome.summary, result.summary);
      assert.equal(outcome.evidence.completed, 3);
      assert.equal(outcome.evidence.changed, 2);
      assert.equal(outcome.evidence.skipped_samples, 1);
      assert.equal(outcome.evidence.truncated, true);
    }
  }
  for (const raw of ['not-json'.repeat(10000), JSON.stringify({ op: 'mc.query', summary: 's'.repeat(90000) })])
    assert.throws(() => plannerMessages(JSON.stringify({ ...base, adapter_receipts_json: [raw] }), {}), /essential context/);
});

test('bounded native timeout receipt retains exact action and verification geometry under pressure', () => {
  const args = { x: 1, y: 64, z: 2, x2: 5, y2: 68, z2: 6, block: 'minecraft:stone' };
  const receipt = { op: 'mc.fill_area', action_id: 'a'.repeat(32), args_json: JSON.stringify(args),
    outcome: { source: 'adapter', result: { status: 'timed_out', code: 'deadline',
      evidence: { changed: Array.from({ length: 100 }, (_, x) => ({ x, y: 64, z: 2 })), completed: 2 } } } };
  assert.ok(Buffer.byteLength(JSON.stringify(receipt.outcome)) <= 8192, 'real native outcome bound');
  const baseline = plannerMessages(JSON.stringify(base), NATIVE_DECISION_SCHEMA);
  const schema = { ...NATIVE_DECISION_SCHEMA, required: Object.keys(NATIVE_DECISION_SCHEMA.properties) };
  const used = Buffer.byteLength(baseline.systemPrompt + baseline.userPrompt + JSON.stringify(schema));
  const input = JSON.stringify({ ...base, architecture_guidance: 'g'.repeat(PLANNER_PROMPT_BYTES - used - 1000),
    adapter_receipts_json: [JSON.stringify(receipt)] });
  const result = plannerMessages(input, NATIVE_DECISION_SCHEMA);
  const projected = JSON.parse(JSON.parse(result.userPrompt).adapter_receipts_json[0]);
  assert.equal(projected.truncated, true);
  assert.equal(projected.action_id, receipt.action_id);
  assert.equal(projected.args_json, receipt.args_json);
  assert.deepEqual(JSON.parse(projected.args_json), args);
  assert.equal(projected.outcome.result.status, 'timed_out');
  assert.equal(projected.outcome.result.code, 'deadline');
});

test('system prefix stays byte-identical across rounds/turns through the real model port and SSE request; cached usage is metered', async () => {
  const calls = [], rows = [];
  const meter = createUsageLogger({ timers: false, log() {} });
  const port = await nativeModelPortFromConfig({ env: { OPENAI_API_KEY: 'test-only', LLM_MODEL: 'test' },
    usageLogger: { record(value) { rows.push(meter.record(value)); }, snapshot: meter.snapshot },
    fetchImpl: async (_, options) => {
      calls.push(JSON.parse(options.body));
      const decision = { action: null, reply: 'Acknowledged', disposition: 'needs_help' };
      return new Response(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: JSON.stringify(decision) } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 800 }, completion_tokens: 10 } })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    } });
  for (const [round, owner_request] of [[1, 'Build a house'], [2, 'Build a house'], [1, 'Build a tower']]) {
    const fields = plannerMessages(JSON.stringify({ ...base, round, owner_request }), NATIVE_DECISION_SCHEMA);
    const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: 'test', payload: { purpose: 'native-minecraft-plan', ...fields, schema: NATIVE_DECISION_SCHEMA } });
    assert.ok(reply.payload.reply);
  }
  assert.deepEqual(calls.map(c => c.messages.map(m => m.role)), Array(3).fill(['system', 'user']));
  assert.equal(calls[0].messages[0].content, calls[1].messages[0].content);
  assert.equal(calls[0].messages[0].content, calls[2].messages[0].content);
  assert.notEqual(calls[0].messages[1].content, calls[1].messages[1].content);
  assert.equal(calls[0].reasoning_effort, 'low');
  assert.equal(rows[0].cached_tokens, 800);
  assert.equal(port.usageTotals().cached_tokens, 2400);
  const request = { purpose: 'test', prompt: 'legacy', schema: {} };
  assert.notEqual(recordingKey(request), recordingKey({ ...request, systemPrompt: 'policy', userPrompt: 'legacy' }));
});

test('fresh observation preflight flushes memory once, overlaps lookup with admission, and dispatches in under 100ms', async t => {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = () => assert.fail('no world action');
  let emit, memoryCalls = 0, observationCalls = 0, lookupDone = false, admittedWhileLookup = false, dispatchedAt;
  let resolveLookup;
  const lookup = new Promise(resolve => { resolveLookup = resolve; });
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { async dispatch(message) {
      dispatchedAt = performance.now();
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: { action: null } } };
    } }, createHost(options) { emit = options.onOutput; return { close() {}, trace: () => [], async event(guest, event) {
      if (event.kind === 'world.observation') observationCalls++;
      if (event.kind === 'user.request') {
        await Promise.resolve();
        admittedWhileLookup = !lookupDone;
        lookupDone = true; resolveLookup({ skills: [] });
        emit({ guest, type: 'llm.complete', request: { id: '1'.repeat(32), correlation_id: event.correlation_id,
          model: 'minecraft-planner', input: { prompt: JSON.stringify(base) } } });
      }
    } }; } });
  t.after(() => product.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  product.observation = JSON.stringify({ method: 'mc.state', params: { data: { x: 1 } } });
  await product.flushObservation('0'.repeat(32));
  // Same observed data, newer wire sequence: no forced round trip when fresh.
  product.observation = JSON.stringify({ method: 'mc.state', seq: 2, params: { data: { x: 1 } } });
  product.flushMemory = async () => { memoryCalls++; };
  const originalLookup = product.coworldMemory.lookupSkills.bind(product.coworldMemory);
  product.hasCoworldMemory = true;
  product.coworldMemory.lookupSkills = async (...args) => {
    const result = await originalLookup(...args);
    assert.equal(result.source, 'local');
    await lookup;
    return result;
  };
  const start = performance.now();
  await product.chat('Build a house');
  assert.ok(dispatchedAt - start < 100, `preflight ${dispatchedAt - start}ms`);
  assert.equal(memoryCalls, 1);
  assert.equal(observationCalls, 1);
  assert.equal(admittedWhileLookup, true);
  product.observationCommittedAt = performance.now() - 2001;
  await product.flushObservation('0'.repeat(32));
  assert.equal(observationCalls, 2, 'later rounds also refresh aged unchanged samples');
  product.observation = JSON.stringify({ method: 'mc.state', params: { data: { x: 2 } } });
  await product.flushObservation('0'.repeat(32), { force: true });
  assert.equal(observationCalls, 3, 'changed data always commits even within 2 seconds');
});