import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';

const context = { events: {} };
function rig() {
  const bot = new EventEmitter(); bot.entity = {};
  let attaches = 0, creates = 0, current;
  const body = { running: false, unwound: true };
  const upstream = { async attachToolkit() { attaches++; return { pf: {} }; },
    observe() { return { connected: true, own: { dead: false } }; },
    createBody(_bot, options) { creates++; current = options.context; return body; } };
  return { bot, body, upstream, get attaches() { return attaches; }, get creates() { return creates; }, current: () => current() };
}

test('reconnect reuses one pinned toolkit/body but creates fresh port, context and receipts', async () => {
  const r = rig();
  const a = await createBodyBridge(r.bot, r.upstream, context, { sessionId: 'first' });
  await assert.rejects(createBodyBridge(r.bot, r.upstream, context), /owned/);
  assert.equal(r.current().sessionId, 'first');
  await a.close();
  const b = await createBodyBridge(r.bot, r.upstream, context, { sessionId: 'second' });
  assert.equal(r.attaches, 1); assert.equal(r.creates, 1); assert.equal(a.body, b.body); assert.notEqual(a.port, b.port);
  assert.equal(r.current().sessionId, 'second');
  assert.equal(a.observe().connected, false); // A stale observer cannot poison the new context.
  assert.equal(r.current().sessionId, 'second');
  await a.close();
  await assert.rejects(createBodyBridge(r.bot, r.upstream, context), /owned/);
  await b.close(); assert.equal(r.bot.listenerCount('end'), 0);
});

test('reservation precedes toolkit await and failed attachment permanently fences the actor', async () => {
  const r = rig(); let resolve;
  r.upstream.attachToolkit = () => new Promise(r => { resolve = r; });
  const pending = createBodyBridge(r.bot, r.upstream, context);
  await assert.rejects(createBodyBridge(r.bot, r.upstream, context), /owned/);
  resolve({ pf: null }); await assert.rejects(pending, /pathfinder/);
  await assert.rejects(createBodyBridge(r.bot, r.upstream, context), /owned/);
});

test('body upstream cannot change across a released actor', async () => {
  const r = rig(), a = await createBodyBridge(r.bot, r.upstream, context);
  await a.close();
  await assert.rejects(createBodyBridge(r.bot, { ...r.upstream }, context), /upstream cannot change/);
});
