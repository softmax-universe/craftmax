// Exercise launch and the public API with both the host protocol fixture and
// the release companion. The adapter is loopback and all model calls are recorded.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';
import { launch } from '../test-support/legacy-launch.mjs';
import { NativeFactoryPatches } from '../native-factory-patches.mjs';

for (const stringify of [false, true]) test(`Factory guidance accepts JSON replies (stringified=${stringify})`, async () => {
  const factory = new NativeFactoryPatches(), applied = [];
  const guidance = 'Confirm the destination with fresh state.';
  const receipt = await factory.propose({ generate_skill: 'goto' }, {
    product: { body: bodyId(1), dispatchAbort: new AbortController(),
      hasInstalledSkill: id => id === 'goto', setSkillGuidance: (...args) => applied.push(args) },
    live: () => true, observedSkills: [{ id: 'goto', uses: 0, failures: 0 }], notify() {},
    async dispatch(message) {
      // Keep provider-facing schema structural; enforce text bounds on the host.
      assert.deepEqual(message.payload.schema, {
        type: 'object', additionalProperties: false, required: ['guidance'],
        properties: { guidance: { type: 'string' } },
      });
      const reply = { guidance };
      return { kind: 'llm.reply', correlation_id: message.correlation_id,
        payload: { reply: stringify ? JSON.stringify(reply) : reply } };
    },
  });
  assert.equal(receipt.status, 'applied');
  assert.deepEqual(applied, [['goto', guidance]]);
});

for (const reply of ['not JSON', 'null', '"text"', '[]', '{}',
  { guidance: ' ' }, { guidance: 'é'.repeat(257) }, { guidance: 'valid', extra: true },
  JSON.stringify({ guidance: ' ' }), JSON.stringify({ guidance: 'é'.repeat(257) }),
  JSON.stringify({ guidance: 'valid', extra: true })]) {
  test(`Factory rejects invalid guidance reply ${JSON.stringify(reply)}`, async () => {
    const factory = new NativeFactoryPatches();
    await assert.rejects(factory.propose({ generate_skill: 'goto' }, {
      product: { body: bodyId(1), dispatchAbort: new AbortController(),
        hasInstalledSkill: () => true, setSkillGuidance() { assert.fail('invalid guidance applied'); } },
      live: () => true, observedSkills: [{ id: 'goto' }], notify() {},
      async dispatch(message) {
        return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
      },
    }), /Factory skill generation failed/);
    assert.equal(factory.snapshot().receipts.length, 0);
  });
}

const bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));

