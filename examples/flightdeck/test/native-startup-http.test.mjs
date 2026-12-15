// Real Connector/HTTP smoke with an injected host; not a physical Paper proof.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../test-support/legacy-launch.mjs';
import appeared from '../../../spec/v0.1/examples/valid/event.body.appeared.json' with { type: 'json' };

test('HTTP discovery reconnects automatically after metadata changes during the first host boot', { timeout: 5000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'startup-http-'));
  const adapter = await endpoint(t), token = join(root, 'token'), body = bodyId(1);
  writeFileSync(token, adapter.config.token);
  const boot = Promise.withResolvers(), events = [];
  let boots = 0;
  const runtime = await launch({ CRAFTMAX_OWNER: 'p_19c2b04d', ADAPTER_TOKEN_FILE: token,
    ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root, LLM_MODEL: 'test' }, {
    modelPort: { dispatch() { assert.fail('unexpected inference'); } },
    createHost: () => {
      const attempt = ++boots;
      return { async boot() { if (attempt === 1) await boot.promise; }, close() {}, trace: () => [],
        async event(_guest, event) { events.push([attempt, event.kind, event.payload.intent]); } };
    },
  });
  t.after(async () => { boot.resolve(); await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  await until(() => boots === 1);
  const stale = runtime.deck.products.get(body);
  const message = structuredClone(appeared.message);
  Object.assign(message.params, { body, seq: ++adapter.latest.seq, at: Date.now() });
  message.params.data.owner.away_work = 'on';
  adapter.latest.send(JSON.stringify(message));
  await until(() => stale.closed);
  boot.resolve();
  await until(() => runtime.sidecar.view.status.connected);
  assert.equal(boots, 2);
  const overview = await (await fetch(runtime.origin + '/api/overview', { signal: t.signal })).json();
  assert.equal(overview.status.connected, true);
  assert.equal(overview.status.body, body);
  const response = await fetch(runtime.origin + '/api/chat', { signal: t.signal, method: 'POST',
    headers: { origin: runtime.origin, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Fresh chat' }) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, true);
  await until(() => events.some(([, kind]) => kind === 'user.request'));
  assert.deepEqual(events.filter(([, kind]) => kind === 'user.request'), [[2, 'user.request', 'Fresh chat']]);
  assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.stop']);
});
