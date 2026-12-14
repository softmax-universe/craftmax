// Pure Node transport tests: fake committed host, not Wasm/live-model/Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { until } from '../../../connector/test/endpoint.mjs';
import { COGLET_REVISION } from '../coglet-host.mjs';
import { nativeDeck } from '../native-deck.mjs';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';

const corr = '1'.repeat(32), requestId = '2'.repeat(32), actionId = '3'.repeat(32);
const stateWire = x => JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: { x } } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const outcome = { id: 'wire-1', source: 'adapter', result: { status: 'done', code: 'arrived', evidence: { pos: { x: 1.25 } } } };

function fixture(t, { dispatch, act, handle, initiallyOnline = true } = {}) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  const calls = [], events = [], outputs = [], modelCalls = [], actionResults = [];
  let emit, closed = false;
  connector.act = async (op, body, args, options) => {
    const call = { op, body, args, options }; calls.push(call);
    if (act) return act(call, connector);
    const final = options.admit();
    assert.equal(typeof final === 'function' ? final() : final, true);
    return structuredClone(outcome);
  };
  const output = (type, args, guest = 'product') => emit({ type, guest, record_hash: 'a'.repeat(64),
    action: { id: actionId, correlation_id: corr, args } });
  const model = (prompt = 'native prompt') => emit({ type: 'llm.complete', guest: 'product', record_hash: 'b'.repeat(64),
    request: { id: requestId, model: 'minecraft-planner', correlation_id: corr, input: { prompt } } });
  const host = { boot: async () => ({ state: 'ready' }), close: () => { closed = true; }, trace: () => structuredClone(events),
    event: async (guest, event) => {
      events.push({ guest, ...event });
      if (handle) return handle({ guest, event, model, output });
      if (event.kind === 'user.request') model();
      if (event.kind === 'model.result') {
        const decision = JSON.parse(event.payload.decision_json);
        if (decision.action) output('minecraft.act', { op: 'mc.goto', args_json: '{}' });
        else output('face.say', { text: decision.reply });
      }
      if (event.kind === 'body.receipt') model();
      if (guest === 'face') output('speech.speak_chunk', event.payload, 'face');
    } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async (message, options) => {
      modelCalls.push({ message, options });
      const reply = dispatch ? await dispatch(message, options, modelCalls.length) : modelCalls.length === 1
        ? { reply: '', action: { skill: 'come', args_json: '{}' } } : { reply: 'I arrived.', action: null };
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } }, onOutput: o => outputs.push(o), onAction: (type, data) => { if (type === 'action.result') actionResults.push(data); }, createHost: options => { emit = options.onOutput; return host; } });
  const notify = (method, data, from = 'paper') => connector.emit('notification', {
    server: from, message: { method, params: { body: 'h_pip', data } },
  });
  notify('body.appeared', { owner: { player: 'p_owner', online: initiallyOnline } });
  t.after(() => product.close());
  return { product, connector, calls, events, outputs, modelCalls, actionResults, notify, isClosed: () => closed };
}

test('steering aborts a held model and pumps the replacement draft without waiting for old inference', async t => {
  const entered = deferred(), old = deferred();
  let draft = 0;
  const f = fixture(t, {
    handle({ event, model }) {
      if (event.kind === 'user.request' || event.kind === 'user.steer') model();
    },
    async dispatch() {
      if (++draft === 1) { entered.resolve(); return old.promise; }
      return { action: null };
    },
  });
  const turn = f.product.chat('Build', { correlation_id: corr });
  await entered.promise;
  await f.product.steer('Bigger park');
  await turn;
  assert.equal(draft, 2);
  assert.equal(f.events.filter(e => e.kind === 'model.result').length, 1);
  old.resolve({ action: { skill: 'come', args_json: '{}' } });
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 0);
});

