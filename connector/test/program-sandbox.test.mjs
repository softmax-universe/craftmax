import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { AgentSession } from '../../driver/src/agent-session.mjs';
import { Connector } from '../../driver/src/client.mjs';
import { createProgramSandbox, DEFAULT_PROGRAM_OPS, PROGRAM_LIMITS } from '../program-sandbox.mjs';

// Fake AgentSession: counts wire frames. Real wire ops go through request(), the only effect path.
function fakeSession({ delay = 0, fail = false } = {}) {
  const s = { frames: [], stops: 0, closed: false, helpers: new Map([['h_1', { state: { pos: [1, 2, 3] } }]]), n: 0 };
  s.check = () => { if (s.closed) throw new Error('adapter session closed'); };
  s.request = async (op, body, args) => {
    s.check();
    s.frames.push({ op, body, args });
    if (delay) await sleep(delay);
    if (fail) throw new Error('adapter protocol error: boom');
    return { id: `session-act-${++s.n}`, result: { status: 'done', code: 'ok', evidence: { op } } };
  };
  s.act = async (op, body, args) => { if (op === 'mc.stop') s.stops++; return (await s.request(op, body, args)).result; };
  return s;
}
const sandbox = (options = {}) => createProgramSandbox({ enabled: true, ...options });
const threat = async (source, code, limits) => {
  const session = fakeSession();
  const r = await sandbox({ limits }).run({ session, body: 'h_1', source });
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.equal(r.error.code, code, JSON.stringify(r));
  assert.equal(session.frames.length, 0, 'threat failures produce zero wire frames');
  assert.equal(session.stops, 0);
  assert.deepEqual(r.actions, []);
  return r;
};

test('disabled by default and refuses without touching the session', async () => {
  const session = fakeSession();
  const r = await createProgramSandbox().run({ session, body: 'h_1', source: 'return 1' });
  assert.equal(r.error.code, 'disabled');
  assert.equal(session.frames.length, 0);
});

test('configuration rejects speech, stop and malformed facade ops', () => {
  for (const op of ['mc.reply', 'villager.say', 'menu.open', 'mc.stop', 'process.exit()', 'x']) {
    assert.throws(() => createProgramSandbox({ enabled: true, ops: [op] }), /not allowed/);
  }
  assert.throws(() => createProgramSandbox({ enabled: true, limits: { deadline_ms: 1e9 } }), /deadline/);
  assert.ok(DEFAULT_PROGRAM_OPS.every((op) => !/reply|say|menu/.test(op)));
});

test('benign program: facade calls are ordinary wire ops, returned value and log are bounded JSON', async () => {
  const session = fakeSession();
  const r = await sandbox().run({ session, body: 'h_1', source: `
    console.log('start', 1);
    const pos = mc.state().pos;
    const a = mc.dig({ x: 1, y: 64, z: 2 });
    const b = mc.place({ x: 1, y: 64, z: 2, block: 'minecraft:cobblestone' });
    return { pos, codes: [a.code, b.code] };` });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.returned, { pos: [1, 2, 3], codes: ['ok', 'ok'] });
  assert.deepEqual(r.log, ['start 1']);
  assert.equal(r.steps, 3);
  assert.deepEqual(r.actions, ['session-act-1', 'session-act-2']);
  assert.deepEqual(session.frames.map((f) => f.op), ['mc.dig', 'mc.place']);
  assert.ok(session.frames.every((f) => f.body === 'h_1'), 'program cannot choose the body');
  assert.equal(r.child.env_keys, 0, 'child process.env is empty');
  assert.equal(session.stops, 0);
});

test('adapter refusals and errors reach the program as data/exceptions; wire is not bypassed', async () => {
  const session = fakeSession({ fail: true });
  const r = await sandbox().run({ session, body: 'h_1', source: `try { mc.dig({ x: 1, y: 1, z: 1 }); } catch (e) { return String(e.message); }` });
  assert.equal(r.ok, true);
  assert.match(r.returned, /boom/);
});

