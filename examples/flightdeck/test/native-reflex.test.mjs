// Real Wasm guest + loopback adapter: simple reflexes dispatch without a Slow planner completion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));

async function run(t, text, { slowReply, holdFace = false, refuseMovement = false } = {}) {
  const adapter = await endpoint(t);
  adapter.respond = (ws, frame) => {
    if (holdFace && frame.method === 'mc.reply') return;
    const result = frame.method === 'mc.reply'
      ? { status: 'done', code: 'shown', note: '', evidence: { shown: frame.params.args.text, moderation: 'passed' } }
      : frame.method === 'mc.stop' ? { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } }
      : refuseMovement ? { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} }
      : { status: 'done', code: frame.method === 'mc.follow' ? 'deadline_reached' : 'arrived', note: '', evidence: { pos: { x: 0, y: 64, z: 0 } } };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result }));
  };
  const root = mkdtempSync(join(tmpdir(), 'deck-reflex-')), token = join(root, 'token');
  writeFileSync(token, adapter.config.token);
  const env = { COGLET_BIN: bin, CRAFTMAX_BODY: bodyId(1), CRAFTMAX_OWNER: 'p_19c2b04d', ADAPTER_TOKEN_FILE: token,
    ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root, CRAFTMAX_INIT: '1' };
  const slow = [];
  const modelPort = { async dispatch(message) {
    if (message.payload.purpose === 'native-fast-concierge') return { kind: 'llm.reply', correlation_id: message.correlation_id,
      payload: { reply: { face_reply: { kind: 'ack', text: 'On it!' }, route_slow: { mode: 'start', intent: text, context_hint: '' } } } };
    slow.push(message.payload.purpose);
    return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: slowReply ?? { reply: null, action: null, disposition: 'done' } } };
  } };
  const runtime = await launch(env, { modelPort });
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  await until(() => {
    assert.deepEqual(runtime.sidecar.view.errors, [], 'Native Deck readiness error');
    const product = runtime.deck.products.get(bodyId(1));
    return runtime.deck.isLive(bodyId(1)) && product?.current(product.epoch) && !product.busy;
  });
  const response = await fetch(runtime.origin + '/api/chat', { method: 'POST',
    headers: { origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  assert.equal(response.status, 200, await response.clone().text());
  const physical = () => adapter.applications.filter(frame => frame.method !== 'mc.reply');
  return { runtime, adapter, slow, physical };
}

for (const [text, op] of [['Follow me.', 'mc.follow'], ['Come here.', 'mc.goto']])
  test(`real guest: ${text} dispatches ${op} with no Slow planner completion`, { skip: !existsSync(bin) && 'Build the release companion first', timeout: 120000 }, async t => {
    const { runtime, slow, physical } = await run(t, text);
    await until(() => physical().some(frame => frame.method === op));
    if (op === 'mc.follow') {
      // An unqualified Follow remains active; completion now requires revocation.
      await until(() => physical().filter(frame => frame.method === op).length >= 2);
      assert.equal(runtime.deck.products.get(bodyId(1)).busy, true);
      const stopped = await runtime.deck.products.get(bodyId(1)).pause('test', { explicit: true });
      assert.equal(stopped.paused, true, 'adapter confirmed Stop');
      const count = physical().filter(frame => frame.method === op).length;
      await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(physical().filter(frame => frame.method === op).length, count, 'no renewal after Stop');
    }
    await until(() => !runtime.deck.products.get(bodyId(1)).busy);
    assert.deepEqual(slow, [], 'Slow planner must not be called for an unambiguous reflex');
    // Explicit pause retires the in-flight pump through its existing custody fence.
    assert.deepEqual(runtime.sidecar.view.errors.map(e => e.data.message),
      op === 'mc.follow' ? ['native product custody revoked'] : []);
    if (op !== 'mc.follow') assert.equal(physical().filter(frame => frame.method === op).length, 1);
  });

test('real guest: movement dispatch does not wait for a pending Face receipt', { skip: !existsSync(bin) && 'Build the release companion first', timeout: 120000 }, async t => {
  const { adapter, slow, physical } = await run(t, 'Follow me.', { holdFace: true });
  await until(() => adapter.applications.some(frame => frame.method === 'mc.reply') && physical().some(frame => frame.method === 'mc.follow'));
  assert.deepEqual(slow, []);
});

test('real guest: refused reflex receipt falls back to Slow instead of claiming completion', { skip: !existsSync(bin) && 'Build the release companion first', timeout: 120000 }, async t => {
  const { slow } = await run(t, 'Come here.', { refuseMovement: true });
  await until(() => slow.includes('native-minecraft-plan'));
});

test('real guest: a qualified command still falls back to Slow', { skip: !existsSync(bin) && 'Build the release companion first', timeout: 120000 }, async t => {
  const { runtime, slow, physical } = await run(t, 'Follow me then build a house', { slowReply: { reply: null, action: { skill: 'follow', args_json: '{"dist":3,"seconds":60}' } } });
  await until(() => slow.length >= 1 && physical().some(frame => frame.method === 'mc.follow'));
  assert.ok(slow.includes('native-minecraft-plan'));
});
