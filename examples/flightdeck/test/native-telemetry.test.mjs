// Live native Coglet telemetry: coglet list, bus hops, Fast/Slow context and Factory queue.
// Pure Node: fake committed host and model, not Wasm/live-model/Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { actionOutcome } from '../outcome.mjs';
import { Sidecar } from '../sidecar.mjs';
import { NativeProduct } from '../native-product.mjs';
import { NativeTelemetry, NATIVE_COGLETS } from '../native-telemetry.mjs';

const corr = '1'.repeat(32), requestId = '2'.repeat(32), actionId = '3'.repeat(32), ticket = 'a'.repeat(32);
const stateWire = JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: {
  pos: { x: 1.26, y: 64, z: 3 }, hp: 18, owner: { player: 'p_owner', online: true, pos: { x: 4.26, y: 64, z: 7 } } } } });

function fixture(clock = () => 1_800_000_000_000, extra = {}) {
  const sidecar = new Sidecar();
  const telemetry = new NativeTelemetry({ emit: (type, data) => sidecar.emit(type, data), body: () => 'h_pip', outcome: actionOutcome, clock,
    xray: () => ({ total: { estimate: { count: 900 } }, layers: [
      { id: 'L1', title: 'Policy', size: { estimate: { count: 300 } } }, { id: 'L3', title: 'Command', available: false }] }), ...extra });
  return { sidecar, telemetry };
}
const coglet = (sidecar, name) => sidecar.view.coglets.find(item => item.name === name);

test('goal titles unwrap resolved concierge intent on every writer, retaining raw planner input', () => {
  const { sidecar, telemetry } = fixture();
  const title = 'Dig the requested 5-by-5 hole, 20 tiles deep.';
  const raw = `Five. by 5, 20. 20 tiles deep.\n[Fast concierge start] ${title}\nContext hint: Owner clarified depth`;
  const check = () => {
    assert.equal(sidecar.view.goals[0].title, title);
    assert.equal(sidecar.view.native.slow_loop.active_goal.title, title);
    assert.equal(coglet(sidecar, 'product').internal.context.active_goal, title);
  };
  telemetry.goal('h_pip', raw, corr); check();
  telemetry.goal('h_pip', 'raw fragment', corr);
  telemetry.plannerRequest('h_pip', JSON.stringify({ active_request: raw }));
  telemetry.publish(); check();
  assert.equal(telemetry.plannerInput('h_pip').active_request, raw);
  telemetry.acceptedGoal('h_pip', { goal_title: raw }, corr); check();
  for (const mode of ['steer','cancel']) {
    telemetry.goal('h_pip', raw.replace('concierge start', `concierge ${mode}`), corr); check();
  }
  telemetry.goal('h_pip', 'Build a house\nContext hint: not a title', corr);
  assert.equal(sidecar.view.goals[0].title, 'Build a house');
  telemetry.goal('h_pip', 'Yes, exactly', corr);
  assert.equal(sidecar.view.goals[0].title, 'Build a house');
});

test('ready publishes every native coglet with health, status and structured internals', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.start();
  assert.equal(coglet(sidecar, 'deck').health, 'healthy');
  assert.equal(coglet(sidecar, 'fast').health, 'starting');
  telemetry.ready('rev1');
  for (const { name } of NATIVE_COGLETS) assert.ok(coglet(sidecar, name), name);
  for (const name of ['fast', 'slow', 'face', 'factory', 'product', 'memory'])
    assert.deepEqual([coglet(sidecar, name).health, coglet(sidecar, name).status], ['healthy', 'ready']);
  assert.equal(coglet(sidecar, 'fast').code_revision, 'rev1');
  assert.equal(coglet(sidecar, 'factory').class, 'Factory');
  assert.equal(coglet(sidecar, 'memory').class, 'Memory');
  assert.equal(typeof coglet(sidecar, 'slow').internal.state.calls, 'number');
  telemetry.closed();
  assert.equal(coglet(sidecar, 'fast').health, 'stopped');
});