test('program syntax and runtime errors are named failures with a line', async () => {
  let r = await threat('return (', 'syntax_error');
  r = await threat('\n\nthrow new TypeError("bad")', 'program_error');
  assert.equal(r.error.line, 3);
  assert.match(r.error.message, /TypeError: bad/);
});

test('threat: constructor.constructor("return process")() fails with zero wire frames', async () => {
  const r = await threat(`return (function(){}).constructor.constructor('return process')().env`, 'program_error');
  assert.match(r.error.message, /EvalError|code generation|not defined/i);
  await threat(`return mc.dig.constructor('return process')()`, 'program_error');
  await threat(`try { null.x } catch (e) { return e.constructor.constructor('return process')().pid }`, 'program_error');
});

test('threat: import(), require, process and fs are unavailable', async () => {
  await threat(`return import('node:fs')`, 'program_error');
  await threat(`return require('fs').readFileSync('/etc/passwd', 'utf8')`, 'program_error');
  await threat(`return process.env`, 'program_error');
  await threat(`return globalThis.process.mainModule.require('fs')`, 'program_error');
  await threat(`return fetch('http://127.0.0.1:1/')`, 'program_error');
});

test('permission model: the child itself cannot read files, spawn, or open sockets', async () => {
  const childSource = `
    const fs = require('fs'), r = {};
    const attempt = (k, f) => { try { f(); r[k] = 'allowed'; } catch (e) { r[k] = e.code || String(e); } };
    attempt('read', () => fs.readFileSync('/etc/passwd'));
    attempt('write', () => fs.writeFileSync(require('os').tmpdir() + '/program-sandbox-probe', 'x'));
    attempt('spawn', () => require('child_process').execSync('true'));
    attempt('worker', () => new (require('worker_threads').Worker)('1', { eval: true }));
    attempt('env', () => { if (Object.keys(process.env).length) throw new Error('env'); throw Object.assign(new Error(), { code: 'EMPTY' }); });
    fs.writeSync(1, JSON.stringify({ t: 'ready', env_keys: 0 }) + '\\n');
    fs.writeSync(1, JSON.stringify({ t: 'done', ok: true, returned: JSON.stringify(r), log: [] }) + '\\n');
    setInterval(() => {}, 1000);`;
  const session = fakeSession();
  // The handshake needs `start` first; this child ignores it and reports straight away.
  const r = await sandbox({ childSource }).run({ session, body: 'h_1', source: 'return 1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.returned, { read: 'ERR_ACCESS_DENIED', write: 'ERR_ACCESS_DENIED', spawn: 'ERR_ACCESS_DENIED', worker: 'ERR_ACCESS_DENIED', env: 'EMPTY' });
  assert.equal(session.frames.length, 0);
});

test('child drops its own routes to node builtins before running any program', async () => {
  const r = await sandbox().run({ session: fakeSession(), body: 'h_1', source: `return [typeof require, typeof process, typeof module]` });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.returned, ['undefined', 'undefined', 'undefined']);
  assert.equal(r.child.hardened, true);
});

test('threat: async programs and dynamic import never resolve to anything', async () => {
  await threat(`return Promise.resolve(1)`, 'program_error');
  await threat(`return (async () => 1)()`, 'program_error');
});

test('threat: infinite loop is killed by the idle watchdog with zero wire frames', async () => {
  const started = Date.now();
  const r = await threat('for (;;) {}', 'unresponsive', { idle_ms: 400 });
  assert.ok(Date.now() - started < 3000);
  assert.ok(r.child.exit.signal === 'SIGKILL');
});

test('threat: memory bomb ends as a named memory failure', async () => {
  const r = await sandbox({ limits: { heap_mb: 32, rss_mb: 120 } }).run({ session: fakeSession(), body: 'h_1',
    source: `const a = []; for (;;) a.push(new Array(1e5).fill(a.length));` });
  assert.equal(r.ok, false);
  assert.match(r.error.code, /^(heap_exceeded|memory|child_exit|unresponsive)$/);
  assert.deepEqual(r.actions, []);
});

test('threat: unbounded output is capped', async () => {
  await threat(`console.log('x'.repeat(1e6)); return 'x'.repeat(1e6)`, 'result_too_large');
});

test('bridge: forged, oversized, denied and speech ops kill the child with zero wire frames', async () => {
  for (const source of [`mc.reply({ text: 'hi' })`, `mc.say({ text: 'hi' })`, `mc.stop({})`, `mc.query({ blob: 'x'.repeat(5000) })`]) {
    const session = fakeSession();
    const r = await sandbox().run({ session, body: 'h_1', source });
    assert.equal(r.ok, false, source);
    assert.equal(session.frames.length, 0, source);
  }
  // A program cannot invent facade members: mc.reply is simply not a function.
  await threat(`return typeof mc.reply + typeof mc.say + typeof mc.stop`.replace('return ', 'if (mc.reply) return 1; throw new Error(') + ')', 'program_error');
});

test('facade call cap kills a call storm', async () => {
  const session = fakeSession();
  const r = await sandbox({ limits: { facade_calls: 5 } }).run({ session, body: 'h_1', source: `for (let i = 0; i < 50; i++) mc.query({ what: 'inventory' });` });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'program_error');
  assert.match(r.error.message, /call limit/);
  assert.equal(session.frames.length, 5);
});

