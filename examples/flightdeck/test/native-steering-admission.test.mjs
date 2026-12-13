// Deferred commit/admission races; fake host and connector, not live Paper proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { NativeProduct } from '../native-product.mjs';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const corr = '1'.repeat(32), actionId = '2'.repeat(32), requestId = '3'.repeat(32);

for (const hold of ['commit', 'dispatch']) test(`steering fences old-plan action held at ${hold}`, async t => {
  const entered = deferred(), release = deferred();
  const connector = new EventEmitter(), events = [], sent = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    const admit = options.admit();
    if (hold === 'dispatch') { entered.resolve(); await release.promise; }
    if (!admit()) return { source: 'local', result: { status: 'refused', code: 'host_action_superseded' } };
    sent.push(op);
    return { source: 'adapter', result: { status: 'done' } };
  };
  let emit, drafts = 0;
  const model = () => emit({ type: 'llm.complete', guest: 'product', request: {
    id: requestId, model: 'minecraft-planner', correlation_id: corr, input: { prompt: 'plan' } } });
  const host = { boot: async () => ({}), close() {}, trace: () => events, async event(guest, event) {
    events.push(event);
    if (event.kind === 'user.request') model();
    if (event.kind === 'model.result' && ++drafts === 1) {
      if (hold === 'commit') { entered.resolve(); await release.promise; }
      emit({ type: 'minecraft.act', guest: 'product', action: {
        id: actionId, correlation_id: corr, args: { op: 'mc.goto', args_json: '{}' } } });
    }
    if (event.kind === 'body.not_dispatched') model();
  } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    createHost: options => { emit = options.onOutput; return host; },
    modelPort: { dispatch: async message => ({ kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: { action: null } } }) } });
  t.after(() => product.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared', params: {
    body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  const turn = product.chat('Build a park', { correlation_id: corr });
  await entered.promise;
  const steer = product.steer('Do not move');
  release.resolve();
  await steer;
  await turn;
  assert.deepEqual(sent, [], 'old plan never crosses adapter dispatch');
  const index = events.findIndex(e => e.kind === 'body.not_dispatched');
  assert.ok(index > events.findIndex(e => e.kind === 'user.steer'));
  assert.equal(events.filter(e => e.kind === 'body.receipt').length, 0, 'suppression is not a world receipt');
  assert.equal(drafts, 2, 'suppression triggers a replacement planner round');
});
test('approach retry suppression preserves the initial real adapter receipt', async () => {
  const { actWithApproach } = await import('../native-approach.mjs');
  let sends = 0;
  const original = { source: 'adapter', result: { status: 'rejected', code: 'out_of_reach' } };
  const result = await actWithApproach({ op: 'mc.place', args: { x: 1, y: 70, z: 1 },
    playProfile: 'creative-sandbox', act: async () => {
      if (++sends === 1) return original;
      if (sends === 2) return { source: 'adapter', result: { status: 'done' } };
      const error = Error('suppressed retry'); error.steeringNotDispatched = true; throw error;
    } });
  assert.equal(result, original);
  assert.equal(sends, 3);
});
