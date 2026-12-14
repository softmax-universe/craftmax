import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conciergeChatTo } from '../concierge-chat.mjs';

// Authored core/provider transport; not live inference or Paper qualification.
for (const fallback of [false, true]) test(`idle Face ack precedes held Fast and Slow (fallback=${fallback})`, async () => {
  const fast = Promise.withResolvers(), slow = Promise.withResolvers();
  const calls = []; let forwarded, sequence = 0;
  const admission = {}, product = {};
  const deps = {
    latestInputs: new Map(), nextInput: () => ++sequence,
    isLive: () => true, pinHelper: () => () => true, getAdmission: () => admission,
    isOpen: () => true, primitiveTarget: () => 'pip:1',
    products: new Map([['pip', product]]), states: new Map(),
    telemetry: { factory: new Map(), ctx: () => ({}), hop() {}, publish() {} },
    sidecar: { thread: 'test', view: {}, latency: {stage() {}}, emit() {}, error() {} },
    port: { dispatch: async () => { await fast.promise; if (fallback) throw Error('offline');
      return {kind:'llm.reply', payload:{reply:{}}}; } },
    primitives: { request: async r => r.op === 'concierge' ? {requests:[{id:'r',input:{system:'policy',user:'bench'}}]}
      : r.op === 'concierge_reply' ? {actions:[{capability:'slow.route',args:{mode:'start',intent:'bench'}}]} : {} },
    output: () => async o => { calls.push(o.action); return o.action.args.text; },
    productFor() { throw Error('unexpected startup'); }, faceReplyTimeoutMs: 1000,
    slowChatTo(_target, _text, _turn, _snapshot, options) { forwarded = options; return slow.promise; },
    fail(e) { throw e; },
  };
  const pending = conciergeChatTo(deps, 'pip', 'Build a wooden park bench.');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(calls.length, 1, 'reply dispatch does not wait for provider inference');
  assert.equal(calls[0].args.text, 'Let me check that.');
  assert.equal(forwarded, undefined);
  fast.resolve();
  for (let n=0;n<10 && !forwarded;n++) await new Promise(setImmediate);
  assert.ok(forwarded, 'Slow starts independently');
  assert.equal(forwarded.concierge_reply, 'Let me check that.');
  assert.equal(forwarded.shownReply(), 'Let me check that.');
  slow.resolve({accepted:true});
  assert.equal((await pending).accepted, true);
});