test('deadline kills a program awaiting a slow wire reply, reaps the child and sends one mc.stop', async () => {
  const session = fakeSession({ delay: 5000 });
  const sb = sandbox({ limits: { deadline_ms: 400 } });
  const h = sb.start({ session, body: 'h_1', source: `mc.dig({ x: 1, y: 1, z: 1 }); return 1`, deadline_ms: 400 });
  const r = await h.done;
  assert.equal(r.error.code, 'deadline');
  assert.equal(r.stop_sent, true);
  assert.equal(session.stops, 1);
  assert.equal(session.frames.filter((f) => f.op === 'mc.dig').length, 1);
  await assert.rejects(async () => process.kill(h.pid, 0), 'child is reaped');
});

test('Stop/abort mid-program cancels within a second, drops the late wire reply and reaps the child', async () => {
  const session = fakeSession({ delay: 300 });
  const ac = new AbortController();
  const h = sandbox().start({ session, body: 'h_1', signal: ac.signal, source: `for (let i = 0; i < 100; i++) mc.dig({ x: i, y: 1, z: 1 }); return 1` });
  await sleep(500);
  const before = session.frames.length;
  const t = Date.now();
  ac.abort();
  const r = await h.done;
  assert.equal(r.error.code, 'cancelled');
  assert.ok(Date.now() - t < 1000);
  assert.equal(session.stops, 1);
  assert.ok(r.actions.length <= before);
  await sleep(700); // late replies must not dispatch further calls
  assert.ok(session.frames.length <= before + 1);
  await assert.rejects(async () => process.kill(h.pid, 0));
});

test('custody loss (session closed) kills the child, no further frames', async () => {
  const session = fakeSession({ delay: 100 });
  const h = sandbox().start({ session, body: 'h_1', source: `for (let i = 0; i < 100; i++) mc.dig({ x: i, y: 1, z: 1 }); return 1` });
  await sleep(250);
  session.closed = true;
  const r = await h.done;
  assert.equal(r.ok, false);
  assert.match(r.error.code, /custody_lost|program_error/);
  const frames = session.frames.length;
  await sleep(400);
  assert.equal(session.frames.length, frames);
  await assert.rejects(async () => process.kill(h.pid, 0));
});