test('bus hops carry from/to/kind/summary/rounded ms and update call counts, p95 and inbox', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.ready();
  for (const ms of [1.4, 2.2, 3.9, 40.6]) telemetry.hop('deck', 'slow', 'user.request', 'build a house', { ms, correlation_id: 'c1' });
  const hops = sidecar.view.recent_events.filter(event => event.type === 'bus' && event.data.event?.type === 'user.request');
  assert.equal(hops.length, 4);
  assert.deepEqual([hops[3].data.event.ms, hops[3].data.publisher, hops[3].data.event.to, hops[3].data.event.from],
    [41, 'deck', 'slow', 'deck']);
  assert.equal(hops[3].data.event.summary, 'build a house');
  const slow = coglet(sidecar, 'slow');
  assert.equal(slow.calls, 4);
  assert.equal(slow.p95_ms, 41);
  assert.equal(slow.internal.inbox[0].from, 'deck');
  assert.equal(slow.internal.inbox[0].kind, 'user.request');
  assert.equal(coglet(sidecar, 'deck').internal.outbox[0].to, 'slow');
  // A failure degrades the callee and tags the hop as an error for the bus filter.
  telemetry.hop('deck', 'slow', 'user.request', 'boom', { ms: 1, ok: false, error: 'refused' });
  assert.equal(coglet(sidecar, 'slow').health, 'degraded');
  assert.equal(coglet(sidecar, 'slow').errors, 1);
});

test('failed guest recovers on a fresh committed event without losing error history', () => {
  const { sidecar, telemetry } = fixture(); telemetry.ready();
  telemetry.guestEvent({guest:'product',from:'deck',kind:'host.cancel',ok:false,error:'deadline exceeded'});
  assert.equal(coglet(sidecar,'product').health,'failed');
  assert.equal(coglet(sidecar,'product').status,'failed');
  const errors = coglet(sidecar,'product').errors;
  telemetry.guestEvent({guest:'product',from:'deck',kind:'user.request',ok:true});
  assert.equal(coglet(sidecar,'product').health,'healthy');
  assert.equal(coglet(sidecar,'product').status,'ready');
  assert.equal(coglet(sidecar,'product').internal.state.last_error,'deadline exceeded');
  assert.equal(coglet(sidecar,'product').errors,errors);
  telemetry.closed();
  telemetry.hop('deck','product','queued','not a restart');
  assert.equal(coglet(sidecar,'product').health,'stopped');
});

test('unchanged projections are not re-emitted', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.ready();
  const before = sidecar.sequence;
  telemetry.publish(); telemetry.publish();
  assert.equal(sidecar.sequence, before);
});

test('Fast and Slow loop context snapshots follow observation, plan, action and receipt', () => {
  let now = 1_800_000_000_000;
  const { sidecar, telemetry } = fixture(() => now);
  telemetry.ready();
  telemetry.observation('h_pip', stateWire);
  telemetry.goal('h_pip', 'come here', corr);
  telemetry.plannerRequest('h_pip', JSON.stringify({ instruction: 'Use receipts', catalog: [{ id: 'come' }],
    owner_request: 'come here', observation_wire_json: stateWire, adapter_receipts_json: [] }));
  telemetry.planned('h_pip', JSON.stringify({ reply: 'On my way', action: { skill: 'come', args_json: '{}' } }), 812.4);
  telemetry.actionStart('h_pip', { id: actionId, op: 'mc.goto', args: { x: 1 } });
  let { fast_loop: fast, slow_loop: slow } = sidecar.view.native;
  assert.equal(fast.active_op.op, 'mc.goto');
  assert.deepEqual(fast.motion.position, { x: 1.3, y: 64, z: 3 });
  assert.equal(fast.motion.owner_distance, 5);
  assert.equal(fast.tick_budget.state, 'running');
  assert.equal(slow.active_goal.title, 'come here');
  assert.equal(slow.plan.action.skill, 'come');
  assert.equal(slow.plan.model_ms, 812);
  assert.deepEqual(slow.prompt_xray.layers.map(layer => [layer.id, layer.available]),
    [['L1', true], ['L2', true], ['L3', true], ['L4', true], ['L5', true]]);
  assert.equal(slow.prompt_xray.source, 'native planner input');
  telemetry.modelUsage('h_pip', { calls: 2, prompt_tokens: 1000, cached_tokens: 800 });
  assert.deepEqual(sidecar.view.native.slow_loop.model_usage, { calls: 2, input_count: 1000, cached_count: 800 });
  assert.match(slow.prompt_xray.layers[0].content, /Use receipts/);
  assert.equal(telemetry.plannerInput('h_pip').owner_request, 'come here');
  assert.equal(telemetry.plannerInput('h_other'), null);
  telemetry.clearPlannerInput('h_pip');
  assert.equal(telemetry.plannerInput('h_pip'), null);
  telemetry.plannerRequest('h_pip', JSON.stringify({owner_request:'fresh request'}));
  assert.equal(telemetry.plannerInput('h_pip').owner_request,'fresh request');
  assert.equal(Object.hasOwn(sidecar.view.native.slow_loop, 'input'), false, 'raw planner input is not broadcast');
  assert.equal(slow.prompt_xray.layers[2].content, 'come here');
  assert.ok(slow.prompt_xray.layers.every(layer => layer.size_est > 0));
  assert.match(slow.observations[0].summary, /hp 18/);
  assert.equal(coglet(sidecar, 'fast').internal.context.active_op, 'mc.goto');
  now += 50;
  telemetry.actionResult('h_pip', { id: actionId, op: 'mc.goto', ms: 1200.6,
    receipt: { id: 'w', source: 'adapter', result: { status: 'done', code: 'arrived' } } });
  telemetry.turnEnded('h_pip', corr, 'done');
  ({ fast_loop: fast, slow_loop: slow } = sidecar.view.native);
  assert.equal(fast.active_op, null);
  assert.deepEqual(fast.receipts.map(r => [r.op, r.status, r.ms]), [['mc.goto', 'done', 1201]]);
  assert.deepEqual([fast.tick_budget.state, fast.tick_budget.used_ms, fast.tick_budget.pct], ['idle', 1201, 12]);
  assert.equal(slow.active_goal.status, 'done');
  const hops = sidecar.view.recent_events.filter(event => event.type === 'bus').map(event => event.data.event);
  assert.ok(hops.some(h => h.from === 'product' && h.to === 'fast' && h.type === 'primitive.start'));
  assert.ok(hops.some(h => h.from === 'fast' && h.to === 'paper' && h.type === 'mc.goto' && h.ms === 1201));
});