for (const op of ['mc.fill_area' , 'mc.follow']) test(`steering commits while ${op} is in flight and stops long follow`, async t => {
  const entered = deferred(), release = deferred();
  let steerCount = 0;
  const f = fixture(t, {
    async handle({ event, output, model }) {
      if (event.kind === 'user.request') output('minecraft.act', { op, args_json: op === 'mc.follow' ? '{"seconds":60}' : '{}' });
      if (event.kind === 'user.steer') steerCount++;
      if (event.kind === 'body.receipt') model('{"owner_request":"adjusted park"}');
    },
    async act(call) {
      if (call.op === op) { entered.resolve(); return release.promise; }
      assert.equal(call.op, 'mc.stop');
      assert.equal(call.options.safetyStop, true);
      assert.equal(call.options.admit()(), true);
      release.resolve({ source: 'adapter', result: { status: 'cancelled' } });
      return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    },
    dispatch: () => ({ action: null }),
  });
  const turn = f.product.chat('Build park', { correlation_id: corr });
  await entered.promise;
  await f.product.steer('Make it five times larger', { ownerSnapshotJson: '{"x":1.25}' });
  assert.equal(steerCount, 1, 'guest steering does not wait for the active adapter receipt');
  assert.deepEqual(f.calls.map(c => c.op), op === 'mc.follow' ? [op, 'mc.stop'] : [op]);
  if (op !== 'mc.follow') release.resolve(outcome);
  await turn;
  const steer = f.events.find(e => e.kind === 'user.steer');
  assert.equal(steer.payload.text, 'Make it five times larger');
  assert.equal(steer.payload.owner_snapshot_json, '{"x":1.25}');
  assert.ok(f.events.indexOf(steer) < f.events.findIndex(e => e.kind === 'body.receipt'));
});

for (const cancel of ['stop', 'new command', 'owner disconnect']) test(`persistent follow cancels immediately on ${cancel} without renewal`, async t => {
  const entered = deferred(), release = deferred();
  const f = fixture(t, {
    handle({ event, output }) {
      if (event.kind === 'user.request') output('minecraft.act', { op: 'mc.follow', args_json: '{"dist":3}' });
    },
    async act(call) {
      if (call.op === 'mc.follow') { entered.resolve(); return release.promise; }
      assert.equal(call.op, 'mc.stop');
      // An expiry racing Stop must not renew even if the old task completed.
      release.resolve({ source: 'adapter', result: { status: 'done', code: 'deadline_reached' } });
      return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    },
  });
  const turn = f.product.chat('Follow me', { correlation_id: corr });
  const settled = turn.catch(() => {}); // Stop/owner loss may retire the turn.
  await entered.promise;
  assert.equal(f.calls[0].args.seconds, 30);
  if (cancel === 'new command') await f.product.steer('Build a house', { supersede: true });
  else if (cancel === 'stop') await f.product.pause();
  else {
    f.notify('body.appeared', { owner: { player: 'p_owner', online: false } });
    release.resolve({ source: 'adapter', result: { status: 'failed', code: 'owner_offline' } });
  }
  await settled;
  await new Promise(setImmediate);
  assert.equal(f.calls.filter(c => c.op === 'mc.follow').length, 1);
  if (cancel !== 'owner disconnect') assert.equal(f.calls.filter(c => c.op === 'mc.stop').length, 1);
});

for (const mode of ['reply', 'rapid']) test(`steering fences obsolete ${mode} outputs from a held guest commit`, async t => {
  const entered = deferred(), release = deferred();
  const prompts = [];
  let steers = 0;
  const f = fixture(t, {
    async handle({ event, model, output }) {
      if (event.kind === 'user.request') model('initial');
      if (mode === 'reply' && event.kind === 'model.result' && !steers) {
        entered.resolve(); await release.promise;
        output('face.say', { text: 'Obsolete reply' });
      }
      if (event.kind === 'user.steer') {
        const n = ++steers;
        if (mode === 'rapid' && n === 1) { entered.resolve(); await release.promise; }
        model(event.payload.text);
      }
      if (event.guest === 'face') output('speech.speak_chunk', event.payload, 'face');
    },
    async dispatch(message) {
      prompts.push(message.payload.prompt);
      if (mode === 'rapid' && prompts.length === 1) return new Promise(() => {});
      return { action: null };
    },
  });
  const turn = f.product.chat('Build', { correlation_id: corr });
  if (mode === 'rapid') { await until(() => prompts.length === 1); f.product.steer('first'); }
  await entered.promise;
  const latest = f.product.steer('latest');
  release.resolve();
  await latest; await turn;
  assert.deepEqual(prompts, ['initial', 'latest']);
  assert.equal(f.outputs.filter(o => o.type === 'speech.speak_chunk').length, 0);
});

