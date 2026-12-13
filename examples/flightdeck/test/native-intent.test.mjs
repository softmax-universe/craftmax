// Pure Node: fake committed host, real native deck + Sidecar. Not Wasm/live-model/Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeDeck } from '../native-deck.mjs';
import { createNativeIntentFeed } from '../native-intent.mjs';
import { NATIVE_PRODUCT_SOURCES as sources } from '../native-product.mjs';
import { Sidecar } from '../sidecar.mjs';

const mission = '7'.repeat(32);
const report = (status, intent_status, done, total = 3, phase = 'acting') => ({ type: 'product.report', guest: 'product',
  action: { id: 'a'.repeat(32), correlation_id: mission, args: { status, rounds: total, receipts: done, mission,
    intent: 'build me a small house', intent_status, progress: { done, total, unit: 'steps', phase } } } });

async function setup(t) {
  const script = { run: () => {}, cancel: () => {} };
  const directory = mkdtempSync(join(tmpdir(), 'native-intent-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const connector = new EventEmitter(), sidecar = new Sidecar(), events = [];
  sidecar.pinThread('native-intent');
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  let loseRuntime;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'one' }, directory, connector, sidecar, body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch() { throw Error('unexpected inference'); } },
    createHud: () => ({ syncHud() {}, admitTurn() {}, invalidate() {}, close() {} }),
    createHost: ({ onOutput, onFailure }) => { loseRuntime ??= onFailure; let admitted; return { boot: async () => {}, close() {}, trace: () => events,
      async event(guest, event) {
        events.push({ guest, ...event });
        // The owner's request id is the mission. Scripts name the fixture `mission`; map it to the admitted one.
        if (guest === 'product' && event.kind === 'user.request') admitted ??= event.correlation_id;
        const out = o => onOutput(JSON.parse(JSON.stringify(o).replaceAll(mission, admitted ?? mission)));
        if (guest === 'product' && event.kind === 'user.request') script.run(out);
        if (guest === 'product' && event.kind === 'host.cancel') script.cancel(out);
      } }; } });
  t.after(async () => { await deck.close(); sidecar.close(); });
  let seq = 0;
  const notify = (method, data, body = 'h_pip', server = 'paper', wireSeq = ++seq) =>
    connector.emit('notification', { server, message: { method, params: { body, data, seq: wireSeq } } });
  notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  const say = async (run, text = 'build me a small house', target = 'h_pip') => {
    script.run = run; await deck.controls.chat(text); await deck.products.get(target).idle;
  };
  return { deck, sidecar, connector, events, say, notify, script, loseRuntime: error => loseRuntime(error) };
}
const slow = view => view.intent.inspectors.find(i => i.id === 'slow');

test('committed product.report projects one reconciled mission into the Deck view', async t => {
  const f = await setup(t);
  await f.say(emit => { for (const r of [report('planning', 'working', 0, 1, 'planning'),
    report('working', 'working', 1, 2), report('working', 'working', 2, 3)]) emit(r); });
  const s = slow(f.sidecar.view);
  assert.equal(s.status, 'working');
  assert.equal(s.intent, 'build me a small house');
  assert.deepEqual(s.progress, { done: 2, total: 3, unit: 'steps', phase: 'acting' });
  assert.equal(f.sidecar.view.intent.inspectors.find(i => i.id === 'factory').status, 'idle');
  assert.equal('tasks' in f.sidecar.view.intent, false);
  await f.say(emit => emit(report('answered', 'done', 3)), 'thanks');
  assert.equal(slow(f.sidecar.view).status, 'done');
  await f.say(emit => emit(report('working', 'working', 1)), 'again'); // a late report cannot reopen a completed mission
  assert.equal(slow(f.sidecar.view).status, 'done');
});

test('malformed reports never reach the projection', async t => {
  const f = await setup(t);
  const overrun = report('working', 'working', 1); overrun.action.args.progress = { done: 5, total: 3, unit: 'steps' };
  const bogus = report('working', 'bogus', 1);
  const noMission = report('working', 'working', 1); delete noMission.action.args.mission;
  await f.say(emit => { emit(overrun); emit(bogus); emit(noMission); });
  assert.equal(f.sidecar.view.intent, undefined);
});

