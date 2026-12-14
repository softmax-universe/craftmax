// Real companion and loopback adapter, based on the cold review's restart repro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run.mjs';

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));

for (const interrupt of ['model', 'action']) test('real Wasm restarts with a retained ' + interrupt, {
  skip: !existsSync(bin) && 'Build the release companion first', timeout: 120000,
}, async t => {
  const adapter = await endpoint(t, { hold: true });
  // The core Fast router emits an advisory Face ACK before Slow dispatch.
  // Hold only physical receipts; speech must receive a real shown receipt.
  const physical = () => adapter.applications.filter(frame => frame.method !== 'mc.reply');
  const respond = adapter.respond;
  adapter.hold = false;
  adapter.respond = (ws, frame) => {
    if (frame.method === 'mc.reply') ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id,
      result: { status: 'done', code: 'shown', note: '', evidence: { shown: frame.params.args.text, moderation: 'passed' } } }));
  };
  const root = mkdtempSync(join(tmpdir(), 'deck-restart-')), token = join(root, 'token'), body = bodyId(1);
  writeFileSync(token, adapter.config.token);
  const env = { COGLET_BIN: bin, CRAFTMAX_BODY: body, CRAFTMAX_OWNER: 'p_19c2b04d', ADAPTER_TOKEN_FILE: token,
    ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root, CRAFTMAX_INIT: '1' };
  const modelCalls = [];
  let runtime, restarted = false;
  t.after(async () => { await runtime?.close(); rmSync(root, { recursive: true, force: true }); });
  const modelPort = { async dispatch(message) {
    // Fast is stateless routing; retain/interrupt only the Slow model operation.
    if (message.payload.purpose === 'native-fast-concierge') return {
      kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
        face_reply: {kind:'ack',text:'On it!'}, route_slow: { mode: 'start', intent: JSON.parse(message.payload.prompt).request.intent,
          context_hint: "" },
      } },
    };
    modelCalls.push(JSON.parse(message.payload.prompt).owner_request);
    if (!restarted && interrupt === 'model') return new Promise(() => {});
    return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: {
      reply: { reply: '', action: restarted ? null : { skill: 'come', args_json: '{}' } },
    } };
  } };
  const start = async () => {
    runtime = await launch(env, { modelPort });
    await until(() => {
      assert.deepEqual(runtime.sidecar.view.errors, [], 'Native Deck reported a restart readiness error');
      const product = runtime.deck.products.get(body);
      return runtime.deck.isLive(body) && product?.current(product.epoch) && !product.busy;
    });
    return runtime.deck.products.get(body);
  };
  const send = text => fetch(runtime.origin + '/api/chat', { method: 'POST',
    headers: { origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });

  if (interrupt === 'model') {
    // Recreate the pre-upgrade layout with an initialized body and no owner service journal.
    const scope = createHash('sha256').update(JSON.stringify({ world: 'default-local', owner: env.CRAFTMAX_OWNER })).digest('hex');
    const legacy = join(root, 'coworld', scope, body);
    mkdirSync(dirname(legacy), { recursive: true });
    execFileSync(bin, ['--init', '--approve-bootstrap', legacy], { timeout: 30000 });
    delete env.CRAFTMAX_INIT;
    assert.equal(existsSync(join(dirname(legacy), 'owner-services')), false);
  }
  const old = await start();
  const first = send('Interrupted turn');
  if (interrupt === 'model') {
    await until(() => physical().length === 1 && physical()[0].method === 'mc.stop');
    respond(adapter.latest, physical()[0]);
  }
  const initial = await first;
  assert.equal(initial.status, 200, await initial.clone().text());
  await until(() => {
    assert.deepEqual(runtime.sidecar.view.errors, [], 'Native Deck failed before dispatch');
    return interrupt === 'model' ? modelCalls.length === 1 : physical().length === 1;
  });
  assert.ok(old.trace().some(entry => entry.kind === 'user.request'));
  const exit = once(old.host.process.child, 'exit');
  await runtime.close();
  await exit;

  restarted = true;
  const current = await start();
  const pending = send('Fresh turn');
  await until(() => physical().filter(frame => frame.method === 'mc.stop').length === (interrupt === 'model' ? 2 : 1));
  assert.deepEqual(modelCalls, ['Interrupted turn\n[Fast concierge start] Interrupted turn']);
  // Fast accepts and records fresh owner chat immediately, but recovery must
  // fence its Slow dispatch until the retained operation has been stopped.
  assert.deepEqual(runtime.sidecar.view.chat.filter(message => message.role === 'user').map(message => message.text), ['Interrupted turn', 'Fresh turn']);
  respond(adapter.latest, physical().at(-1));
  const response = await pending;
  assert.equal(response.status, 200, await response.clone().text() + JSON.stringify(runtime.sidecar.view.errors));
  await until(() => modelCalls.length === 2);
  await current.idle;
  assert.deepEqual(modelCalls, [
    `Interrupted turn\n[Fast concierge start] Interrupted turn`,
    `Fresh turn\n[Fast concierge start] Fresh turn`,
  ]);
  assert.equal(current.closed, false);
  assert.deepEqual(physical().map(frame => frame.method),
    interrupt === 'model' ? ['mc.stop', 'mc.stop'] : ['mc.goto', 'mc.stop']);
  const trace = current.trace();
  assert.deepEqual(trace.filter(entry => ['host.cancel', 'user.request'].includes(entry.kind)).map(entry => entry.kind),
    ['host.cancel', 'user.request']);
  assert.ok(trace.find(entry => entry.kind === 'host.cancel').actions.some(action => action.args.status === 'cancelled'));
});