for (const real of [false, true]) test(`Flightdeck Factory HTTP lifecycle (real companion=${real})`, {
  // A fresh native owner indexes the full catalog before launch returns (>30s
  // locally; allow bounded headroom for four concurrent CI test processes).
  skip: real && !existsSync(bin) && 'Build the release companion first', timeout: real ? 180_000 : 30_000,
}, async t => {
  const adapter = await endpoint(t), body = bodyId(1), owner = 'p_19c2b04d';
  const root = mkdtempSync(join(tmpdir(), 'native-factory-')), token = join(root, 'token');
  writeFileSync(token, adapter.config.token);
  const events = [], calls = [];
  let heldGeneration;
  const runtime = await launch({ COGLET_BIN: bin, CRAFTMAX_INIT: '1', CRAFTMAX_BODY: body, CRAFTMAX_OWNER: owner,
    ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url, COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: root,
    LLM_MODEL: 'fixture' }, {
    ...(!real && { createHost: ({ onOutput }) => ({
      boot: async () => {}, close() {}, trace: () => events,
      async event(guest, event) {
        events.push({ guest, ...event });
        if (event.kind === 'user.request') {
          onOutput({ type: 'llm.complete', guest, request: { id: '2'.repeat(32), model: 'minecraft-planner',
            correlation_id: event.correlation_id, input: { prompt: JSON.stringify({ catalog: { skills: [{ id: 'goto' }] } }) } } });
        }
        if (guest === 'memory') return { replayed: false, committed: { journal: { status: 'committed', record_hash: 'a'.repeat(64) } } };
      },
    }) }),
    modelPort: { async dispatch(message) {
      if (message.payload.purpose === 'native-fast-concierge') throw Error('fixture has no Fast model');
      calls.push(message.payload);
      if (heldGeneration) await heldGeneration.promise;
      const reply = message.payload.purpose === 'native-factory-skill-guidance'
        ? { guidance: 'Confirm the destination with fresh state.' } : { action: null };
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply } };
    } },
  });
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }); });
  await until(() => {
    const product = runtime.deck.products.get(body);
    return runtime.deck.isLive(body) && product?.current(product.epoch) && !product.busy &&
      runtime.sidecar.view.coglets.some(item => item.name === 'product' && item.status === 'ready');
  }, 25_000);
  const patchPath = '/api/factory/patches';
  const post = (path, value, origin = runtime.origin) => fetch(runtime.origin + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value),
  });
  const submit = async value => {
    const response = await post(patchPath, value);
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const text = 'Private factory journal entry about spruce.';
  const draft = { kind: 'memory', target: 'journal', op: 'add', summary: 'Record journal note', payload: { text } };
  assert.equal((await post(patchPath, draft, 'https://foreign.example')).status, 400);
  assert.equal((await post(patchPath, { ...draft, payload: undefined })).status, 400);
  for (const op of [undefined, null]) {
    const response = await post(patchPath, { kind: 'skill', target: 'goto', op,
      summary: 'Missing operation', payload: { guidance: 'Do not apply implicitly.' } });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Explicit patch op required/);
  }
  assert.equal(runtime.sidecar.view.native.factory.patches.patches.length, 0,
    'invalid drafts never enter the application ledger');
  const note = await submit(draft);
  assert.equal(note.status, 'applied');
  assert.equal(note.code, 'native_memory_committed');
  assert.equal(note.body, body);
  assert.match(note.record_hash, /^[a-f0-9]{64}$/);
  const write = events.find(event => event.guest === 'memory');
  if (!real) {
    assert.equal(write.correlation_id, note.patch);
    assert.deepEqual(write.payload.command, { op: 'write', expected_revision: null, record: {
      id: note.patch, text, revision: 1, provenance: { origin: 'local', source_id: write.source,
        source_generation: 1, owner_principal: owner, scope: 'factory-journal' },
    } });
  } else {
    assert.ok(runtime.deck.products.get(body).trace().some(entry =>
      entry.guest === 'memory' && entry.kind === 'memory.command' && entry.correlation_id === note.patch && entry.record_hash === note.record_hash));
  }
  const unsupported = await submit({ kind: 'coglet', target: 'fast', op: 'update',
    summary: 'Propose a code build', payload: { artifact: 'candidate' } });
  assert.deepEqual([unsupported.status, unsupported.code], ['rejected', 'manage_promotion_unavailable']);
  const refusedMemory = await submit({ ...draft, target: 'world' });
  assert.deepEqual([refusedMemory.status, refusedMemory.code], ['rejected', 'memory_operation_unsupported']);
  const generated = await submit({ generate_skill: 'goto' });
  assert.deepEqual([generated.status, generated.code], ['applied', 'planner_guidance_updated']);
  assert.deepEqual(JSON.parse(calls[0].prompt).skill.uses, 0);
  const view = await fetch(runtime.origin + '/api/overview').then(response => response.json());
  assert.ok(!JSON.stringify(view).includes(text));
  assert.deepEqual(view.native.factory.patches.audit.filter(entry => entry.patch === note.patch).reverse()
    .map(entry => [entry.actor, entry.event]), [['factory', 'proposed'], ['factory', 'routed'], ['fast', 'applying'], ['fast', 'applied']]);
  assert.equal((await post('/api/chat', { text: 'Tell me about navigation' })).status, 200);
  await until(() => calls.length === 2);
  // Turn-specific recipes/guidance travel in available_catalog; catalog is the static standing prefix.
  const sent = JSON.parse(calls[1].prompt);
  const skill = (sent.available_catalog ?? sent.catalog).skills.find(item => item.id === 'goto');
  assert.equal(skill.factory_guidance, 'Confirm the destination with fresh state.');
  assert.deepEqual(adapter.applications, []);

  if (!real) {
    await runtime.deck.products.get(body).idle;
    await until(() => !runtime.deck.products.get(body).turnBusy);
    heldGeneration = Promise.withResolvers();
    const pending = post(patchPath, { generate_skill: 'goto' });
    await until(() => calls.length === 3);
    const generating = runtime.sidecar.view.native.factory.patches.patches[0];
    assert.equal(generating.stage, 'generating');
    const stop = await post('/api/cancel', {});
    assert.equal(stop.status, 200, await stop.clone().text());
    const cancelled = await pending;
    assert.equal(cancelled.status, 400);
    assert.match((await cancelled.json()).error, /custody revoked/);
    heldGeneration.resolve();
    const patches = runtime.sidecar.view.native.factory.patches;
    assert.equal(patches.patches.find(patch => patch.id === generating.id).stage, 'rejected');
    assert.ok(!patches.receipts.some(receipt => receipt.patch === generating.id));
    assert.deepEqual(adapter.applications.map(frame => frame.method), ['mc.stop']);
  }
});