test('fresh authenticated admissions rotate a full display ledger and fence old reports', async t => {
  const f = await setup(t);
  for (let n = 0; n < 130; n++) {
    const expected = n.toString(16).padStart(32, '0');
    await f.say(emit => {
      const r = report('answered', 'done', 1, 1, 'answered');
      r.action.correlation_id = expected; r.action.args.mission = expected;
      f.deck.products.get('h_pip').admitted.add(expected);
      // The fixture maps its first request only; exercise authenticated admission explicitly.
      f.deck.products.get('h_pip').onAdmit(expected);
      emit(r);
      if (n >= 128) {
        const old = report('working', 'working', 100);
        old.action.correlation_id = old.action.args.mission = '0'.repeat(32);
        emit(old);
      }
    });
    assert.equal(slow(f.sidecar.view).status, 'done');
  }
});

test('recoverable runtime deadline clears working display without bypassing Paper Stop', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  const product = f.deck.products.get('h_pip');
  f.loseRuntime(Error('coglet deadline; effects uncertain'));
  f.deck.refresh();
  assert.equal(product.closed, false);
  assert.equal(product.needsRecovery, true);
  assert.equal(f.sidecar.view.intent, null);
  assert.notEqual(f.sidecar.view.presence.mood, 'working');
});

test('a runtime deadline after a shown reply never restores the stale done label on refresh', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op === 'mc.reply'
    ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'done', code: 'stopped' } });
  await f.say(emit => {
    emit(report('answered', 'done', 1, 1, 'answered'));
    emit({ type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission, args: { text: 'All done!' } } });
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.label, 'All done!');
  f.loseRuntime(Error('coglet deadline; effects uncertain'));
  f.deck.refresh();
  f.deck.refresh();
  assert.equal(f.sidecar.view.intent, null);
  assert.notEqual(f.sidecar.view.presence.label, 'All done!');
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
});

test('reselecting a helper with a retained working mission restores its working presence', async t => {
  const f = await setup(t);
  f.connector.routes.set('h_dot', { server: 'paper', generation: 1 });
  f.notify('body.appeared', { name: 'Dot', owner: { player: 'p_owner', online: true } }, 'h_dot');
  await f.say(emit => emit(report('working', 'working', 1)));
  assert.equal(f.sidecar.view.presence.mood, 'working');
  await f.deck.controls.selectHelper('h_dot');
  assert.equal(f.sidecar.view.presence.mood, 'idle');
  await f.deck.controls.selectHelper('h_pip');
  assert.equal(slow(f.sidecar.view).status, 'working');
  assert.equal(f.sidecar.view.presence.mood, 'working');
});

test('body removal clears the IntentReport view', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  assert.equal(slow(f.sidecar.view).status, 'working');
  f.connector.routes.delete('h_pip');
  f.connector.emit('notification', { server: 'paper', message: { method: 'body.gone', params: { body: 'h_pip' } } });
  assert.equal(f.sidecar.view.intent, null);
});

test('only the selected helper publishes shared intent presence', async t => {
  const f = await setup(t);
  f.connector.routes.set('h_dot', { server: 'paper', generation: 1 });
  f.notify('body.appeared', { name: 'Dot', owner: { player: 'p_owner', online: true } }, 'h_dot');
  await f.deck.controls.selectHelper('h_dot');
  await f.deck.controls.selectHelper('h_pip');
  await f.say(emit => emit(report('working', 'working', 1)));
  const before = f.sidecar.view.intent;
  assert.equal(slow(f.sidecar.view).status, 'working');
  await f.say(emit => emit(report('answered', 'done', 3)), 'Dot, build a house', 'h_dot');
  assert.deepEqual(f.sidecar.view.intent, before);
  assert.equal(f.sidecar.view.recent_events.some(e => e.type === 'intent.report' && e.data.status === 'done'), false);
  assert.equal(f.sidecar.view.recent_events.some(e => e.type === 'presence.update' && e.data.mood === 'done'), false);
  const states = [], emit = f.sidecar.emit.bind(f.sidecar);
  f.sidecar.emit = (type, data) => {
    const result = emit(type, data);
    states.push([f.sidecar.view.status.body, f.sidecar.view.intent?.inspectors.find(i => i.id === 'slow')?.status]);
    return result;
  };
  try { await f.deck.controls.selectHelper('h_dot'); }
  finally { f.sidecar.emit = emit; }
  assert.equal(slow(f.sidecar.view).status, 'done');
  assert.ok(states.length > 0);
  for (const [body, status] of states) {
    assert.equal(status, body === 'h_dot' ? 'done' : 'working', JSON.stringify(states));
  }
});

