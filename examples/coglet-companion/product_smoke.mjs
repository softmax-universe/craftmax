// Native Wasm/FSF/Face composition with an authored model port and fake adapter.
// This proves real commits and routing, NOT live inference or a Minecraft world.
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

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion', import.meta.url));
const corr = '7'.repeat(32);
const blocks = Array.from({ length: 256 }, (_, i) => ({
  pos: { x: i % 16 - 8, y: 69, z: Math.floor(i / 16) - 8 }, block: 'minecraft:stone',
}));
async function trial(t, { uncertain = false, invalidSkill = false, dense = false, status = 'done' } = {}) {
  const intent = dense ? 'Scan nearby blocks.' : 'Come beside me and confirm when you arrive.';
  const firstAction = dense ? { skill: 'query', args_json: '{"what":"nearest_blocks"}' }
    : { skill: invalidSkill ? 'not_an_installed_skill' : 'come', args_json: '{}' };
  const completionText = dense ? 'I scanned nearby blocks.' : 'I arrived beside you.';
  const tmp = mkdtempSync(join(tmpdir(), 'native-product-'));
  const stateRoot = join(tmp, 'state');
  let product;
  t.after(async () => {
    await product?.close();
    rmSync(tmp, { recursive: true, force: true });
  });
  await promisify(execFile)(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 60000 });
  const connector = new EventEmitter(), calls = [], outputs = [], prompts = [], actionReceipts = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    const final = options.admit(); assert.equal(final(), true);
    calls.push({ op, body, args });
    assert.ok(product.trace().some(e => e.guest === 'product' && e.kind === 'model.result' &&
      e.actions.some(a => a.capability === 'minecraft.act')), 'real native COMMIT must precede body transport');
    return { id: 'adapter-request', source: uncertain ? 'local' : 'adapter',
      result: dense ? { status, code: 'queried', evidence: { what: 'nearest_blocks', blocks } }
        : { status, code: 'arrived', evidence: { pos: { x: 1.25, y: 70, z: -0.001 } } } };
  };
  product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', bin, stateRoot, timeoutMs: 30000,
    modelPort: { dispatch: async message => {
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      assert.equal(prompt.owner_request, invalidSkill && prompts.length > 2 ? 'Can you answer now?' : intent);
      if (invalidSkill && prompts.length === 2) {
        assert.match(JSON.stringify(prompt.plan_validation_errors), /not_an_installed_skill/);
        assert.match(JSON.stringify(prompt.plan_validation_errors), /invalid arguments/);
        assert.deepEqual(prompt.adapter_receipts_json, []);
      }
      assert.ok(prompt.catalog.skills.some(s => s.id === 'come'));
      const reply = prompts.length === 1
        ? { reply: '', action: firstAction }
        : { reply: invalidSkill ? 'Yes, I can answer.' : completionText, action: null, disposition: 'done' };
      if (!invalidSkill && !dense && prompts.length === 2) {
        const receipt = JSON.parse(prompt.adapter_receipts_json[0]);
        assert.equal(receipt.outcome.source, 'adapter');
        assert.equal(receipt.outcome.result.code, 'arrived');
        assert.equal(receipt.outcome.result.evidence.pos.x, 1.25);
      }
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } }, onOutput: output => outputs.push(output),
    onAction: (type, data) => { if (type === 'action.result') actionReceipts.push(data.receipt); } });
  await product.boot();
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  const pos = { x: 1.25, y: 70, z: -0.001 };
  const data = dense && !uncertain && status === 'done' ? { pos, entities: [], near: [],
    scan: Array.from({ length: 500 }, (_, x) => ({ pos: { x, y: 69, z: 0 }, block: 'minecraft:stone' })) } : { pos };
  const wire_json = JSON.stringify({ method: 'mc.state', params: { body: 'h_pip', data } });
  await product.deliver({ source: sources.world, kind: 'world.observation', seq: 1, correlation_id: corr,
    payload: { state: { wire_json } } });
  await product.chat(intent, { correlation_id: corr });
  return { product, calls, outputs, prompts, actionReceipts };
}

test('real product Wasm commits model request, installed action, exact FSF receipt and Face speech', async t => {
  const { product, calls, outputs, prompts } = await trial(t);
  assert.deepEqual(calls, [{ op: 'mc.goto', body: 'h_pip', args: {} }]);
  assert.equal(prompts.length, 2);
  const observation = JSON.parse(prompts[0].observation_wire_json);
  assert.equal(observation.method, 'mc.state');
  assert.equal(observation.params.body, 'h_pip');
  assert.equal(observation.params.data.pos.x, 1.25);
  const trace = product.trace();
  // Coworld indexing, observation and read-through lookups now commit alongside
  // product/Face steps; preserve the exact policy sequence independently.
  const policyTrace = trace.filter(e => e.guest !== 'coworld');
  assert.deepEqual(policyTrace.map(e => `${e.guest}:${e.kind}`), ['product:world.observation', 'product:user.request',
    'product:model.result', 'product:body.receipt', 'product:model.result', 'face:face.say']);
  assert.ok(trace.some(e => e.guest === 'coworld' && e.kind === 'memory.command'));
  assert.ok(trace.every(e => /^[a-f0-9]{64}$/.test(e.record_hash)));
  assert.equal(policyTrace[1].llm_requests.length, 1);
  assert.equal(outputs.find(o => o.type === 'speech.speak_chunk').action.args.text, 'I arrived beside you.');
  assert.equal(outputs.find(o => o.type === 'speech.speak_chunk').guest, 'face');
  assert.equal(outputs.filter(o => o.type === 'product.report').at(-1).action.args.status, 'answered');
});

