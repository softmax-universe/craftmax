// Real resident companion/Wasm/WAL benchmark; no Minecraft or live model claim.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../flightdeck/native-product.mjs';
import { CogletHost } from '../flightdeck/coglet-host.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion', import.meta.url));
const corr = '7'.repeat(32);

test('ten queued fill/place receipts commit in under 300ms through the resident companion', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-latency-'));
  const stateRoot = join(dir, 'state');
  let product, recovered;
  t.after(async () => {
    await product?.close();
    await recovered?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await promisify(execFile)(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 60000 });
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = () => assert.fail('benchmark must not dispatch a world effect');
  product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch: () => assert.fail('benchmark uses an authored decision') },
    stateRoot, bin, timeoutMs: 60000 });
  // Boot only the host: this benchmark isolates commitReceipt, not memory indexing.
  await product.host.boot();
  product.busy = true;
  // commitReceipt checks the same live route custody as production.
  product.route = connector.routes.get('h_pip');
  product.live = true;
  const native = (source, kind, payload) => product.native('product', source, kind, payload, corr);
  const wire = i => JSON.stringify({ method: 'mc.state', params: { body: 'h_pip',
    data: { pos: { x: 0, y: 70, z: 0 }, changed_cell: i } } });
  product.observation = wire(-1);
  await product.flushObservation(corr);
  await native(sources.user, 'user.request', { intent: 'Place ten grounded stone cells.',
    play_profile: 'creative-sandbox', advertised_ops: ['mc.fill_area', 'mc.place'] });
  const request = product.host.trace().at(-1).llm_requests[0];
  assert.ok(request);
  const actions = Array.from({ length: 10 }, (_, i) => ({ skill: i % 2 ? 'place' : 'fill_area',
    args_json: JSON.stringify({ x: i, y: 70, z: 0, block: 'minecraft:stone',
      ...(i % 2 ? {} : { x2: i, y2: 70, z2: 0 }) }) }));
  await native(sources.planner, 'model.result', { request_id: request.id,
    decision_json: JSON.stringify({ reply: '', actions }) });
  const pid = product.host.process.child.pid;
  const actionIds = new Set();
  const timings = [];
  const started = performance.now();
  for (let i = 0; i < 10; i++) {
    const action = product.outputs.filter(o => o.type === 'minecraft.act').at(-1)?.action;
    assert.ok(action, `queued action ${i} absent`);
    assert.ok(!actionIds.has(action.id), `queued action ${i} reused a settled flight`);
    actionIds.add(action.id);
    assert.equal(action.args.op, i % 2 ? 'mc.place' : 'mc.fill_area');
    // Change every sample: exercise atomic sample+receipt, not observation dedupe.
    product.observation = wire(i);
    const before = performance.now();
    await product.commitReceipt(0, action.id, corr, JSON.stringify({ id: `adapter-${i}`,
      source: 'adapter', result: { status: 'done', code: 'placed' } }));
    timings.push(performance.now() - before);
  }
  const elapsed = performance.now() - started;
  t.diagnostic(`per receipt pair ms: ${timings.map(ms => ms.toFixed(1)).join(', ')}`);
  t.diagnostic(`10 atomic observation + receipt commits: ${elapsed.toFixed(1)}ms; resident pid ${pid}`);
  assert.equal(product.host.process.child.pid, pid);
  const trace = product.host.trace();
  assert.equal(trace.filter(e => e.kind === 'body.receipt').length, 10);
  assert.equal(trace.filter(e => e.kind === 'world.observation').length, 1,
    'receipt samples must coalesce into the same durable step, not ten extra commits');
  assert.equal(new Set(trace.map(e => e.record_hash)).size, trace.length);
  assert.ok(elapsed < 300, `receipt commits took ${elapsed.toFixed(1)}ms (budget 300ms)`);
  // Drop the resident owner, reopen its actual WAL, and never replay old effects.
  await product.close();
  const outputs = [];
  recovered = new CogletHost({ stateRoot, bin, timeoutMs: 60000, onOutput: o => outputs.push(o) });
  await recovered.boot();
  assert.deepEqual(outputs, []);
  await recovered.event('product', { source: sources.user, kind: 'host.cancel', payload: {},
    correlation_id: '8'.repeat(32), seq: product.seq + 1, logical_time: product.seq + 1 });
  assert.ok(outputs.every(o => o.type !== 'minecraft.act'));
});
