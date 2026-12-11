import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { endpoint, bodyId, until } from '../../../connector/test/endpoint.mjs';
import { launch } from '../run-v4.mjs';
import { workspaceIdentity } from '../workspace.mjs';

const harness = process.env.AIDE2_HARNESS_V4;
for (const controllerName of ['controller', 'custom-controller', 'nested/controller']) {
test(`real Deck restart retains authenticated scope, thread and owner history (${controllerName})`, { skip: !harness, timeout: 30_000 }, async t => {
  const { workspace } = await import(pathToFileURL(join(resolve(harness), 'controller/test/workspace.mjs')));
  const directory = workspace(['message-router']);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const adapter = await endpoint(t);
  const respond = adapter.respond;
  adapter.respond = (ws, message) => {
    if (message.method !== 'mc.query' || message.params.args.what !== 'owner') return respond(ws, message);
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {
      status: 'done', code: 'queried', note: '', evidence: { what: 'owner', owner_snapshot: null }
    } }));
  };
  const owner = JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message.params.data.owner.player;
  const tokenFile = join(directory, 'adapter.token');
  writeFileSync(tokenFile, adapter.config.token, { mode: 0o600 });
  const env = { AIDE2_HARNESS_V4: harness, AIDE_WORKSPACE: directory, CRAFTMAX_BODY: bodyId(1), CRAFTMAX_OWNER: owner,
    ADAPTER_TOKEN_FILE: tokenFile, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', AIDE_COGLET_NAME: controllerName };
  const beforeName = process.env.AIDE_COGLET_NAME;
  const first = await launch(env);
  assert.equal(process.env.AIDE_COGLET_NAME, beforeName);
  t.after(() => first.close());
  await until(() => first.bridge.ready && first.bridge.bodies.size === 1);
  const thread = first.bridge.thread, identity = workspaceIdentity(directory, controllerName);
  const response = await fetch(first.origin + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'retained owner history' }) });
  assert.equal((await response.json()).accepted, true);
  await until(() => first.sidecar.snapshot().chat.some(m => m.text === 'retained owner history'));
  await first.close();
  const second = await launch(env);
  t.after(() => second.close());
  await until(() => second.bridge.ready && second.bridge.bodies.size === 1);
  assert.equal(workspaceIdentity(directory, controllerName), identity);
  assert.equal(process.env.AIDE_COGLET_NAME, beforeName);
  assert.equal(second.bridge.thread, thread);
  const history = await fetch(second.origin + '/api/history').then(r => r.json());
  assert.ok(history.messages.some(m => m.text === 'retained owner history'));
});
}
