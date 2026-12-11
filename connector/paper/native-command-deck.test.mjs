// Owned Paper + real embedded Wasm; authored model port is not live inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, until, serverPos, agree } from '../../driver/conformance/fixture.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { launch } from '../../examples/aide-command-deck/run.mjs';

test('native Deck HTTP chat commits Wasm action, Paper receipt, Face, HUD and head bubble',
  { skip: process.env.CRAFTMAX_NATIVE_DECK_PAPER !== '1', timeout: 120000 }, async t => {
  let f;
  // Exact authored prose exercises the authenticated adult reply path.
  t.after(async () => {
    if (f?.data.owner.data_class === 'minor') await f.r.run('helper class Owner minor');
  });
  f = await fixture(t);
  const directory = mkdtempSync(join(tmpdir(), 'native-deck-paper-'));
  let runtime;
  t.after(async () => {
    const child = runtime?.deck.products.get(f.body)?.host.process.child;
    const exited = child && child.exitCode === null && child.signalCode === null ? once(child, 'exit') : null;
    await runtime?.close();
    await exited;
    rmSync(directory, { recursive: true, force: true });
  });
  await f.r.run('helper class Owner adult');
  const endpoint = endpointConfig(), tokenFile = join(directory, 'adapter.token');
  writeFileSync(tokenFile, endpoint.token, { mode: 0o600 });
  await f.r.run('tp Owner 6.0 78 0.0');
  await until(() => f.o.bot.entity.position.distanceTo({ x: 6, y: 78, z: 0 }) < 0.1);
  f.c.close(); await f.c.whenClosed();
  const replyText = 'I arrived beside you.', prompts = [], actionBars = [];
  f.o.bot._client.on('packet', (data, meta) => {
    if (meta.name === 'action_bar') actionBars.push(JSON.stringify(data));
  });
  runtime = await launch({ ...process.env, CRAFTMAX_BODY: f.body, CRAFTMAX_OWNER: f.data.owner.player,
    ADAPTER_TOKEN_FILE: tokenFile, ADAPTER_URL: endpoint.url, COMMAND_DECK_PORT: '0',
    CRAFTMAX_STATE_ROOT: directory, CRAFTMAX_INIT: '1', LLM_MODEL: 'authored-test-model' }, {
    modelPort: { dispatch: async message => {
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      const receipts = prompt.adapter_receipts_json.map(value => JSON.parse(value));
      if (receipts.length) {
        assert.equal(receipts.at(-1).outcome.source, 'adapter');
        assert.equal(receipts.at(-1).outcome.result.code, 'arrived');
      }
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: {
        reply: receipts.length ? { reply: replyText, action: null }
          : { reply: '', action: { skill: 'come', args_json: '{}' } } } };
    } },
  });
  const product = runtime.deck.products.get(f.body);
  const observed = (predicate, timeout) => until(() => {
    assert.deepEqual(runtime.sidecar.view.errors, [], 'Native Deck reported an error');
    return predicate();
  }, timeout);
  await observed(() => runtime.sidecar.view.status.connected && product.current(product.epoch) &&
    !runtime.sidecar.view.status.busy &&
    runtime.sidecar.view.state?.body === f.body &&
    runtime.sidecar.view.bodies.some(b => b.body === f.body && b.owner?.data_class === 'adult') &&
    product.trace().some(e => e.guest === 'product' && e.kind === 'world.observation'), 20000);
  const response = await fetch(runtime.origin + '/api/chat', { method: 'POST', headers: {
    origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Come beside me.' }) });
  assert.equal(response.status, 200, JSON.stringify({ response: await response.clone().text(), errors: runtime.sidecar.view.errors }));
  await observed(() => runtime.sidecar.view.chat.some(m => m.text === replyText), 30000);
  assert.equal(prompts.length, 2);
  const observation = prompts[0].observation_wire_json;
  assert.ok(Buffer.byteLength(observation) <= 16384);
  const state = JSON.parse(observation);
  assert.equal(state.method, 'mc.state');
  assert.equal(state.params.body, f.body);
  assert.equal(state.params.data.owner.player, f.data.owner.player);
  await agree(f, { x: 6, y: 78, z: 0 }, 1.5);
  const result = runtime.sidecar.snapshot().recent_events.find(e => e.type === 'action.result');
  assert.equal(result.data.receipt.source, 'adapter');
  assert.equal(result.data.receipt.result.code, 'arrived');
  await until(() => runtime.sidecar.snapshot().recent_events.some(e => e.type === 'hud.update' && e.data.text === replyText));
  await until(() => actionBars.some(value => value.includes(replyText)));
  await until(async () => (await f.r.run('data get entity @e[type=minecraft:text_display,limit=1] text')).includes('arrived'));
  const trace = await (await fetch(runtime.origin + '/api/trace?format=md')).text();
  assert.match(trace, /Come beside me/); assert.match(trace, /arrived/);
  const committed = product.trace();
  assert.ok(committed.some(e => e.guest === 'product' && e.kind === 'body.receipt'));
  assert.ok(committed.some(e => e.guest === 'face' && e.kind === 'face.say'));
  console.log(JSON.stringify({ proof: 'native Deck + Wasm + Paper receipt + Face + ActionBar + TextDisplay',
    model: 'authored, not live inference', observationBytes: Buffer.byteLength(observation),
    position: await serverPos(f), nativeCommits: committed.length }));
});