test('Deck spatial steering reaches the active guest and a rejected retry stays available', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-spatial-steering-'));
  const connector = new EventEmitter(), events = [], errors = [];
  connector.routes = new Map(['h_pip','h_dot'].map(body => [body,{server:'paper'}]));
  const holds = {h_pip:Promise.withResolvers(), h_dot:Promise.withResolvers()};
  const entered = {h_pip:Promise.withResolvers(), h_dot:Promise.withResolvers()};
  connector.act = async (_op, body) => {
    entered[body].resolve();
    await holds[body].promise;
    return outcome;
  };
  const voxel = {x:2,y:64,z:3,part:'roof',state:'refused',code:'out_of_reach'};
  const plan = {revision:1,job_id:'job',parts:[{id:'roof',name:'Spruce Roof'}],voxels:[voxel]};
  const sidecar = {thread:'spatial',view:{status:{}},buildSnapshot:() => plan,
    emit(type,data) { if (type === 'state.update') this.view = data; },
    projectPresence(){},error(e){ errors.push(e); }};
  const deck = await nativeDeck({env:{LLM_MODEL:'test'},directory,connector,body:'h_pip',owner:'p_owner',sidecar,
    modelPort:{dispatch:async()=>{throw Error('unexpected inference');}},
    createHost:({stateRoot,onOutput}) => {
      const body = stateRoot.endsWith('h_dot') ? 'h_dot' : 'h_pip';
      return {boot:async()=>({}),close(){},trace:()=>[],async event(_guest,event) {
        events.push({body,...event});
        if (event.kind === 'user.request' && !event.payload.intent.startsWith('[Retry'))
          onOutput({type:'minecraft.act',guest:'product',action:{id:actionId,
            correlation_id:event.correlation_id,args:{op:'mc.fill_area',args_json:'{}'}}});
      }};
    }});
  t.after(async () => {
    for (const hold of Object.values(holds)) hold.resolve();
    await deck.close();
    rmSync(directory,{recursive:true,force:true});
  });
  for (const [body,name] of [['h_pip','Pip'],['h_dot','Dot']])
    connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{
      body,seq:1,data:{name,owner:{player:'p_owner',online:true}}}}});
  const pick = {body:'h_pip',revision:1,job_id:'job',part_id:'roof',
    seed:'2,64,3',cells:['2,64,3'],mode:'retry'};
  await deck.controls.chat('Dot, build');
  await entered.h_dot.promise;
  await deck.controls.chat('Build'); // A sibling build does not block this helper.
  await entered.h_pip.promise;
  pick.scope = sidecar.view.status.steering_scope;
  await assert.rejects(deck.controls.steer('',pick),/busy/);
  holds.h_dot.resolve();
  await until(() => events.some(e => e.body === 'h_dot' && e.kind === 'body.receipt'));

  // The selected helper remains independently busy.
  await new Promise(setImmediate);
  const result = await deck.controls.steer('keep the eaves', {...pick,mode:'steer'});
  assert.equal(result.steering,true);
  await until(() => events.some(e => e.kind === 'user.steer'));
  const bounds = {min:{x:2,y:64,z:3},max:{x:2,y:64,z:3}};
  const context = JSON.stringify({part:'Spruce Roof',bounds,cells:pick.cells});
  const steering = events.find(e => e.kind === 'user.steer');
  assert.equal(steering.body,'h_pip');
  assert.equal(steering.payload.text,`[Steer ${context}] keep the eaves`);
  assert.equal(events.filter(e => e.body === 'h_pip' && e.kind === 'user.request').length,1);
  holds.h_pip.resolve();
  await until(() => !sidecar.view.status.busy);

  const accepted = deck.controls.steer('',pick);
  await assert.rejects(deck.controls.steer('',pick),/Retry already requested/);
  assert.equal((await accepted).accepted,true);
  await assert.rejects(deck.controls.steer('',pick),/Retry already requested/);
  await until(() => events.some(e => e.payload?.intent?.startsWith('[Retry')));
  const retry = events.find(e => e.payload?.intent?.startsWith('[Retry'));
  assert.equal(retry.payload.intent,`[Retry from stance ${context}] Retry these exact out_of_reach cells from a closer stance within 4.0 m. Preserve the design.`);
  assert.deepEqual(errors,[]);
});