const owner = { player: 'p_owner', online: true };
for (const [transition, revoke] of Object.entries({
  'owner offline': f => f.notify('mc.state', { owner: { ...owner, online: false } }),
  'owner replacement': f => f.notify('mc.state', { owner: { ...owner, player: 'p_other' } }),
  'in-game Stop': f => f.notify('body.stopped', { reason: 'owner_stop', stop_epoch: 'stopped' }),
  'Deck Stop': f => f.deck.controls.cancel(),
  'transport loss': f => {
    f.connector.routes.delete('h_pip');
    f.connector.emit('transport-closed', { server: 'paper', generation: 1 });
  },
  'route replacement': f => {
    f.connector.routes.set('h_pip', { server: 'paper', generation: 2 });
    f.notify('body.appeared', { owner });
  },
})) {
  test(`${transition} clears the visible intent while fresh same-custody state preserves it`, async t => {
    const f = await setup(t);
    await f.say(emit => emit(report('working', 'working', 1)));
    f.notify('mc.state', { owner });
    assert.equal(slow(f.sidecar.view).status, 'working');
    const pending = revoke(f);
    if (transition !== 'Deck Stop') assert.equal(f.sidecar.view.intent, null);
    await pending;
    assert.equal(f.sidecar.view.intent, null);
  });
}

test('runtime loss clears intent even while Paper remains live, without retry', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  const product = f.deck.products.get('h_pip');
  product.epoch++;
  f.deck.refresh();
  assert.equal(slow(f.sidecar.view).status, 'working');
  const events = f.events.length;
  await f.loseRuntime();
  assert.equal(f.sidecar.view.intent, null);
  assert.equal(f.sidecar.view.presence.mood, 'idle');
  assert.equal(f.deck.isLive('h_pip'), true);
  assert.equal(product.closed, true);
  assert.equal(f.deck.products.get('h_pip'), product);
  // A failed pump is terminal for that host only: fresh owner chat may recover, but the failed turn is never retried.
  await f.deck.controls.chat('again');
  const fresh = f.deck.products.get('h_pip');
  assert.notEqual(fresh, product);
  await fresh.idle;
  assert.equal(f.events.slice(events).filter(e => e.kind === 'user.request').length, 1);
});

test('guest cancellation after Stop cannot republish the retired mission', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  f.script.cancel = emit => emit(report('cancelled', 'failed', 1));
  await f.deck.controls.cancel();
  assert.equal(f.sidecar.view.intent, null);
});

test('mission correlation must match and the ledger fails closed without forgetting retired missions', () => {
  let visible;
  const feed = createNativeIntentFeed({ emit(type, data) { if (type === 'state.update') visible = data.intent; } },
    { selected: () => 'h_pip', pinCustody: () => () => true });
  const publish = (id, status = 'working', correlation = id) => {
    const { action } = report('working', status, 1);
    return feed.report('h_pip', { ...action, correlation_id: correlation, args: { ...action.args, mission: id } });
  };
  const id = n => n.toString(16).padStart(32, '0');
  assert.equal(publish(id(1), 'done', id(2)), false);
  assert.equal(feed.snapshot('h_pip'), undefined);
  assert.equal(publish(id(1), 'done'), true);
  for (let n = 2; n <= 128; n++) assert.equal(publish(id(n)), true);
  assert.equal(slow({ intent: visible }).status, 'working');
  assert.equal(publish(id(129)), false);
  assert.equal(visible, null);
  assert.equal(feed.select('h_pip'), null);
  assert.equal(publish(id(1)), false);
  assert.equal(publish(id(128), 'done'), false);
  assert.equal(publish(id(128)), false);
});

test('authenticated mc.stuck delivers bounded surprise data through the installed Deck binding', async t => {
  const f = await setup(t);
  const product = f.deck.products.get('h_pip');
  const stuck = (task, body, server, seq) => f.notify('mc.stuck', { reason: 'blocked', task,
    pos: { x: 1, y: 64, z: 2 } }, body, server, seq);
  stuck('live-task', 'h_pip', 'paper', 2);
  await product.idle;
  stuck('replay', 'h_pip', 'paper', 2);
  stuck('foreign-server', 'h_pip', 'other', 3);
  stuck('foreign-body', 'h_other', 'paper', 3);
  stuck('é'.repeat(65), 'h_pip', 'paper', 3);
  stuck('é'.repeat(64), 'h_pip', 'paper', 4);
  await product.idle;
  f.notify('mc.state', { owner: { ...owner, online: false } }, 'h_pip', 'paper', 5);
  stuck('offline', 'h_pip', 'paper', 6);
  const routed = f.events.filter(e => e.kind === 'world.surprise');
  assert.deepEqual(routed.map(e => [e.guest, e.source, e.payload]), ['live-task', 'é'.repeat(64)]
    .map(key => ['product', sources.world, { reason: 'blocked', key }]));
  // Owner offline revokes custody: the host retires and the offline surprise was never routed.
  assert.equal(product.closed, true);
});