test('custody callback returning false stops the program', async () => {
  const session = fakeSession({ delay: 100 });
  let owned = true;
  const h = sandbox().start({ session, body: 'h_1', custody: () => owned, source: `for (let i = 0; i < 100; i++) mc.dig({ x: i, y: 1, z: 1 }); return 1` });
  await sleep(250);
  owned = false;
  assert.equal((await h.done).error.code, 'custody_lost');
});

test('UTF-8 byte caps reject multibyte args, returned values, replies and lines', async () => {
  await threat(`return '界'.repeat(6000)`, 'result_too_large');
  await threat(`mc.query({ blob: '界'.repeat(2000) })`, 'bridge_violation');
  const session = fakeSession();
  session.helpers.get('h_1').state = '界'.repeat(20);
  const r = await sandbox({ limits: { call_result_bytes: 61 } }).run({ session, body: 'h_1',
    source: `try { return mc.state(); } catch(e) { return e.message; }` });
  assert.equal(r.returned, 'facade result too large'); // JSON is 62 UTF-8 bytes
  const at = await sandbox({ limits: { returned_bytes: 62, call_result_bytes: 62 } }).run({
    session, body: 'h_1', source: 'return mc.state()' });
  assert.equal(at.ok, true);
  assert.equal(Buffer.byteLength(JSON.stringify(at.returned)), 62);
  const childSource = `process.stdout.write(JSON.stringify({t:'hb', blob:'界'.repeat(40)})+'\\n'); setInterval(()=>{},1000)`;
  const line = await sandbox({ childSource, limits: { line_bytes: 100 } }).run({ session, body: 'h_1', source: 'return 1' });
  assert.equal(line.error.code, 'output_exceeded');
  assert.equal(session.frames.length, 0);
});

test('replacement generation, including owner ABA, never receives cleanup Stop', async () => {
  for (const replaceHelper of [false, true]) {
    const session = fakeSession();
    let generation = { owner: 'A' }, sent;
    const started = new Promise(resolve => { sent = resolve; });
    session.request = async (op) => {
      session.frames.push({ op }); sent();
      return new Promise(() => {}); // wire response never arrives
    };
    const h = sandbox().start({ session, body: 'h_1', custody: () => generation,
      source: 'mc.dig({}); mc.dig({})' });
    await started;
    if (replaceHelper) session.helpers.set('h_1', { state: null });
    else { generation = { owner: 'B' }; generation = { owner: 'A' }; }
    const r = await h.done;
    assert.equal(r.error.code, 'custody_lost');
    assert.equal(r.stop_sent, false);
    assert.equal(session.stops, 0);
    assert.equal(session.frames.length, 1);
    await assert.rejects(async () => process.kill(h.pid, 0));
  }
});

test('real AgentSession final admission fences queued facade and cleanup across replacement/ABA', async () => {
  for (const cleanup of [false, true]) {
    const connector = new Connector({ url: 'ws://unused.invalid', pace: true });
    const frames = [];
    let generation = {}, resolveDig, signalDig, signalQueued, release;
    const digStarted = new Promise(resolve => { signalDig = resolve; });
    const queued = new Promise(resolve => { signalQueued = resolve; });
    let admissions = 0;
    connector.pacer = { enqueue(body, send) {
      if (cleanup && ++admissions === 1) return send();
      return new Promise((resolve, reject) => {
        release = () => { try { resolve(send()); } catch (e) { reject(e); } }; signalQueued();
      });
    } };
    connector.ws = { send(raw) { frames.push(JSON.parse(raw).method); } };
    connector.next = async () => {
      const [id, op] = [...connector.ops.entries()].at(-1);
      if (op === 'mc.dig') {
        signalDig(); return new Promise(resolve => { resolveDig = () => resolve({ id, result: {} }); });
      }
      return { id, result: { status: 'done', code: 'stopped' } };
    };
    const session = new AgentSession(connector);
    session.helpers.set('h_1', { state: null });
    const h = sandbox().start({ session, body: 'h_1', custody: () => generation, source: 'mc.dig({x:1,y:2,z:3})' });
    if (cleanup) { await digStarted; h.cancel(); }
    await queued;
    generation = {}; generation = {}; // even same-owner reacquisition has a new token
    session.helpers.set('h_1', { state: null });
    release();
    const r = await h.done;
    assert.equal(r.stop_sent, false);
    assert.deepEqual(frames, cleanup ? ['mc.dig'] : []);
    if (cleanup) { resolveDig(); await sleep(10); assert.equal(r.dispatched[0].status, 'received'); }
    await assert.rejects(async () => process.kill(h.pid, 0));
  }
});

