// Committed-host transport fixture, not Wasm/Paper or live-model proof.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { NativeProduct, NATIVE_PRODUCT_SOURCES } from '../native-product.mjs';

for (const interrupted of [false, true]) test(`planner batch is ordered before sequential guest admission (interrupted=${interrupted})`, async t => {
  const connector = new EventEmitter(), calls = [], receipts = [], admitted = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    const admit = options.admit();
    assert.equal(typeof admit === 'function' ? admit() : admit, true);
    calls.push({ op, args });
    return { source: 'adapter', result: { status: interrupted ? 'failed' : 'done' } };
  };
  const strips = [14, 39].flatMap(x => [0, 3].map(z => ({ skill: 'fill_area', args_json: JSON.stringify({ x, y: 64, z, x2: x + 24, y2: 64, z2: z + 2, block: 'minecraft:stone' }) })));
  // Slow alternates halves, with a manual goto before every strip.
  const alternating = [strips[0], strips[2], strips[1], strips[3]];
  const actions = alternating.flatMap(s => {
    const { x, y, z } = JSON.parse(s.args_json);
    return [{ skill: 'goto', args_json: JSON.stringify({ x, y, z }) }, s];
  });
  const corr = '1'.repeat(32), request = '2'.repeat(32);
  let emit, queue = [], serial = 3;
  const dispatchNext = () => {
    const step = queue.shift();
    if (step) emit({ type: 'minecraft.act', guest: 'product', action: { id: String(serial++).padStart(32, '0'), correlation_id: corr,
      args: { op: 'mc.' + step.skill, args_json: step.args_json } } });
  };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: async () => ({ kind: 'llm.reply', correlation_id: request,
      payload: { reply: { action: null, disposition: 'done', actions } } }) },
    createHost: options => {
      emit = options.onOutput;
      return { boot: async () => {}, close() {}, trace: () => [], async event(guest, event) {
        if (event.kind === 'user.request') emit({ type: 'llm.complete', guest: 'product', request: { id: request,
          model: 'minecraft-planner', correlation_id: corr, input: { prompt: '{}' } } });
        if (event.kind === 'model.result') {
          queue = JSON.parse(event.payload.decision_json).actions;
          admitted.push(...queue); dispatchNext();
        }
        if (event.kind === 'body.receipt') {
          receipts.push(event.payload.action_id);
          if (JSON.parse(event.payload.outcome_json).result.status === 'done') dispatchNext();
          else queue = [];
        }
      } };
    },
  });
  t.after(() => product.close());
  const notify = (method, data) => connector.emit('notification', { server: 'paper', message: { method, params: { body: 'h_pip', data } } });
  notify('body.appeared', { owner: { player: 'p_owner', online: true, data_class: 'adult' }, capabilities: { creative: true } });
  await product.deliver({ kind: 'world.observation', source: NATIVE_PRODUCT_SOURCES.world, seq: 1, correlation_id: corr,
    payload: { state: { wire_json: JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data: {
      pos: { x: 51, y: 64, z: 1 }, owner: { player: 'p_owner', online: true } } } }) } } });
  await product.chat('Build the floor', { correlation_id: corr });
  assert.deepEqual(admitted, [strips[2], strips[3], strips[1], strips[0]], 'starts from current east-side position');
  assert.deepEqual(calls.map(c => c.op), Array(interrupted ? 1 : 4).fill('mc.fill_area'));
  assert.equal(receipts.length, interrupted ? 1 : 4, 'no synthetic goto receipts');
});