test('direct surprise ingress rejects foreign sources and malformed or oversized byte payloads', async t => {
  const f = await setup(t);
  await f.say(() => {});
  const product = f.deck.products.get('h_pip');
  const deliver = (payload, seq, source = sources.world) => product.deliver({ source, kind: 'world.surprise', seq,
    correlation_id: mission, logical_time: seq, payload });
  await deliver({ reason: 'block_changed', key: '1,64,2' }, 1);
  const routed = f.events.filter(e => e.kind === 'world.surprise');
  assert.deepEqual(routed.map(e => [e.guest, e.source, e.payload]), [['product', sources.world, { reason: 'block_changed', key: '1,64,2' }]]);
  await assert.rejects(deliver({ reason: 'x', key: 'k' }, 2, sources.user), /ingress/);
  await assert.rejects(deliver({ reason: '', key: 'k' }, 3), /surprise/);
  await assert.rejects(deliver({ reason: 'x', key: 'k', extra: 1 }, 4), /surprise/);
  await assert.rejects(deliver({ reason: 'é'.repeat(33), key: 'k' }, 5), /surprise/);
  await assert.rejects(deliver({ reason: 'x', key: 'é'.repeat(65) }, 6), /surprise/);
  await deliver({ reason: 'é'.repeat(32), key: 'é'.repeat(64) }, 7);
  assert.equal(product.closed, false);
  assert.equal(f.events.filter(e => e.kind === 'world.surprise').length, 2);
});

test('a rejected report cannot retire the focused mission, and raw owner words stay out of Bus history', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  const other = '8'.repeat(32), bad = report('working', 'working', 1);
  bad.action.correlation_id = other; bad.action.args.mission = other;
  bad.action.args.progress = { done: 9, total: 3, unit: 'steps', phase: 'acting' };
  const before = f.sidecar.view.intent;
  await f.say(emit => emit(bad), 'again');
  assert.deepEqual(f.sidecar.view.intent, before);
  await f.say(emit => emit(report('working', 'working', 2)), 'continue');
  assert.equal(slow(f.sidecar.view).progress.done, 2);
  const secret = report('working', 'working', 1);
  secret.action.args.intent = '/etc/passwd build';
  await f.say(emit => emit(secret), 'path');
  assert.equal(JSON.stringify(f.sidecar.view.recent_events).includes('/etc/passwd'), false);
});

test('a needs_help report is not painted over by a shown Face reply as done', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op === 'mc.reply'
    ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'done', code: 'stopped' } });
  await f.say(emit => {
    emit({ type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { text: 'Where should I build?' } } });
    emit(report('needs_help', 'needs_help', 0, 1, 'needs help'));
  });
  await new Promise(r => setTimeout(r, 20));
  f.deck.refresh();
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
});

test('reports the projection would reject (extra progress field, oversized intent) never retire the focused mission', async t => {
  const f = await setup(t);
  await f.say(emit => emit(report('working', 'working', 1)));
  const before = f.sidecar.view.intent, other = '9'.repeat(32);
  const extra = report('working', 'working', 1); extra.action.correlation_id = other;
  Object.assign(extra.action.args, { mission: other, progress: { done: 1, total: 3, unit: 'steps', phase: 'x', extra: 1 } });
  const long = report('working', 'working', 1), third = 'a'.repeat(32); long.action.correlation_id = third;
  Object.assign(long.action.args, { mission: third, intent: 'x'.repeat(4097) });
  await f.say(emit => { emit(extra); emit(long); }, 'again');
  assert.deepEqual(f.sidecar.view.intent, before);
  await f.say(emit => emit(report('working', 'working', 2)), 'continue');
  assert.equal(slow(f.sidecar.view).progress.done, 2);
});

