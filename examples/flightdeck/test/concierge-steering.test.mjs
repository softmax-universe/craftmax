import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conciergeChatTo } from '../concierge-chat.mjs';
import { holdForSteer, releaseSteerHold } from '../steering-hold.mjs';

// Host transport test: authored core actions, no live inference/Paper claims.
for (const fallback of [false, true]) test(`busy steering preempts before Face settles (${fallback ? 'fallback' : 'Fast'})`, async () => {
  const fast = Promise.withResolvers(), face = Promise.withResolvers();
  const calls = [], events = [];
  const product = { turnBusy: true, holdForSteer, releaseSteerHold };
  const admission = {};
  const deps = {
    isLive: () => true, pinHelper: () => () => true, getAdmission: () => admission,
    isOpen: () => true, primitiveTarget: () => 'pip:1',
    products: new Map([['pip', product]]), states: new Map(),
    telemetry: { ctx: () => ({}), factory: new Map(), hop() {}, publish() {} },
    sidecar: { thread: 'test', view: {}, emit: (...e) => events.push(e), error: e => { throw Error(e); } },
    port: { dispatch: async () => { await fast.promise; if (fallback) throw Error('offline'); return {kind:'llm.reply', payload:{reply:{}}}; } },
    primitives: { request: async r => r.op === 'concierge' ? { requests:[{id:'r',input:{system:'policy',user:'request'}}] }
      : r.op === 'concierge_reply' ? {actions:[{capability:'slow.route',args:{mode:'steer',intent:'larger rooms'}}]} : {} },
    output: () => async o => { calls.push(['face',o.action.args.text]); await face.promise; return {source:'adapter',result:{status:'done',evidence:{shown:o.action.args.text}}}; },
    productFor() { throw Error('unexpected startup'); }, faceReplyTimeoutMs: 100,
    queueWhileBusy(_target, text) { calls.push(['steer',text]); product.releaseSteerHold(); return {steering:true}; },
    slowChatTo(_target, text) { calls.push(['steer',text]); product.releaseSteerHold(); return {steering:true}; },
    stop() { throw Error('unexpected stop'); }, fail(e) { throw e; },
  };
  const pending = conciergeChatTo(deps, 'pip', 'These rooms are too small');
  assert.ok(product.steerHold, 'unstarted ops paused before Fast inference');
  fast.resolve();
  for (let i=0;i<10 && !calls.some(c=>c[0]==='steer');i++) await new Promise(setImmediate);
  assert.equal(calls.filter(c=>c[0]==='steer').length,1);
  assert.equal(product.steerHold,undefined);
  assert.ok(calls.some(c=>c[0]==='face' && /Got it/.test(c[1])), 'fallback face_reply is always emitted');
  face.resolve();
  await pending;
  assert.equal(calls.filter(c=>c[0]==='steer').length,1);
});