test('mid-build hold parks the next batch op; steer drops remainder and commits before current receipt', async t => {
  const entered = deferred(), release = deferred();
  let receipts = 0;
  const f = fixture(t, {
    handle({ event, output, model }) {
      if (event.kind === 'user.request') output('minecraft.act', {op:'mc.fill_area',args_json:'{}'});
      if (event.kind === 'body.receipt' && ++receipts < 3)
        output('minecraft.act', {op:'mc.fill_area',args_json:'{}'});
      if (event.kind === 'user.steer') model('new footprint');
    },
    async act() { entered.resolve(); await release.promise; return outcome; },
    dispatch: () => ({action:null}),
  });
  const turn = f.product.chat('Build', {correlation_id:corr});
  await entered.promise;
  const unhold = f.product.holdForSteer();
  release.resolve();
  await until(() => receipts === 1);
  await new Promise(setImmediate);
  assert.equal(f.calls.length, 1);
  await f.product.steer('Enlarge rooms');
  unhold();
  await turn;
  assert.equal(f.calls.length, 1, 'no obsolete second or third wall reaches adapter');
  assert.equal(f.events.filter(e => e.kind === 'user.steer').length, 1);
  assert.equal(f.modelCalls.length, 1, 'Slow wakes for replacement without another wall receipt');
  assert.ok(f.events.some(e => e.kind === 'body.not_dispatched'));
});

test('steer hold releases when Fast decides no steer and at bounded timeout', async t => {
  const f = fixture(t);
  f.product.turnBusy = true;
  const release = f.product.holdForSteer(100);
  const first = f.product.steerHold;
  release();
  await first.promise;
  assert.equal(f.product.steerHold, undefined);
  f.product.holdForSteer(5);
  const second = f.product.steerHold;
  await new Promise(resolve => setTimeout(resolve, 10));
  await second.promise;
  assert.equal(f.product.steerHold, undefined);
  f.product.turnBusy = false;
});

test('steering waiting on a world surprise precedes the current real receipt', { timeout: 2000 }, async t => {
  const persisting = deferred(), persisted = deferred(), observing = deferred(), observed = deferred();
  const fill = { op: 'mc.fill_area', args_json: '{}' };
  let steered = false;
  const f = fixture(t, {
    async handle({ event, output }) {
      if (event.kind === 'user.request') output('minecraft.act', fill);
      if (event.kind === 'world.surprise') { observing.resolve(); await observed.promise; }
      if (event.kind === 'user.steer') steered = true;
      if (event.kind === 'body.receipt' && !steered) output('minecraft.act', fill);
    },
  });
  t.after(() => { persisted.resolve(); observed.resolve(); });
  f.product.rememberReceipt = async () => { persisting.resolve(); await persisted.promise; };
  const turn = f.product.chat('Build', { correlation_id: corr });
  await persisting.promise;
  await f.product.deliver({ source: sources.world, kind: 'world.surprise', seq: 1, correlation_id: corr,
    payload: { reason: 'block_changed', key: 'changed-block' } });
  const steer = f.product.steer('Enlarge rooms');
  await observing.promise;
  persisted.resolve();
  await new Promise(setImmediate);
  observed.resolve();
  await Promise.all([steer, turn]);
  assert.deepEqual(f.events.map(event => event.kind), ['user.request', 'world.surprise', 'user.steer', 'body.receipt']);
  assert.deepEqual(f.calls.map(call => call.op), ['mc.fill_area']);
  assert.deepEqual(JSON.parse(f.events.at(-1).payload.outcome_json).result, outcome.result);
  assert.equal(f.actionResults.length, 1);
});

