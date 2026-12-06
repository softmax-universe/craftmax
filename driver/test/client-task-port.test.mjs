import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskPort } from '../../client-adapter/task-port.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
function rig({ onFrame = () => {}, validateAct } = {}) {
  let sequence = 0, clock = 0, receipt = null, connected = true, unwound = true, starts = 0, cancels = 0;
  const body = {
    start(act) {
      starts++; unwound = false; this.act = act;
      receipt = { tag: act.tag, sessionId: act.sessionId, status: 'running', completion: 'none', cleanup: 'pending', evidence: { changed: [] } };
    },
    cancel() { cancels++; if (receipt) receipt = { ...receipt, status: 'cancelled', code: 'cancelled' }; },
    advance() {},
    results: () => receipt ? [receipt] : [],
    get unwound() { return unwound; },
    get running() { return !unwound || receipt?.status === 'running'; },
  };
  const port = createTaskPort({ body, frame: () => { onFrame(); return { sessionId: 's', sequence: ++sequence, connected, own: { dead: false } }; }, sessionId: 's', now: () => clock, pollMs: 1, cleanupMs: 20, validateAct });
  return { body, port, get starts() { return starts; }, get cancels() { return cancels; },
    clock: value => { clock = value; }, disconnect: () => { connected = false; },
    settle: (patch = {}) => { receipt = { ...receipt, ...patch }; },
    release: () => { unwound = true; receipt.cleanup = 'released'; },
  };
}

test('session/tag/sequence/deadline fixed; goto forced gentle; caller args cloned', async () => {
  const r = rig(), args = { x: 1, y: 78, z: 0, gentle: false, sessionId: 'wrong', tag: 'wrong', timeout: 300 };
  const p = r.port.run('a', 'mc.goto', args, { deadline_s: 3 }); args.x = 99;
  await sleep(2);
  assert.deepEqual(r.body.act, { x: 1, y: 78, z: 0, gentle: true, sessionId: 's', tag: 's:1', timeout: 3, observationSequence: 1, kind: 'goto' });
  r.settle({ status: 'done', code: 'completed' }); r.release(); await p;
});

test('settled/running and terminal-but-not-unwound never free the task slot', async () => {
  const r = rig(), p = r.port.run('a', 'mc.dig', {}); let finished = false; p.then(() => { finished = true; });
  await sleep(2); r.settle({ completion: 'settled' }); await sleep(3);
  assert.equal(finished, false);
  r.settle({ status: 'done' }); await sleep(3);
  assert.equal(finished, false);
  assert.throws(() => r.port.run('b', 'mc.dig', {}), { code: 'busy' });
  r.release(); await p; assert.equal(r.port.busy, false);
});

test('duplicate IDs start once and replay immutable first receipt despite changed args', async () => {
  const r = rig(), a = r.port.run('a', 'mc.dig', { x: 1 }), b = r.port.run('a', 'mc.place', { x: 2 });
  await sleep(2); assert.equal(r.starts, 1);
  r.settle({ status: 'done', completion: 'observed_effect' }); r.release();
  const first = await a; first.evidence.changed.push('caller mutation');
  assert.deepEqual((await b).evidence.changed, []);
  assert.deepEqual((await r.port.run('a', 'mc.goto', {})).evidence.changed, []);
  assert.equal(r.starts, 1);
});

test('stop cancels once and waits for physical unwind; new task cannot race cleanup', async () => {
  const r = rig(), p = r.port.run('a', 'mc.goto', {}); await sleep(2);
  const stop = r.port.stop(), stopAgain = r.port.stop(); await sleep(2);
  assert.equal(r.cancels, 1); assert.equal(r.port.busy, true);
  assert.throws(() => r.port.run('b', 'mc.goto', {}), { code: 'busy' });
  r.release(); assert.equal((await p).code, 'stopped'); await stop; await stopAgain;
});

test('external monotonic deadline wins over late body success', async () => {
  const r = rig(), p = r.port.run('a', 'mc.goto', {}, { deadline_s: 1 }); await sleep(2);
  r.clock(1001); r.settle({ status: 'done', code: 'completed' }); r.release();
  assert.equal((await p).status, 'timed_out'); assert.equal(r.cancels, 1);
});

test('deadline crossed inside synchronous observation/advance cannot return late success', async () => {
  const r = rig();
  r.body.advance = () => { r.clock(1001); r.settle({ status: 'done', code: 'completed' }); r.release(); };
  const result = await r.port.run('a', 'mc.goto', {}, { deadline_s: 1 });
  assert.equal(result.status, 'timed_out'); assert.equal(r.cancels, 1);
});

test('failed cleanup quarantines permanently rather than allowing delayed effects into a new task', async () => {
  const r = rig(), p = r.port.run('a', 'mc.goto', {}); const failed = assert.rejects(p, { code: 'cleanup_failed' });
  await sleep(2); r.disconnect(); await sleep(2); r.clock(21); await failed;
  assert.equal(r.port.quarantined, true); assert.equal(r.cancels, 1);
  assert.throws(() => r.port.run('b', 'mc.goto', {}), { code: 'unavailable' });
});

test('close cancels active task and permanently rejects new submissions', async () => {
  const r = rig(), p = r.port.run('a', 'mc.goto', {}); await sleep(2);
  const closing = r.port.close(); r.release(); await closing;
  assert.equal((await p).code, 'disconnected');
  assert.throws(() => r.port.run('b', 'mc.goto', {}), { code: 'unavailable' });
});

test('immediate stop before deferred submission never starts the body', async () => {
  const r = rig(), p = r.port.run('a', 'mc.goto', {});
  const rejected = assert.rejects(p, { code: 'stopped' });
  await assert.rejects(r.port.stop(), { code: 'stopped' }); await rejected;
  assert.equal(r.starts, 0); assert.equal(r.port.busy, false);
});

