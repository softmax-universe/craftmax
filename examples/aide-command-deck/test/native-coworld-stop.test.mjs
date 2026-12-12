// Stop must fence inference even while advisory memory is awaiting I/O.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeProduct } from '../native-product.mjs';

test('Stop during memory flush prevents planner dispatch', async t => {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async () => ({ source: 'adapter', result: { status: 'done', code: 'stopped' } });
  let emit, modelCalls = 0, release, entered;
  const held = new Promise(r => { release = r; });
  const blocked = new Promise(r => { entered = r; });
  const host = { boot: async () => ({}), close() {}, event: async (guest, event) => {
    if (event.kind === 'user.request') emit({ type: 'llm.complete', guest: 'product',
      request: { id: '2'.repeat(32), model: 'minecraft-planner', correlation_id: '1'.repeat(32), input: { prompt: 'test' } } });
  } };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch() { modelCalls++; throw Error('unexpected inference'); } },
    createHost(options) { emit = options.onOutput; return host; } });
  t.after(() => product.close());
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await product.boot();
  product.flushMemory = async () => { entered(); await held; };
  const chat = product.chat('build', { correlation_id: '1'.repeat(32) });
  await blocked;
  const stop = product.pause();
  release();
  await Promise.allSettled([chat, stop]);
  assert.equal(modelCalls, 0);
});