test('a shown clarification never publishes done presence while the mission is working or needs help', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op === 'mc.reply'
    ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'done', code: 'stopped' } });
  await f.say(emit => {
    emit(report('planning', 'working', 0, 1, 'planning'));
    emit({ type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { text: 'Where should I build?' } } });
    emit(report('needs_help', 'needs_help', 0, 1, 'needs help'));
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.recent_events.some(e => e.type === 'presence.update' && e.data.mood === 'done'), false);
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
});

test('rejected terminal reports cannot promote a held Face reply', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op === 'mc.reply'
    ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'done', code: 'stopped' } });
  await f.say(emit => {
    emit(report('working', 'working', 1));
    emit({ type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { text: 'Still building' } } });
    const invalid = report('answered', 'done', 3);
    invalid.action.args.progress.extra = true;
    emit(invalid);
  });
  f.deck.refresh();
  assert.equal(slow(f.sidecar.view).status, 'working');
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
});

test('a refused answer cannot complete goal or request memory', async t => {
  const f = await setup(t);
  f.connector.act = async op => ({source:'adapter',result:op === 'mc.reply'
    ? {status:'rejected',code:'text_refused'} : {status:'done',code:'stopped'}});
  await f.say(emit => {
    emit({type:'speech.speak_chunk',guest:'face',action:{id:'b'.repeat(32),correlation_id:mission,args:{text:'Finished'}}});
    emit(report('answered','done',1,1,'answered'));
  });
  assert.equal(slow(f.sidecar.view).status,'needs_help');
  assert.equal(f.sidecar.view.goals.at(-1).status,'paused');
  assert.notEqual(f.deck.products.get('h_pip').requestMemory.snapshot().requests.at(-1).status,'completed');
});

test('Face and the inspector consume the same sanitized progress prose', async t => {
  const f = await setup(t);
  await f.say(emit => {
    const r = report('working', 'working', 1);
    r.action.args.progress.unit = 'private/internal_path';
    emit(r);
  });
  assert.equal(slow(f.sidecar.view).progress.unit, 'items');
  const events = f.sidecar.view.recent_events.filter(e => e.type === 'intent.report');
  assert.equal(events.at(-1).data.progress.unit, 'items');
  assert.equal(JSON.stringify(f.sidecar.view.presence).includes('internal_path'), false);
});

test('an answer-only mission never announces blocks placed', async t => {
  const f = await setup(t);
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(report('answered', 'done', 0, 1, 'answered')); });
  const done = f.sidecar.view.recent_events.filter(e => e.type === 'presence.update' && e.data.mood === 'done');
  assert.ok(done.length > 0);
  assert.equal(done.some(e => /blocks placed/.test(e.data.label ?? '') || /blocks placed/.test(e.data.milestoneText ?? '')), false);
});

test('a flush drains only the surprises queued at its start, so a sustained stream cannot starve the owner', async t => {
  const f = await setup(t);
  await f.say(() => {});
  const product = f.deck.products.get('h_pip');
  const native = product.native;
  let commits = 0;
  product.native = async (...args) => {
    commits++;
    product.pendingSurprises.push({ reason: 'block_changed', key: `late-${commits}` });
    return native.apply(product, args);
  };
  product.pendingSurprises.length = 0;
  product.pendingSurprises.push({ reason: 'block_changed', key: 'a' }, { reason: 'block_changed', key: 'b' });
  product.observation = undefined;
  await product.flushObservation(mission);
  assert.equal(commits, 2);
  assert.deepEqual(product.pendingSurprises.map(x => x.key), ['late-1', 'late-2']);
});

test('runtime loss during a physical action leaves no stale movement presence', async t => {
  const f = await setup(t);
  let release;
  f.connector.act = () => new Promise(resolve => { release = resolve; });
  f.script.run = emit => { emit(report('working', 'working', 1));
    emit({ type: 'minecraft.act', guest: 'product', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { op: 'mc.goto', args_json: '{"x":1,"y":64,"z":2}' } } }); };
  await f.deck.controls.chat('come here');
  for (let i = 0; i < 50 && !release; i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(release, 'physical action in flight');
  assert.notEqual(f.sidecar.view.presence.mood, 'idle');
  await f.loseRuntime();
  release({ source: 'adapter', result: { status: 'done' } });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.intent, null);
  assert.equal(f.sidecar.view.presence.mood, 'idle');
});