test('Factory records project a task list, progress, results queue and capability gap tickets', () => {
  const gaps = [{ id: 'cap-' + 'b'.repeat(64), op: 'mc.sleep', body: 'h_pip', title: 'Add capability mc.sleep',
    missing_primitive: { op: 'mc.sleep', code: 'not_advertised' } }];
  const { sidecar, telemetry } = fixture(undefined, { factoryTickets: () => gaps });
  telemetry.ready();
  const request = { goal: 'Add mc.sleep', target: 'adapter' };
  telemetry.factoryRecord(ticket, { state: 'queued', request, completion: null, failure: null }, 2.2);
  let factory = sidecar.view.native.factory;
  assert.deepEqual(factory.counts, { queued: 2, running: 0, done: 0, failed: 0 });
  assert.deepEqual(factory.tasks.map(t => [t.title, t.status, t.progress.percent]), [['Add mc.sleep', 'queued', 0], ['Add capability mc.sleep', 'queued', 0]]);
  telemetry.factoryRecord(ticket, { state: 'gate_running', request, completion: null, failure: null }, 3);
  assert.equal(sidecar.view.native.factory.tasks[0].status, 'running');
  assert.equal(sidecar.view.native.factory.tasks[0].phase, 'verify');
  telemetry.factoryRecord(ticket, { state: 'done', request, completion: 'mc.sleep merged', failure: null }, 4);
  factory = sidecar.view.native.factory;
  assert.deepEqual(factory.counts, { queued: 1, running: 0, done: 1, failed: 0 });
  assert.deepEqual(factory.results.map(r => [r.kind, r.outcome]), [['output', 'delivered'], ['verifier', 'passed'], ['verifier', 'running'],
    ['capability_gap', 'requested']]);
  assert.equal(factory.results.at(-1).code, 'not_advertised');
  telemetry.factoryRecord('c'.repeat(32), { state: 'failed', request: { goal: 'Bad' }, completion: null, failure: 'gate rejected' }, 1);
  assert.equal(sidecar.view.native.factory.counts.failed, 1);
  assert.equal(sidecar.view.native.factory.results[0].summary, 'gate rejected');
  // The existing task.update contract feeds the Factory panel.
  assert.deepEqual(sidecar.view.tasks.map(t => [t.id, t.status, t.loop.phase]).slice(0, 2),
    [[ticket, 'done', 'ended'], ['c'.repeat(32), 'failed', 'ended']]);
  assert.equal(coglet(sidecar, 'factory').calls, 4);
});

