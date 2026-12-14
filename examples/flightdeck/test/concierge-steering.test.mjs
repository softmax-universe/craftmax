import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conciergeChatTo } from '../concierge-chat.mjs';
import { holdForSteer, releaseSteerHold } from '../steering-hold.mjs';

// Host transport test: authored core actions, no live inference/Paper claims.
for (const mode of ['Fast', 'fallback', 'refused fallback', 'rejected fallback', 'unshown Fast']) test(`busy concierge steering (${mode})`, async () => {
  const fallback = mode.includes('fallback'), rejected = mode === 'rejected fallback';
  const refused = mode === 'refused fallback' || rejected;
  const shown = mode === 'unshown Fast' ? undefined : 'Paper displayed this';
  let forwarded;
  const fast = Promise.withResolvers(), face = Promise.withResolvers();
  const calls = [], events = [];
  const product = { turnBusy: true, holdForSteer, releaseSteerHold };
  const admission = {};
  let inputSequence = 0;
  const deps = {
    latestInputs: new Map(), nextInput: () => ++inputSequence,
    isLive: () => true, pinHelper: () => () => true, getAdmission: () => admission,
    isOpen: () => true, primitiveTarget: () => 'pip:1',
    products: new Map([['pip', product]]), states: new Map(),
    telemetry: { ctx: () => ({}), factory: new Map(), hop() {}, publish() {} },
    sidecar: { thread: 'test', view: {}, emit: (...e) => events.push(e), error: e => { throw Error(e); } },
    port: { dispatch: async () => { await fast.promise; if (fallback) throw Error('offline'); return {kind:'llm.reply', payload:{reply:{}}}; } },
    primitives: { request: async r => r.op === 'concierge' ? { requests:[{id:'r',input:{system:'policy',user:'request'}}] }
      : r.op === 'concierge_reply' ? {actions:[{capability:'slow.route',args:{mode:'steer',intent:'larger rooms'}}]} : {} },
    output: () => async o => { calls.push(['face',o.action.args.text]); await face.promise; return shown; },
    productFor() { throw Error('unexpected startup'); }, faceReplyTimeoutMs: 100,
    queueWhileBusy(_target, text, _snapshot, options) { forwarded = options; calls.push(['steer',text]); product.releaseSteerHold(); return {steering:true}; },
    slowChatTo(_target, text, _turn, _snapshot, options) {
      forwarded = options;
      calls.push(['steer', text]);
      if (rejected) throw Error('Slow unavailable');
      return { accepted: !refused, steering: !refused };
    },
    stop() { throw Error('unexpected stop'); }, fail(e) { throw e; },
  };
  const pending = conciergeChatTo(deps, 'pip', 'These rooms are too small');
  const result = rejected ? assert.rejects(pending, /Slow unavailable/) : pending;
  assert.ok(product.steerHold, 'unstarted ops paused before Fast inference');
  fast.resolve();
  for (let i=0;i<10 && !calls.some(c=>c[0]==='steer');i++) await new Promise(setImmediate);
  assert.equal(calls.filter(c=>c[0]==='steer').length,1);
  assert.equal(product.steerHold,undefined);
  assert.equal(forwarded.shownReply(), undefined, 'pending Face has no shown evidence');
  assert.deepEqual(calls.map(c => c[0]), refused ? ['steer'] : ['steer', 'face']);
  if (!refused) assert.equal(calls[1][1], 'Got it.');
  face.resolve();
  const admissionResult = await result;
  await new Promise(setImmediate);
  if (!rejected) assert.equal(admissionResult.accepted, !refused);
  assert.equal(forwarded.shownReply(), refused ? undefined : shown);
  assert.equal(calls.filter(c=>c[0]==='steer').length,1);
});
for (const mode of ['face', 'missing face', 'cancel', 'rejected cancel']) test(`terminal waits for confirmed delivery: ${mode}`, async () => {
  const receipt = Promise.withResolvers(), terminals = [];
  const cancel = mode.includes('cancel');
  const deps = {
    latestInputs: new Map(), nextInput: () => 1, isLive: () => true,
    pinHelper: () => () => true, getAdmission: () => 1, isOpen: () => true,
    primitiveTarget: () => 'pip:1', products: new Map([['pip', {}]]), states: new Map(),
    telemetry: { ctx: () => ({}), factory: new Map(), hop() {}, publish() {} },
    sidecar: { thread: 'test', view: {}, latency: { stage() {} }, emit() {}, error() {} },
    slowChatTo() { throw Error('unexpected fallback'); },
    port: { dispatch: async () => ({kind:'llm.reply',payload:{reply:{}}}) },
    primitives: { request: async r => r.op === 'concierge' ? {requests:[{id:'r',input:{system:'policy',user:'request'}}]}
      : r.op === 'concierge_reply' ? {actions: cancel ? [{capability:'slow.route',args:{mode:'cancel'}}] : [{capability:'face.say',args:{text:'Hello'}}]} : {} },
    output: () => () => receipt.promise, stop: () => receipt.promise,
    faceReplyTimeoutMs: 1000, fail(e) { throw e; },
    endTurn: (_body, _id, value) => terminals.push(value.reason),
  };
  await conciergeChatTo(deps, 'pip', 'Hello');
  await new Promise(setImmediate);
  assert.deepEqual(terminals, [], 'pending delivery is not completion');
  receipt.resolve(cancel ? {paused:mode === 'cancel'} : mode === 'face' ? 'Hello' : undefined);
  await new Promise(setImmediate);
  assert.deepEqual(terminals, [mode === 'cancel' ? 'stopped_by_user' : mode === 'face' ? 'completed' : 'no_progress']);
});