test('the surprise batch is fixed before the observation commit as well', async t => {
  const f = await setup(t);
  await f.say(() => {});
  const product = f.deck.products.get('h_pip');
  const native = product.native;
  product.native = async (guest, source, kind, payload, ...rest) => {
    if (kind === 'world.observation') product.pendingSurprises.push({ reason: 'block_changed', key: 'during-observation' });
    return native.call(product, guest, source, kind, payload, ...rest);
  };
  product.pendingSurprises.length = 0;
  product.pendingSurprises.push({ reason: 'block_changed', key: 'queued' });
  product.observation = JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: {} } });
  product.committedObservation = undefined;
  await product.flushObservation(mission);
  assert.deepEqual(product.pendingSurprises.map(x => x.key), ['during-observation']);
});

test('runtime loss clears presence even when the display ledger was already full', async t => {
  const f = await setup(t);
  const id = n => n.toString(16).padStart(32, '0');
  for (let n = 1; n <= 129; n++) {
    const r = report('working', 'working', 1); r.action.correlation_id = id(n); r.action.args.mission = id(n);
    f.deck.products.get('h_pip')?.admitted.add(id(n)); // an owner request admitted this mission
    await f.say(emit => emit(r), `mission ${n}`);
  }
  assert.equal(f.sidecar.view.intent, null);
  let release;
  f.connector.act = () => new Promise(resolve => { release = resolve; });
  f.script.run = emit => emit({ type: 'minecraft.act', guest: 'product', action: { id: 'c'.repeat(32),
    correlation_id: id(200), args: { op: 'mc.goto', args_json: '{"x":1,"y":64,"z":2}' } } });
  await f.deck.controls.chat('come here');
  for (let i = 0; i < 50 && !release; i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(release);
  assert.notEqual(f.sidecar.view.presence.mood, 'idle');
  await f.loseRuntime();
  release({ source: 'adapter', result: { status: 'done' } });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.mood, 'idle');
});

test('a reply spoken while the mission is working is shown as the done label once the mission finishes', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op === 'mc.reply'
    ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'done', code: 'stopped' } });
  await f.say(emit => {
    emit(report('planning', 'working', 0, 1, 'planning'));
    emit({ type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { text: 'Come on over, I am here!' } } });
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.recent_events.some(e => e.type === 'presence.update' && e.data.mood === 'done'), false);
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.mood, 'done');
  assert.equal(f.sidecar.view.presence.label, 'Come on over, I am here!');
});

test('selecting a helper with a retained needs_help mission restores its presence', async t => {
  const f = await setup(t);
  f.connector.routes.set('h_dot', { server: 'paper', generation: 1 });
  f.notify('body.appeared', { name: 'Dot', owner: { player: 'p_owner', online: true } }, 'h_dot');
  await f.say(emit => emit(report('needs_help', 'needs_help', 0, 1, 'needs help')), 'build me a small house', 'h_pip');
  assert.equal(f.sidecar.view.presence.mood, 'snag');
  await f.deck.controls.selectHelper('h_dot');
  assert.equal(f.sidecar.view.presence.mood, 'idle');
  await f.deck.controls.selectHelper('h_pip');
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
  assert.equal(f.sidecar.view.presence.mood, 'snag');
});

test('a refused final reply never promotes an earlier interim reply to the done label', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : args.text === 'I will check.' ? { status: 'done', code: 'shown', evidence: { shown: args.text } }
      : { status: 'rejected', code: 'moderation_dropped' } });
  const say = (text, id) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: mission, args: { text } } });
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('I will check.', 'b')); });
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(say('Final answer.', 'c')), 'again');
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.notEqual(f.sidecar.view.presence.label, 'I will check.');
});

test('a reply from another mission neither replaces the held reply nor paints a finished mission', async t => {
  const f = await setup(t);
  const other = '8'.repeat(32);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : { status: 'done', code: 'shown', evidence: { shown: args.text } } });
  const say = (text, id, corr = mission) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: corr, args: { text } } });
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('A reply', 'b')); });
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(say('B reply', 'c', other)), 'again');
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.label, 'A reply');
  await f.say(emit => emit(say('B late', 'd', other)), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.notEqual(f.sidecar.view.presence.label, 'B late');
  assert.notEqual(f.sidecar.view.presence.label, 'B reply');
});