test('NativeProduct drives live hops, loop context and a Factory command through the sidecar', async () => {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    const final = options.admit(); assert.equal(final(), true);
    return { id: 'w', source: 'adapter', result: { status: 'done', code: 'arrived' } };
  };
  let emit, turn = 0;
  const host = { boot: async () => ({}), close() {}, trace: () => [],
    command: async (id, command) => ({ owner: 'coglet:' + 'f'.repeat(64), state: 'building', request: command, completion: null, failure: null }),
    event: async (guest, event) => {
      if (event.kind === 'user.request') emit({ type: 'llm.complete', guest: 'product', record_hash: 'b'.repeat(64),
        request: { id: requestId, model: 'minecraft-planner', correlation_id: corr, input: { prompt: 'PROMPT' } } });
      if (event.kind === 'model.result') {
        emit({ type: 'product.thought', guest: 'product', action: { id: actionId, correlation_id: event.correlation_id,
          args: { text: '0/1 moves complete', goal_title: 'Walk to the grounded destination' } } });
        if (++turn === 1) emit({ type: 'minecraft.act', guest: 'product', record_hash: 'a'.repeat(64),
          action: { id: actionId, correlation_id: corr, args: { op: 'mc.goto', args_json: '{"x":1}' } } });
      }
    } };
  const { sidecar, telemetry } = fixture();
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', telemetry,
    modelPort: { dispatch: async message => ({ kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: { reply: 'ok', action: { skill: 'goto', args_json: '{"x":1}' } } } }) },
    createHost: options => { emit = options.onOutput; return host; } });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await product.boot();
  await product.chat('go there', { correlation_id: corr });
  const hops = sidecar.view.recent_events.filter(event => event.type === 'bus').map(event => event.data.event);
  assert.deepEqual(hops.map(h => `${h.from}>${h.to}:${h.type}`), [
    'deck>product:user.request', 'product>slow:plan.request', 'slow>model-port:llm.complete', 'model-port>product:model.result',
    'slow>product:plan.decision', 'product>fast:primitive.start', 'fast>paper:mc.goto', 'paper>product:body.receipt'].filter(Boolean));
  assert.equal(sidecar.view.native.slow_loop.plan.action.skill, 'goto');
  assert.equal(sidecar.view.native.slow_loop.active_goal.title, 'Walk to the grounded destination (0/1)');
  assert.equal(sidecar.view.native.fast_loop.receipts[0].status, 'done');
  assert.equal(sidecar.view.native.slow_loop.active_goal.status, 'paused'); // No committed terminal success report.
  await product.factory(ticket, { goal: 'Add mc.sleep' });
  assert.equal(sidecar.view.native.factory.tasks[0].status, 'running');
  assert.ok(sidecar.view.recent_events.some(event => event.data?.event?.type === 'factory.building'));
  // A telemetry failure never changes product behaviour.
  const broken = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    telemetry: { guestEvent() { throw Error('observer bug'); }, goal() { throw Error('observer bug'); } },
    modelPort: { dispatch: async message => ({ kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: { reply: 'x', action: null } } }) },
    createHost: options => { emit = options.onOutput; return host; } });
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await broken.boot();
  await broken.chat('hello', { correlation_id: '4'.repeat(32) });
});


test('late settlement for an interrupted turn leaves the successor goal active', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.goal('h_pip', 'Old turn', corr);
  telemetry.turnEnded('h_pip', corr, 'interrupted');
  assert.equal(sidecar.view.native.slow_loop.active_goal.status, 'interrupted');
  telemetry.goal('h_pip', 'Fresh turn', requestId);
  telemetry.turnEnded('h_pip', corr, 'done');
  assert.deepEqual(sidecar.view.native.slow_loop.active_goal, { title: 'Fresh turn', status: 'active' });
  assert.equal(coglet(sidecar, 'product').internal.context.active_goal, 'Fresh turn');
  telemetry.turnEnded('h_pip', requestId, 'done');
  assert.equal(sidecar.view.native.slow_loop.active_goal.status, 'done');
});

