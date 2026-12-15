// Owned Paper + real embedded Wasm; authored model port is not live inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, until, serverPos, agree } from '../../driver/conformance/fixture.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
// This retained embedded-Wasm acceptance uses the historical host, not the daemon-only UI.
import { launch } from '../../examples/flightdeck/test-support/legacy-launch.mjs';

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
    await runtime?.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await f.r.run('helper class Owner adult');
  const endpoint = endpointConfig(), tokenFile = join(directory, 'adapter.token');
  writeFileSync(tokenFile, endpoint.token, { mode: 0o600 });
  await f.r.run('tp Owner 6.0 78 0.0');
  await until(() => f.o.bot.entity.position.distanceTo({ x: 6, y: 78, z: 0 }) < 0.1);
  f.c.close(); await f.c.whenClosed();
  const replyText = 'I arrived beside you.';
  // The head bubble wraps long labels with a single newline (HelperHud.bubbleText); compare the unwrapped text.
  const bubbleText = `🎙️ [->${f.data.name.replace(/^\[AI\]\s*/, '')}] Come beside me.`;
  const prompts = [], ownerChat = [], actionBars = [], bubblePackets = [];
  // ViaProxy/Mineflayer decode NBT modified-UTF-8 surrogate pairs (6 bytes) as six U+FFFD; restore the 🎙 microphone.
  const repair = text => typeof text === 'string' ? text.replace(/\uFFFD{6}/g, '\u{1F399}') : text;
  const literal = component => repair(component?.type === 'string' ? component.value : component?.value?.text?.value);
  const textIndex = f.o.bot.registry.entitiesByName.text_display.metadataKeys.indexOf('text');
  assert.ok(textIndex >= 0);
  f.o.bot.on('messagestr', (text, position) => { if (position === 'system') ownerChat.push(text); });
  f.o.bot._client.on('packet', (data, meta) => {
    if (meta.name === 'action_bar') actionBars.push(literal(data.text));
    if (meta.name === 'entity_metadata' && data.metadata.some(field => field.key === textIndex && literal(field.value)?.replace(/\n/g, ' ') === bubbleText)) {
      const display = f.o.bot.entities[data.entityId];
      if (display?.name === 'text_display') bubblePackets.push(display.uuid);
    }
  });
  runtime = await launch({ ...process.env, CRAFTMAX_BODY: f.body, CRAFTMAX_OWNER: f.data.owner.player,
    ADAPTER_TOKEN_FILE: tokenFile, ADAPTER_URL: endpoint.url, COMMAND_DECK_PORT: '0',
    CRAFTMAX_STATE_ROOT: directory, CRAFTMAX_INIT: '1', LLM_MODEL: 'authored-test-model' }, {
    modelPort: { dispatch: async message => {
      if (message.payload.purpose === 'native-fast-concierge') return {
        kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
          // Core routes only acknowledged work with a string context hint.
          face_reply: { kind: 'ack', text: 'Coming beside you.' },
          route_slow: { mode: 'start', intent: 'Come beside me.', context_hint: '' },
        } },
      };
      const prompt = JSON.parse(message.payload.prompt); prompts.push(prompt);
      const receipts = prompt.adapter_receipts_json.map(value => JSON.parse(value));
      if (receipts.length) {
        assert.equal(receipts.at(-1).outcome.source, 'adapter');
        assert.equal(receipts.at(-1).outcome.result.code, 'arrived');
      }
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: {
        reply: receipts.length ? { reply: replyText, action: null, disposition: 'done' }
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
  await observed(() => runtime.sidecar.view.chat.some(m =>
    m.body === f.body && m.text === replyText && m.receipt === true && m.source === 'adapter'), 30000);
  const face = runtime.sidecar.snapshot().recent_events.find(e => e.type === 'bus' &&
    e.data.publisher === 'native/face' && e.data.receipt?.result?.evidence?.shown === replyText);
  assert.equal(face?.data.receipt.source, 'adapter');
  assert.equal(face.data.receipt.result.status, 'done');
  assert.equal(face.data.receipt.result.code, 'shown');
  assert.equal(face.data.receipt.result.evidence.shown, replyText);
  await observed(() => ownerChat.includes(`${f.data.name}: ${replyText}`));
  assert.equal(prompts.length, 2);
  const observation = prompts[0].observation_wire_json;
  assert.ok(Buffer.byteLength(observation) <= 16384);
  const state = JSON.parse(observation);
  assert.equal(state.method, 'mc.state');
  assert.equal(state.params.body, f.body);
  assert.equal(state.params.data.owner.player, f.data.owner.player);
  await agree(f, { x: 6, y: 78, z: 0 }, 1.5);
  const result = runtime.sidecar.snapshot().recent_events.find(e => e.type === 'action.result' &&
    e.data.receipt?.result?.code === 'arrived');
  assert.equal(result.data.receipt.source, 'adapter');
  assert.equal(result.data.receipt.result.code, 'arrived');
  assert.ok(!actionBars.some(text => text && /Thinking|Moving|waiting for orders|I arrived/.test(text)));
  const subtitle = async (state, text) => {
    const response = await fetch(runtime.origin + '/api/voice/hud', { method: 'POST', headers: {
      origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify({ state, text, turn: 'paper-ptt' }) });
    assert.equal(response.status, 200);
  };
  const voicePrefix = `🎙️ [->${f.data.name.replace(/^\[AI\]\s*/, '')}] `;
  await subtitle('listening');await until(() => actionBars.includes(`${voicePrefix}▌`));
  await subtitle('partial', 'Come beside');await until(() => actionBars.includes(`${voicePrefix}Come beside ▌`));
  await subtitle('final', 'Come beside me.');await until(() => actionBars.includes(`${voicePrefix}Come beside me.`));
  await until(() => runtime.sidecar.snapshot().recent_events.some(e => e.type === 'hud.update' && e.data.text === `${voicePrefix}Come beside me.`));
  // Match the server's helper UUID tag against the display UUID observed in the owner's metadata packet.
  const displaySelector = `@e[type=minecraft:text_display,nbt={BukkitValues:{"craftmaxadapter:helper_bubble":"${f.e.uuid}"}},limit=1]`;
  const displayUuid = await until(async () => {
    const result = await f.r.run(`data get entity ${displaySelector} UUID`);
    const words = result.match(/\[I; (-?\d+), (-?\d+), (-?\d+), (-?\d+)\]/)?.slice(1);
    if (!words) return false;
    const hex = words.map(word => (Number(word) >>> 0).toString(16).padStart(8, '0')).join('');
    const uuid = hex.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5');
    return bubblePackets.includes(uuid) && uuid;
  });
  await until(() => actionBars.at(-1) === '', 5000);
  assert.ok(!actionBars.some(text => text && text.includes('[AI]')));
  const trace = await (await fetch(runtime.origin + '/api/trace?format=md')).text();
  assert.match(trace, /Come beside me/); assert.match(trace, /arrived/);
  const committed = product.trace();
  assert.ok(committed.some(e => e.guest === 'product' && e.kind === 'body.receipt'));
  assert.ok(committed.some(e => e.guest === 'face' && e.kind === 'face.say'));
  console.log(JSON.stringify({ proof: 'native Deck + Wasm + Paper receipt + Face + ActionBar + TextDisplay',
    model: 'authored, not live inference', observationBytes: Buffer.byteLength(observation),
    position: await serverPos(f), displayUuid, nativeCommits: committed.length }));
});