test('a refused reply from another mission keeps the held reply of the current mission', async t => {
  const f = await setup(t);
  const other = '8'.repeat(32);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : args.text === 'A reply' ? { status: 'done', code: 'shown', evidence: { shown: args.text } }
      : { status: 'rejected', code: 'moderation_dropped' } });
  const say = (text, id, corr = mission) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: corr, args: { text } } });
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('A reply', 'b')); });
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(say('B refused', 'c', other)), 'again');
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.label, 'A reply');
});

test('a refused final reply never completes an answer-only mission', async t => {
  const f = await setup(t);
  f.connector.act = async (op) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : { status: 'rejected', code: 'moderation_dropped' } });
  const say = (text, id) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: mission, args: { text } } });
  await f.say(emit => { emit(say('What is your name?', 'b')); emit(report('answered', 'done', 1, 1, 'answered')); }, 'what is your name?');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
});

test('a refused final reply reconciles progress, and a truncated final reply never completes the mission', async t => {
  const f = await setup(t);
  f.connector.replyLimit = () => 5;
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : { status: 'done', code: 'shown', evidence: { shown: args.text } } });
  const say = (text, id) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: mission, args: { text } } });
  await f.say(emit => { emit(say('x: 1234567890, z: 55', 'b')); emit(report('answered', 'done', 1, 1, 'answered')); }, 'where am i?');
  await new Promise(r => setTimeout(r, 20));
  const s = slow(f.sidecar.view);
  assert.equal(s.status, 'needs_help');
  assert.deepEqual(s.progress, { done: 0, total: 1, unit: 'steps', phase: 'needs help' });
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
});

test('a report for a mission no owner request admitted never hijacks the focused mission', async t => {
  const f = await setup(t);
  const stray = report('answered', 'done', 1, 1, 'answered');
  stray.action.correlation_id = '8'.repeat(32); stray.action.args.mission = '8'.repeat(32);
  await f.say(emit => { emit(report('planning', 'working', 0, 3, 'planning')); emit(stray); });
  assert.equal(slow(f.sidecar.view).status, 'working');
  assert.equal(f.sidecar.view.presence.label === 'Done!', false);
});

test('a refusal from another mission does not erase the current mission refusal marker', async t => {
  const f = await setup(t);
  const other = '8'.repeat(32);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : { status: 'rejected', code: 'moderation_dropped' } });
  const say = (text, id, corr = mission) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: corr, args: { text } } });
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('A final', 'b')); });
  await new Promise(r => setTimeout(r, 20));
  await f.deck.products.get('h_pip').admitted.add(other);
  await f.say(emit => emit(say('B refused', 'c', other)), 'again');
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
});

test('unadmitted speech neither paints done nor evicts an admitted mission refusal marker', async t => {
  const f = await setup(t);
  const hex = n => n.toString(16).padStart(32, '0');
  const say = (text, id, corr = mission) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: corr, args: { text } } });
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : args.text.startsWith('stray shown') ? { status: 'done', code: 'shown', evidence: { shown: args.text } } : { status: 'rejected', code: 'moderation_dropped' } });
  await f.say(emit => emit(say('stray shown', 'e', hex(900))), 'hello');
  assert.notEqual(f.sidecar.view.presence.label, 'stray shown');
  assert.notEqual(f.sidecar.view.presence.mood, 'done');
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('A final', 'b')); }, 'again');
  await f.say(emit => { for (let n = 1; n <= 40; n++) emit(say(`stray ${n}`, 'c', hex(n))); }, 'again');
  await new Promise(r => setTimeout(r, 40));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(slow(f.sidecar.view).status, 'needs_help');
});

test('a report whose mission differs from its correlation never clears a held reply', async t => {
  const f = await setup(t);
  f.connector.act = async (op, _b, args) => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' }
    : { status: 'done', code: 'shown', evidence: { shown: args.text } } });
  const say = (text, id) => ({ type: 'speech.speak_chunk', guest: 'face', action: { id: id.repeat(32), correlation_id: mission, args: { text } } });
  const bad = report('failed', 'failed', 0, 1, 'x'); bad.action.correlation_id = '9'.repeat(32);
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say('Exact reply', 'b')); emit(bad); });
  await new Promise(r => setTimeout(r, 20));
  await f.say(emit => emit(report('answered', 'done', 1, 1, 'answered')), 'again');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(f.sidecar.view.presence.label, 'Exact reply');
});