test('Goal never shows a raw confirmation; it keeps the original request with live progress', () => {
  const { sidecar, telemetry } = fixture();
  const five = 'Add another five stories to this house with windows and doors.';
  const goal = () => sidecar.view.native.slow_loop.active_goal;
  telemetry.goal('h_pip', five, corr);
  telemetry.turnEnded('h_pip', corr, 'done');
  telemetry.goal('h_pip', "Yes, that's what I meant.", requestId);
  assert.deepEqual(goal(), { title: five, status: 'active' });
  assert.equal(coglet(sidecar, 'product').internal.context.active_goal, five);
  telemetry.plannerRequest('h_pip', JSON.stringify({ instruction: 'x', owner_request: "Yes, that's what I meant.", active_request: five }));
  const synthesized = 'Add 5 stories with windows and doors to the 5x5 stone-brick house';
  telemetry.planned('h_pip', JSON.stringify({ goal_title: 'Unvalidated title', thought: '5/5 complete', action: null }), 5);
  assert.equal(goal().title, five);
  telemetry.acceptedGoal('h_pip', { goal_title: synthesized, text: '2/5 stories complete, starting story 3/5' }, requestId);
  assert.deepEqual(goal(), { title: `${synthesized} (2/5)`, status: 'active', progress: '2/5' });
  assert.equal(sidecar.view.goals[0].title, `${synthesized} (2/5)`);
  assert.equal(coglet(sidecar, 'product').internal.context.active_goal, `${synthesized} (2/5)`);
  assert.match(sidecar.view.native.slow_loop.prompt_xray.layers[2].content, /five stories/);
  telemetry.plannerRequest('h_pip', JSON.stringify({ owner_request: "Yes, that's what I meant.", active_request: five }));
  assert.equal(goal().title, `${synthesized} (2/5)`);
  telemetry.acceptedGoal('h_pip', { goal_title: "Yes, that's what I meant." }, requestId);
  telemetry.acceptedGoal('h_pip', { goal_title: 'Stale title', text: '5/5 complete' }, corr);
  assert.equal(goal().title, `${synthesized} (2/5)`);
  telemetry.turnEnded('h_pip', requestId, 'done');
  assert.equal(goal().status, 'done');
  assert.doesNotMatch(goal().title, /what I meant/);
});

test('continue confirmations keep the original goal title', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.goal('h_pip', 'Add another five stories to this house.', corr);
  telemetry.turnEnded('h_pip', corr, 'done');
  telemetry.goal('h_pip', 'Yes, please continue', requestId);
  assert.equal(sidecar.view.native.slow_loop.active_goal.title, 'Add another five stories to this house.');
  telemetry.goal('h_pip', 'Sounds good.', requestId);
  assert.equal(sidecar.view.native.slow_loop.active_goal.title, 'Add another five stories to this house.');
});

test('cancel retires carryable title and progress before a bare confirmation', async () => {
  const { sidecar, telemetry } = fixture();
  const connector = new EventEmitter();
  connector.routes = new Map(); connector.act = async () => {};
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', telemetry,
    modelPort: { dispatch: async () => {} }, createHost: () => ({ boot: async () => {}, close() {}, trace: () => [], event: async () => {} }) });
  // Exercise the committed cancellation hook, not just the projection reducer.
  product.native = async () => {};
  telemetry.goal('h_pip', 'Build five stories', corr);
  telemetry.acceptedGoal('h_pip', { goal_title: 'Add 5 stories', text: '2/5 stories complete' }, corr);
  await product.cancelGuest();
  telemetry.goal('h_pip', 'Please proceed', requestId);
  assert.deepEqual(sidecar.view.native.slow_loop.active_goal, { title: 'Awaiting goal context', status: 'active' });
});

test('guest-pinned active_request replaces a raw confirmation goal when no prior goal is known', () => {
  const { sidecar, telemetry } = fixture();
  telemetry.goal('h_pip', 'Yeah, exactly', corr);
  telemetry.plannerRequest('h_pip', JSON.stringify({ owner_request: 'Yeah, exactly', active_request: 'Build a stone tower' }));
  assert.equal(sidecar.view.native.slow_loop.active_goal.title, 'Build a stone tower');
});

test('shared coglet context follows selection while a sibling keeps working', () => {
  let selected = 'h_pip';
  const {sidecar,telemetry} = fixture(undefined,{body:() => selected});
  sidecar.emit('state.update',{status:{body:selected}});
  telemetry.goal('h_pip','Pip goal',corr);
  telemetry.planned('h_pip',JSON.stringify({action:{skill:'pip-plan'}}),1);
  telemetry.actionStart('h_pip',{id:'pip-op',op:'mc.goto'});
  telemetry.goal('h_dot','Dot goal',requestId);
  telemetry.planned('h_dot',JSON.stringify({action:{skill:'dot-plan'}}),1);
  telemetry.actionStart('h_dot',{id:'dot-op',op:'mc.dig'});

  const check = (goal,plan,op) => {
    assert.equal(coglet(sidecar,'product').internal.context.active_goal,goal);
    assert.match(coglet(sidecar,'slow').internal.context.plan,new RegExp(plan));
    assert.equal(coglet(sidecar,'fast').internal.context.active_op,op);
    assert.equal(sidecar.snapshot().native.fast_loop.concierge.active_op,op);
  };
  check('Pip goal','pip-plan','mc.goto');
  selected = 'h_dot';
  sidecar.emit('state.update',{status:{body:selected}});
  telemetry.publish();
  check('Dot goal','dot-plan','mc.dig');
  telemetry.turnEnded('h_pip',corr,'done');
  check('Dot goal','dot-plan','mc.dig');
});