test('cancellation retains dispatched identity and late receipt without waiting or resuming child', async () => {
  const session = fakeSession();
  let sent, respond;
  const started = new Promise(resolve => { sent = resolve; });
  session.request = async (op) => {
    session.frames.push({ op }); sent();
    return new Promise(resolve => { respond = resolve; });
  };
  session.act = async () => { session.stops++; return {}; };
  const h = sandbox().start({ session, body: 'h_1', source: 'mc.dig({}); mc.dig({})' });
  await started;
  h.cancel();
  const r = await h.done;
  assert.equal(r.dispatched.length, 1);
  assert.deepEqual(r.dispatched[0], { call: 1, op: 'mc.dig', body: 'h_1', status: 'pending', id: null });
  respond({ id: 'late-wire-id', result: {} });
  await sleep(20);
  assert.deepEqual(r.actions, ['late-wire-id']);
  assert.equal(r.dispatched[0].status, 'received');
  assert.equal(r.dispatched[0].id, 'late-wire-id');
  assert.equal(session.frames.length, 1);
  assert.equal(session.stops, 1);
});

test('already-aborted signal and invalid inputs never spawn a child', async () => {
  const session = fakeSession();
  const ac = new AbortController(); ac.abort();
  assert.equal((await sandbox().run({ session, body: 'h_1', source: 'return 1', signal: ac.signal })).error.code, 'cancelled');
  assert.equal((await sandbox().run({ session, body: 'h_1', source: '' })).error.code, 'bad_source');
  assert.equal((await sandbox().run({ session, body: 'h_1', source: 'x'.repeat(PROGRAM_LIMITS.source_bytes + 1) })).error.code, 'bad_source');
  assert.equal((await sandbox().run({ session, source: 'return 1' })).error.code, 'bad_session');
  assert.equal((await sandbox().run({ session, body: 'h_1', source: 'return 1', deadline_ms: 0 })).error.code, 'bad_deadline');
  assert.equal(session.frames.length, 0);
});

test('child that writes garbage or skips the handshake is killed (late/forged messages)', async () => {
  for (const [childSource, code] of [
    [`process.stdout.write('not json\\n'); setInterval(() => {}, 1000)`, 'bridge_violation'],
    [`process.stdout.write(JSON.stringify({ t: 'ready', env_keys: 3 }) + '\\n'); setInterval(() => {}, 1000)`, 'env_leak'],
    [`process.stdout.write(JSON.stringify({ t: 'call', id: 1, op: 'mc.dig', args: {} }) + '\\n'); setInterval(() => {}, 1000)`, 'bridge_violation'],
    [`process.stdout.write(JSON.stringify({ t: 'ready', env_keys: 0 }) + '\\n' + JSON.stringify({ t: 'done', ok: true, returned: '1' }) + '\\n' + JSON.stringify({ t: 'call', id: 1, op: 'mc.dig', args: {} }) + '\\n'); setInterval(() => {}, 1000)`, null],
  ]) {
    const session = fakeSession();
    const r = await sandbox({ childSource }).run({ session, body: 'h_1', source: 'return 1' });
    if (code) assert.equal(r.error.code, code);
    else assert.equal(r.ok, true); // a message after `done` is never processed
    assert.equal(session.frames.length, 0);
  }
});