test('a mismatched-correlation report is not downgraded by the refusal ledger', async t => {
  const f = await setup(t);
  f.connector.act = async op => ({ source: 'adapter', result: op !== 'mc.reply' ? { status: 'done', code: 'stopped' } : { status: 'rejected', code: 'moderation_dropped' } });
  const say = { type: 'speech.speak_chunk', guest: 'face', action: { id: 'b'.repeat(32), correlation_id: mission, args: { text: 'x' } } };
  const bad = report('answered', 'done', 1, 1, 'answered'); bad.action.correlation_id = '9'.repeat(32);
  await f.say(emit => { emit(report('planning', 'working', 0, 1, 'planning')); emit(say); emit(bad); });
  const bus = f.sidecar.view.recent_events.filter(e => e.type === 'bus' && e.data.event?.args?.intent_status);
  assert.equal(bus.at(-1).data.event.args.intent_status, 'done');
});

test('Deck Stop fences dispatch immediately and preserves work until Paper confirms', { timeout: 5000 }, async t => {
  const f = await setup(t);
  const move = Promise.withResolvers(), moveEntered = Promise.withResolvers();
  const refused = Promise.withResolvers(), stopEntered = Promise.withResolvers();
  const confirmed = Promise.withResolvers(), retryEntered = Promise.withResolvers();
  const arrived = { source: 'adapter', result: { status: 'done', code: 'arrived' } };
  const rejection = { source: 'adapter', result: { status: 'rejected', code: 'not_in_claim' } };
  const stopped = { source: 'adapter', result: { status: 'done', code: 'stopped' } };
  let stops = 0;
  f.connector.act = async (op, _body, _args, options) => {
    if (op === 'mc.goto') {
      f.sidecar.emit('trace.action', { id: 10, body: 'h_pip', op, phase: 'dispatch-attempt' });
      moveEntered.resolve(options.admit());
      return move.promise;
    }
    assert.equal(op, 'mc.stop');
    assert.equal(options.admit()(), true);
    f.sidecar.emit('trace.action', { id: stops + 1, body: 'h_pip', op, phase: 'dispatch-attempt' });
    if (++stops === 1) {
      stopEntered.resolve();
      return refused.promise;
    }
    retryEntered.resolve();
    return confirmed.promise;
  };
  f.script.run = emit => {
    emit(report('working', 'working', 0, 1));
    emit({ type: 'minecraft.act', guest: 'product', action: { id: 'b'.repeat(32), correlation_id: mission,
      args: { op: 'mc.goto', args_json: '{"x":1,"y":70,"z":1}' } } });
  };
  try {
    await f.deck.controls.chat('Come here');
    const admitMove = await moveEntered.promise;
    assert.equal(admitMove(), true);
    assert.equal(slow(f.sidecar.view).status, 'working');
    const presence = f.sidecar.view.presence;
    assert.equal(presence.mood, 'working');

    const stop = f.deck.controls.cancel();
    assert.equal(admitMove(), false);
    await stopEntered.promise;
    f.deck.refresh();
    assert.equal(slow(f.sidecar.view).status, 'working');
    assert.deepEqual(f.sidecar.view.presence, presence);

    f.sidecar.emit('trace.action', { id: 1, body: 'h_pip', op: 'mc.stop', phase: 'result',
      source: 'adapter', ...rejection.result });
    assert.deepEqual(f.sidecar.view.presence, presence);
    refused.resolve(rejection);
    assert.equal((await stop).paused, false);
    f.sidecar.emit('trace.action', { id: 10, body: 'h_pip', op: 'mc.goto', phase: 'result',
      source: 'adapter', status: 'cancelled' });
    move.resolve(arrived);
    await f.deck.products.get('h_pip').idle;
    f.deck.refresh();
    assert.equal(admitMove(), false);
    assert.equal(slow(f.sidecar.view).status, 'working');
    assert.deepEqual(f.sidecar.view.presence, presence);
    assert.equal(f.events.some(e => e.kind === 'host.cancel' || e.kind === 'body.receipt'), false);

    const retry = f.deck.controls.cancel();
    f.deck.refresh();
    assert.equal(f.sidecar.view.presence.mood, 'working');
    await retryEntered.promise;
    confirmed.resolve(stopped);
    assert.equal((await retry).paused, true);
    assert.equal(f.sidecar.view.intent, null);
    assert.equal(f.sidecar.view.presence.mood, 'idle');
    assert.equal(f.events.filter(e => e.kind === 'host.cancel').length, 1);
  } finally {
    move.resolve(arrived);
    refused.resolve(rejection);
    confirmed.resolve(stopped);
  }
});