test('reentrant initial observation stop submits no body input', async () => {
  let stopped;
  const r = rig({ onFrame: () => { stopped = r.port.stop().catch(e => e); } });
  await assert.rejects(r.port.run('a', 'mc.dig', {}), { code: 'stopped' });
  assert.equal((await stopped).code, 'stopped');
  assert.equal(r.starts, 0); assert.equal(r.cancels, 0); assert.equal(r.port.busy, false);
});

test('reentrant initial observation close submits no body input and closes port', async () => {
  let closed;
  const r = rig({ onFrame: () => { closed = r.port.close().catch(e => e); } });
  await assert.rejects(r.port.run('a', 'mc.place', {}), { code: 'disconnected' });
  assert.equal((await closed).code, 'disconnected');
  assert.equal(r.starts, 0); assert.equal(r.cancels, 0);
  assert.throws(() => r.port.run('b', 'mc.goto', {}), { code: 'unavailable' });
});

test('deadline expired before deferred execution submits no body input', async () => {
  const r = rig(), pending = r.port.run('a', 'mc.dig', {}, { deadline_s: 1 });
  r.clock(1001);
  const first = await pending.catch(e => e); assert.equal(first.code, 'deadline'); first.code = 'caller mutation';
  await assert.rejects(r.port.run('a', 'mc.goto', {}), { code: 'deadline' });
  assert.equal(r.starts, 0); assert.equal(r.cancels, 0);
});

test('initial observation consuming deadline submits no body input', async () => {
  const r = rig({ onFrame: () => r.clock(1001) });
  await assert.rejects(r.port.run('a', 'mc.place', {}, { deadline_s: 1 }), { code: 'deadline' });
  assert.equal(r.starts, 0); assert.equal(r.cancels, 0);
});

test('outer monotonic expiry shortens but can never extend the original deadline', async () => {
  const expired = rig(); expired.clock(100);
  await assert.rejects(expired.port.run('expired', 'mc.goto', {}, { deadline_s: 10, expiresAt: 99 }), { code: 'deadline' });
  assert.equal(expired.starts, 0);
  for (const [deadline_s, expiresAt, end] of [[10, 100, 101], [1, 5000, 1001]]) {
    const r = rig(); const p = r.port.run('a', 'mc.goto', {}, { deadline_s, expiresAt }); await sleep(2);
    r.clock(end); r.settle({ status: 'done' }); r.release();
    assert.equal((await p).code, 'deadline'); assert.equal(r.cancels, 1);
  }
});

test('follow is always gentle and retains the requested soft duration separately from deadline', async () => {
  const r = rig(), p = r.port.run('a', 'mc.follow', { player: 'Owner', seconds: 2, gentle: false }, { deadline_s: 5 });
  await sleep(2); assert.equal(r.body.act.gentle, true); assert.equal(r.body.act.seconds, 2); assert.equal(r.body.act.timeout, 5);
  r.settle({ status: 'done', code: 'time_up' }); r.release(); await p;
});

test('target gate is synchronous, cloned and rechecks cancellation/deadline before start', async () => {
  for (const where of ['denied', 'stop', 'close', 'deadline']) {
    let ending;
    const r = rig({ validateAct(act) {
      act.x = 999;
      if (where === 'stop') ending = r.port.stop().catch(e => e);
      if (where === 'close') ending = r.port.close().catch(e => e);
      if (where === 'deadline') r.clock(1001);
      return where !== 'denied';
    } });
    const code = { denied: 'not_here', stop: 'stopped', close: 'disconnected', deadline: 'deadline' }[where];
    await assert.rejects(r.port.run('a', 'mc.goto', { x: 1 }, { deadline_s: 1 }), { code });
    if (ending) await ending;
    assert.equal(r.starts, 0); assert.equal(r.cancels, 0);
  }
  const r = rig({ validateAct(act) { act.x = 999; return true; } });
  const p = r.port.run('a', 'mc.goto', { x: 1 }); await sleep(2);
  assert.equal(r.body.act.x, 1); r.settle({ status: 'done' }); r.release(); await p;
});

test('async/truthy target gates fail closed without unhandled rejections', async () => {
  for (const validateAct of [() => ({}), () => Promise.resolve(true), () => Promise.reject(new Error('denied'))]) {
    const r = rig({ validateAct });
    await assert.rejects(r.port.run('a', 'mc.goto', {}), { code: 'not_here' });
    assert.equal(r.starts, 0);
  }
});

test('target loss while running cancels and waits for input release; never redirects a task', async () => {
  let valid = true;
  const r = rig({ validateAct: () => valid });
  const p = r.port.run('a', 'mc.follow', { player: 'Owner', seconds: 2 });
  await sleep(2); valid = false; await sleep(3);
  assert.equal(r.cancels, 1); assert.equal(r.port.busy, true);
  r.release(); assert.equal((await p).code, 'target_gone'); assert.equal(r.starts, 1);
});

test('invalid IDs/deadlines/operations rejected without body input', () => {
  const r = rig();
  for (const id of ['', 'x'.repeat(129), 1]) assert.throws(() => r.port.run(id, 'mc.goto', {}), { code: 'invalid_request' });
  for (const deadline_s of [0, 61, NaN, Infinity]) assert.throws(() => r.port.run('a', 'mc.goto', {}, { deadline_s }), { code: 'invalid_request' });
  assert.throws(() => r.port.run('a', 'mc.say', {}), { code: 'unsupported' });
  assert.equal(r.starts, 0);
});