test('real product Wasm refuses a local done-shaped outcome without continuation or success claim', async t => {
  const { product, calls, outputs, prompts } = await trial(t, { uncertain: true });
  assert.equal(calls.length, 1);
  assert.equal(prompts.length, 1, 'unconfirmed transport may not advance inference');
  assert.equal(outputs.filter(o => o.type === 'product.report').at(-1).action.args.status, 'uncertain');
  assert.ok(product.trace().some(e => e.guest === 'face'));
  assert.ok(!outputs.some(o => o.action.args.text === 'I arrived beside you.'));
});

test('real product Wasm retries an invalid skill with feedback and accepts the next turn', async t => {
  const { product, outputs, calls, prompts } = await trial(t, { invalidSkill: true });
  assert.equal(product.closed, false);
  assert.deepEqual(calls, []);
  const rejected = product.trace().find(e => e.kind === 'model.result');
  assert.match(rejected.record_hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(rejected.actions, []);
  assert.equal(rejected.llm_requests.length, 1, 'rejected plan commits a correction request, not effects');
  assert.equal(prompts.length, 2);
  assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'answered');
  assert.ok(!outputs.some(o => o.action.args.text?.includes("couldn't use that plan")));
  await product.chat('Can you answer now?');
  assert.equal(prompts.length, 3);
  assert.deepEqual(calls, []);
  assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'answered');
  assert.equal(outputs.findLast(o => o.type === 'speech.speak_chunk').action.args.text, 'Yes, I can answer.');
});

test('dense Paper-shaped query receipt reaches real Wasm second inference with bounded evidence', async t => {
  const { calls, prompts, actionReceipts, product, outputs } = await trial(t, { dense: true });
  assert.deepEqual(calls, [{ op: 'mc.query', body: 'h_pip', args: { what: 'nearest_blocks' } }]);
  assert.equal(prompts.length, 2);
  const state = prompts[1].observation_wire_json;
  assert.ok(Buffer.byteLength(state) <= 16384);
  assert.equal(JSON.parse(state).params.data.truncated, true);
  const [full] = actionReceipts;
  assert.deepEqual(full.result.evidence.blocks, blocks);
  assert.ok(Buffer.byteLength(JSON.stringify(full)) > 8192);
  const { outcome } = JSON.parse(prompts[1].adapter_receipts_json[0]);
  assert.ok(Buffer.byteLength(JSON.stringify(outcome)) <= 8192);
  assert.equal(outcome.truncated, true);
  assert.equal(outcome.source, full.source);
  assert.equal(outcome.result.status, full.result.status);
  assert.equal(outcome.result.code, full.result.code);
  assert.equal(outcome.result.evidence.what, 'nearest_blocks');
  const retained = outcome.result.evidence.blocks;
  assert.ok(retained.length > 0 && retained.length < blocks.length);
  assert.deepEqual(retained, blocks.slice(0, retained.length));
  assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'answered');
  assert.equal(product.closed, false);
});

test('real companion commits steering preemption and replans without a fabricated body receipt', { timeout: 60000 }, async t => {
  const tmp = mkdtempSync(join(tmpdir(), 'native-product-steering-'));
  const stateRoot = join(tmp, 'state');
  let product;
  t.after(async () => {
    await product?.close();
    rmSync(tmp, { recursive: true, force: true });
  });
  await promisify(execFile)(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 60000 });
  const connector = new EventEmitter(), prompts = [], outputs = [], calls = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async op => {
    calls.push(op);
    // The transport admission lost a race to owner steering. No adapter work
    // happened: NativeProduct must retire the committed flight via the actual
    // companion's body.not_dispatched binding, not invent a body.receipt.
    await product.steer('No roof; leave room for a porch and furniture');
    throw Object.assign(new Error('superseded before dispatch'), { steeringNotDispatched: true });
  };
  product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', bin, stateRoot,
    timeoutMs: 30000, onOutput: output => outputs.push(output),
    modelPort: { dispatch: async message => {
      prompts.push(JSON.parse(message.payload.prompt));
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: prompts.length === 1
        ? { action: { skill: 'come', args_json: '{}' } }
        : { reply: 'Where should the porch face?', action: null, disposition: 'needs_help' } } };
    } } });
  await product.boot();
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await product.chat('Build a nice big log cabin', { correlation_id: corr });
  const trace = product.trace().filter(e => e.guest === 'product');
  assert.deepEqual(trace.map(e => e.kind), ['user.request', 'model.result', 'user.steer',
    'body.not_dispatched', 'model.result']);
  const preemption = trace.find(e => e.kind === 'body.not_dispatched');
  assert.match(preemption.record_hash, /^[a-f0-9]{64}$/);
  assert.equal(preemption.llm_requests.length, 1, 'retired flight must request a new plan');
  assert.deepEqual(preemption.actions, [], 'preemption is not completion or dispatch');
  assert.equal(prompts.length, 2);
  assert.match(JSON.stringify(prompts[1]), /No roof; leave room for a porch and furniture/);
  assert.deepEqual(prompts[1].adapter_receipts_json, []);
  assert.deepEqual(calls, ['mc.goto']);
  assert.equal(product.closed, false);
  assert.equal(outputs.findLast(o => o.type === 'speech.speak_chunk').action.args.text, 'Where should the porch face?');
});

for (const fence of [{ uncertain: true }, { status: 'started' }]) {
  test('oversized receipt preserves the real Wasm ' + Object.keys(fence)[0] + ' fence', async t => {
    const { calls, prompts, outputs } = await trial(t, { dense: true, ...fence });
    assert.equal(calls.length, 1);
    assert.equal(prompts.length, 1);
    assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'uncertain');
  });
}
