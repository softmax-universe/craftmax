// Native Wasm/FSF/Face composition with an authored model port and fake adapter.
// This proves real commits and routing, NOT live inference or a Minecraft world.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NativeProduct, NATIVE_PRODUCT_SOURCES as sources } from '../aide-command-deck/native-product.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('target/release/craftmax-coglet-companion', import.meta.url));
const corr = '7'.repeat(32);
async function trial(t, { uncertain = false, invalidSkill = false } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'native-product-'));
  const stateRoot = join(tmp, 'state');
  let product;
  t.after(async () => {
    if (product) {
      const child = product.host.process.child;
      const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve()
        : new Promise(resolve => child.once('exit', resolve));
      product.close(); await exited;
    }
    rmSync(tmp, { recursive: true, force: true });
  });
  execFileSync(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 60000 });
  const connector = new EventEmitter(), calls = [], outputs = [], prompts = [];
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = async (op, body, args, options) => {
    const final = options.admit(); assert.equal(final(), true);
    calls.push({ op, body, args });
    assert.ok(product.trace().some(e => e.guest === 'product' && e.kind === 'model.result' &&
      e.actions.some(a => a.capability === 'minecraft.act')), 'real native COMMIT must precede body transport');
    return { id: 'adapter-request', source: uncertain ? 'local' : 'adapter',
      result: { status: 'done', code: 'arrived', evidence: { pos: { x: 1.25, y: 70, z: -0.001 } } } };
  };
  product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner', bin, stateRoot, timeoutMs: 30000,
    modelPort: { dispatch: async message => {
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      assert.equal(prompt.owner_request, invalidSkill && prompts.length > 1
        ? 'Can you answer now?' : 'Come beside me and confirm when you arrive.');
      assert.equal(prompt.catalog.skills[0].id, 'come');
      const reply = prompts.length === 1
        ? { reply: '', action: { skill: invalidSkill ? 'goto' : 'come', args_json: '{}' } }
        : { reply: invalidSkill ? 'Yes, I can answer.' : 'I arrived beside you.', action: null };
      if (!invalidSkill && prompts.length === 2) {
        const receipt = JSON.parse(prompt.adapter_receipts_json[0]);
        assert.equal(receipt.outcome.source, 'adapter');
        assert.equal(receipt.outcome.result.code, 'arrived');
        assert.equal(receipt.outcome.result.evidence.pos.x, 1.25);
      }
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } }, onOutput: output => outputs.push(output) });
  await product.boot();
  connector.emit('notification', { server: 'paper', message: { method: 'body.appeared',
    params: { body: 'h_pip', data: { owner: { player: 'p_owner', online: true } } } } });
  await product.deliver({ source: sources.world, kind: 'world.observation', seq: 1, correlation_id: corr,
    payload: { state: { wire_json: '{"method":"mc.state","params":{"body":"h_pip","data":{"pos":{"x":1.25,"y":70,"z":-0.001}}}}' } } });
  await product.chat('Come beside me and confirm when you arrive.', { correlation_id: corr });
  return { product, calls, outputs, prompts };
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
  assert.deepEqual(trace.map(e => `${e.guest}:${e.kind}`), ['product:world.observation', 'product:user.request',
    'product:model.result', 'product:body.receipt', 'product:model.result', 'face:face.say']);
  assert.ok(trace.every(e => /^[a-f0-9]{64}$/.test(e.record_hash)));
  assert.equal(trace[1].llm_requests.length, 1);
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

test('real product Wasm commits an invalid skill refusal and accepts the next turn', async t => {
  const { product, outputs, calls, prompts } = await trial(t, { invalidSkill: true });
  assert.equal(product.closed, false);
  assert.deepEqual(calls, []);
  const refusal = product.trace().find(e => e.kind === 'model.result');
  assert.match(refusal.record_hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(refusal.actions.map(action => action.capability), ['face.say', 'product.report']);
  assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'refused');
  assert.match(outputs.find(o => o.type === 'speech.speak_chunk').action.args.text, /couldn't use that plan/);
  await product.chat('Can you answer now?');
  assert.equal(prompts.length, 2);
  assert.deepEqual(calls, []);
  assert.equal(outputs.findLast(o => o.type === 'product.report').action.args.status, 'answered');
  assert.equal(outputs.findLast(o => o.type === 'speech.speak_chunk').action.args.text, 'Yes, I can answer.');
});