test('confirmed Stop cancels the guest while Fast still owns the steering hold', { timeout: 2000 }, async t => {
  const entered = deferred(), settled = deferred(), stopping = deferred(), confirmed = deferred();
  const fill = { op: 'mc.fill_area', args_json: '{}' };
  const f = fixture(t, {
    handle({ event, output }) {
      if (event.kind === 'user.request' || event.kind === 'body.receipt') output('minecraft.act', fill);
    },
    async act(call) {
      if (call.op === 'mc.fill_area') { entered.resolve(); await settled.promise; return outcome; }
      assert.equal(call.op, 'mc.stop');
      assert.equal(call.options.admit()(), true);
      stopping.resolve();
      await confirmed.promise;
      return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
    },
  });
  const turn = f.product.chat('Build', { correlation_id: corr });
  await entered.promise;
  const releaseHold = f.product.holdForSteer();
  t.after(() => { releaseHold(); confirmed.resolve(); });
  settled.resolve();
  await until(() => f.events.some(event => event.kind === 'body.receipt'));
  await new Promise(setImmediate);
  assert.ok(f.product.steerHold);
  const retired = assert.rejects(turn, /custody revoked/);
  const stop = f.product.pause();
  try {
    await stopping.promise;
    assert.equal(f.product.steerHold, undefined);
    assert.ok(!f.events.some(event => event.kind === 'host.cancel'));
  } finally {
    confirmed.resolve();
  }
  assert.equal((await stop).paused, true);
  await retired;
  assert.ok(f.events.some(event => event.kind === 'host.cancel'));
  assert.deepEqual(f.calls.map(call => call.op), ['mc.fill_area', 'mc.stop']);
});

test('verified late Face text reaches the next steering planner round without blocking the guest', { timeout: 2000 }, async t => {
  const entered = deferred(), settled = deferred();
  let shown;
  const f = fixture(t, {
    handle({ event, output, model }) {
      if (event.kind === 'user.request') output('minecraft.act', { op: 'mc.fill_area', args_json: '{}' });
      if (event.kind === 'body.receipt') model(JSON.stringify({ instruction: 'Plan', catalog: { skills: [] },
        concierge_acked: false, concierge_reply: null }));
    },
    async act() { entered.resolve(); await settled.promise; return outcome; },
    dispatch: () => ({ action: null }),
  });
  t.after(settled.resolve);
  const turn = f.product.chat('Build', { correlation_id: corr });
  await entered.promise;
  await f.product.steer('Enlarge rooms', { shownReply: () => shown });
  assert.ok(!Object.hasOwn(f.events.find(event => event.kind === 'user.steer').payload, 'concierge_reply'));
  shown = 'Exact shown text';
  settled.resolve();
  await turn;
  const prompt = JSON.parse(f.modelCalls[0].message.payload.userPrompt);
  assert.equal(prompt.concierge_reply, shown);
  assert.equal(prompt.concierge_acked, true);
});
test('replacement goal stops follow immediately and discards queued pre-admission follow steering', async t => {
  const entered = deferred(), release = deferred();
  const f = fixture(t, {
    handle({ event, output }) {
      if (event.kind === 'user.request') output('minecraft.act', { op: 'mc.follow', args_json: '{"dist":3,"seconds":60}' });
    },
    async act(call) {
      if (call.op === 'mc.follow') { assert.equal(call.args.seconds,60); entered.resolve(); return release.promise; }
      assert.equal(call.op,'mc.stop');
      release.resolve({ source:'adapter',result:{status:'cancelled'} });
      return { source:'adapter',result:{status:'done',code:'stopped'} };
    },
  });
  const turn = f.product.chat('Follow me', { correlation_id:corr });
  await entered.promise;
  await f.product.steer('Build a house', { supersede:true });
  await turn;
  assert.equal(f.product.activeGoal,'Build a house');
  assert.equal(f.events.find(e => e.kind === 'user.steer').payload.supersede,true);
  assert.deepEqual(f.calls.map(c => c.op),['mc.follow','mc.stop']);
});
