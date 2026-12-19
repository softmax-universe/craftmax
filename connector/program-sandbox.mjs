// Opt-in `program` act host (docs/ideas/program-act-sandbox.md, #140), offline slice.
// A model-written JavaScript program runs in a `node --permission` child; the parent never evaluates
// it. The only effect path is the parent's authenticated AgentSession: every facade call is a JSON
// line the parent validates, then turns into an ordinary wire op. Disabled unless `enabled: true`.
// See program-sandbox.README.md for the layers and the residual risk.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { StringDecoder } from 'node:string_decoder';

export const PROGRAM_LIMITS = Object.freeze({
  source_bytes: 16384, deadline_ms: 30_000, max_deadline_ms: 300_000, idle_ms: 1000, startup_ms: 5000, heap_mb: 64, rss_mb: 192,
  facade_calls: 1000, call_args_bytes: 4096, call_result_bytes: 32768, call_deadline_s: 10,
  stdout_bytes: 524288, line_bytes: 65536, log_lines: 20, log_chars: 200, returned_bytes: 16384,
});
// Default facade: world ops only. No speech (mc.reply, villager.say*, menu.open) and no program-chosen body.
export const DEFAULT_PROGRAM_OPS = Object.freeze(['mc.goto', 'mc.dig', 'mc.place', 'mc.query', 'mc.collect', 'mc.fill_area']);
const SPEECH_OPS = /^(mc\.reply|villager\.say|villager\.say_local|menu\.open)$/;
const TICK_MS = 100;

// The child. Serialized into `node --permission -e`, so it must stay self-contained (no imports, no
// closures over parent state). It runs the program in a code-generation-disabled vm context whose
// only capabilities are closures over a synchronous string-in/string-out bridge; no host object,
// Promise or Error from this realm ever reaches program code, and the bridge never throws.
function childMain() {
  'use strict';
  const fs = require('fs'), vm = require('vm');
  const stringify = JSON.stringify, parse = JSON.parse, byteLength = Buffer.byteLength;
  const decoder = new (require('string_decoder').StringDecoder)('utf8');
  const writeAll = (text) => {
    const b = Buffer.from(text);
    for (let off = 0; off < b.length;) {
      try { off += fs.writeSync(1, b, off, b.length - off); } catch (e) { if (e.code !== 'EAGAIN') process.exit(4); }
    }
  };
  const out = (m) => writeAll(stringify(m) + '\n');
  let buf = '';
  const readLine = () => {
    for (;;) {
      const i = buf.indexOf('\n');
      if (i >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); return l; }
      const chunk = Buffer.alloc(65536);
      let n;
      try { n = fs.readSync(0, chunk, 0, chunk.length, null); } catch (e) { if (e.code === 'EAGAIN') continue; n = 0; }
      if (n === 0) process.exit(3);
      buf += decoder.write(chunk.subarray(0, n));
    }
  };
  // Defense in depth: Node's permission model does not deny sockets, so drop the host-realm routes to them
  // (require, builtin loader, binding) before any program text exists. Program code never sees these anyway.
  const guard = (o, k) => { try { delete o[k]; } catch (e) { /* non-configurable */ } try { Object.defineProperty(o, k, { value: undefined }); } catch (e) { /* gone */ } };
  for (const k of ['require', 'module', 'exports', '__filename', '__dirname']) guard(globalThis, k);
  for (const k of ['getBuiltinModule', 'binding', '_linkedBinding', 'dlopen', 'mainModule']) guard(process, k);
  out({ t: 'ready', env_keys: Object.keys(process.env).length, hardened: typeof globalThis.require === 'undefined' && typeof process.getBuiltinModule === 'undefined' });
  const start = parse(readLine());
  let id = 0;
  const bridge = (op, argsJson) => {
    try {
      out({ t: 'call', id: ++id, op: String(op).slice(0, 64), args: parse(argsJson) });
      const m = parse(readLine());
      if (m.t !== 'reply' || m.id !== id) process.exit(5);
      return stringify({ ok: m.ok === true, json: String(m.json), message: String(m.message) });
    } catch (e) { return stringify({ ok: false, json: 'null', message: 'bridge error' }); }
  };
  const context = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
  const boot = vm.runInContext('(function (bridge, opsJson, maxCalls, maxLog, maxChars) {\n' +
    '"use strict";\n' +
    'const parse = JSON.parse, stringify = JSON.stringify, log = [], mc = {};\n' +
    'let calls = 0;\n' +
    'const call = (op, args) => {\n' +
    '  if (++calls > maxCalls) throw new Error("facade call limit");\n' +
    '  const r = parse(bridge(op, stringify(args === undefined ? {} : args)));\n' +
    '  if (!r.ok) throw new Error(r.message);\n' +
    '  return parse(r.json);\n' +
    '};\n' +
    'for (const op of parse(opsJson)) mc[op.slice(op.indexOf(".") + 1)] = (args) => call(op, args);\n' +
    'mc.state = () => call("state", {});\n' +
    'const say = (...a) => { if (log.length < maxLog) log.push(a.map((x) => String(x)).join(" ").slice(0, maxChars)); };\n' +
    'globalThis.mc = Object.freeze(mc);\n' +
    'globalThis.console = Object.freeze({ log: say, info: say, warn: say, error: say });\n' +
    'return () => stringify(log);\n' +
    '})', context, { filename: 'bootstrap.js' });
  const getLog = boot(bridge, stringify(start.ops), start.limits.calls, start.limits.log_lines, start.limits.log_chars);
  const wrapped = '(function () { try { const v = (function () { "use strict";' + start.source +
    '\n})(); if (v !== null && (typeof v === "object" || typeof v === "function") && typeof v.then === "function") throw new Error("async programs are not supported"); return JSON.stringify({ ok: true, r: v }); } catch (e) { return JSON.stringify({ ok: false, name: String(e && e.name), message: String(e && e.message), stack: String(e && e.stack) }); } })()';
  const finish = (m) => { out({ t: 'done', log: parse(getLog()), ...m }); process.exit(0); };
  let raw;
  try { raw = vm.runInContext(wrapped, context, { filename: 'program.js' }); } catch (e) {
    return finish({ ok: false, code: 'syntax_error', message: String(e && e.message).slice(0, 200), line: null });
  }
  const r = parse(raw);
  if (!r.ok) {
    const m = /program\.js:(\d+)/.exec(r.stack);
    return finish({ ok: false, code: 'program_error', message: (r.name + ': ' + r.message).slice(0, 200), line: m ? Number(m[1]) : null });
  }
  const returned = r.r === undefined ? 'null' : stringify(r.r);
  if (byteLength(returned, 'utf8') > start.limits.returned_bytes) return finish({ ok: false, code: 'result_too_large', message: 'returned value too large', line: null });
  finish({ ok: true, returned, line: null });
}
export const PROGRAM_CHILD_SOURCE = `(${childMain.toString()})()`;

const fail = (code, message, extra = {}) => ({ ok: false, returned: null, log: [], steps: 0, actions: [], error: { code, message }, stop_sent: false, ...extra });

/** Standalone failure used when the sandbox refuses to start. Never touches the session. */
const refused = (code, message) => ({ ...fail(code, message), child: null });

export function createProgramSandbox({ enabled = false, ops = DEFAULT_PROGRAM_OPS, limits = {}, childSource = PROGRAM_CHILD_SOURCE, nodePath = process.execPath } = {}) {
  const lim = { ...PROGRAM_LIMITS, ...limits };
  const allowed = new Set(ops);
  for (const op of allowed) if (SPEECH_OPS.test(op) || op === 'mc.stop' || !/^[a-z_]+\.[a-z_]+$/.test(op)) throw new Error(`program facade op not allowed: ${op}`);
  if (lim.deadline_ms > lim.max_deadline_ms) throw new Error('program deadline exceeds maximum');

  /** @returns {{pid: number|null, done: Promise<object>, cancel: (reason?: string) => void}} */
  function start({ session, body, source, signal, custody, deadline_ms = lim.deadline_ms } = {}) {
    if (!enabled) return { pid: null, cancel() {}, done: Promise.resolve(refused('disabled', 'program sandbox is disabled')) };
    if (typeof source !== 'string' || !source.trim() || Buffer.byteLength(source) > lim.source_bytes) {
      return { pid: null, cancel() {}, done: Promise.resolve(refused('bad_source', 'program source missing or too large')) };
    }
    if (typeof body !== 'string' || !session || typeof session.request !== 'function') {
      return { pid: null, cancel() {}, done: Promise.resolve(refused('bad_session', 'program needs an AgentSession and a body')) };
    }
    if (!Number.isInteger(deadline_ms) || deadline_ms < 1 || deadline_ms > lim.max_deadline_ms) {
      return { pid: null, cancel() {}, done: Promise.resolve(refused('bad_deadline', 'program deadline out of range')) };
    }
    // Capture a host generation token (legacy boolean callbacks still work). Latch any
    // observed loss, so later reacquisition cannot authorize cleanup for this run.
    let lost = false, generation, helper;
    try { generation = custody?.(); helper = session.helpers?.get(body); } catch { lost = true; }
    const alive = () => {
      if (lost) return false;
      try {
        session.check?.();
        const current = custody?.();
        if (current === false || current !== generation || session.helpers?.get(body) !== helper) lost = true;
      } catch { lost = true; }
      return !lost;
    };
    if (signal?.aborted || !alive()) return { pid: null, cancel() {}, done: Promise.resolve(refused(signal?.aborted ? 'cancelled' : 'custody_lost', 'program not started')) };

    const child = spawn(nodePath, ['--permission', '--disallow-code-generation-from-strings', `--max-old-space-size=${lim.heap_mb}`,
      '--input-type=commonjs', '-e', childSource], { env: {}, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const state = { settled: false, reason: null, steps: 0, actions: [], frames: 0, inflight: false, nextId: 1, ready: null,
      lastSeen: Date.now(), bytes: 0, buf: '', stderr: '', exit: null, finished: null };
    const decoder = new StringDecoder('utf8');
    const dispatched = []; // stable local call identity exists before any wire reply
    let finish;
    const done = new Promise((resolve) => { finish = resolve; });

    const kill = (code, message) => {
      if (state.settled) return;
      state.settled = true; // from here every child message and wire reply is dropped
      state.reason = { code, message };
      clearInterval(ticker); clearTimeout(deadline); signal?.removeEventListener('abort', onAbort);
      try { child.stdout.removeAllListeners('data'); child.stdin.destroy(); } catch { /* already gone */ }
      child.kill('SIGKILL');
    };
    const onAbort = () => kill('cancelled', 'cancelled by owner or Stop');
    signal?.addEventListener('abort', onAbort, { once: true });
    const deadline = setTimeout(() => kill('deadline', `program exceeded ${deadline_ms} ms`), deadline_ms);
    const ticker = setInterval(() => {
      if (state.settled) return;
      if (!alive()) return kill('custody_lost', 'session custody lost');
      const quiet = state.ready ? lim.idle_ms : lim.startup_ms; // a child waiting on a wire reply is not idle
      if (!state.inflight && Date.now() - state.lastSeen > quiet) return kill('unresponsive', `child silent for more than ${quiet} ms`);
      try {
        const rss = Number(readFileSync(`/proc/${child.pid}/statm`, 'utf8').split(' ')[1]) * 4096 / 1048576;
        if (rss > lim.rss_mb) kill('memory', `child RSS ${Math.round(rss)} MB exceeds ${lim.rss_mb} MB`);
      } catch { /* no /proc (or child gone): the heap cap and OOM detection still apply */ }
    }, TICK_MS);
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => { if (state.stderr.length < 4096) state.stderr += d.toString('utf8', 0, 4096); });
    const send = (m) => { if (!state.settled) { state.lastSeen = Date.now(); child.stdin.write(`${JSON.stringify(m)}\n`); } };

    async function onCall(m) {
      const id = state.nextId;
      if (m.id !== id || state.inflight) return kill('bridge_violation', 'facade call out of order or concurrent');
      if (state.steps >= lim.facade_calls) return kill('call_limit', `more than ${lim.facade_calls} facade calls`);
      const op = m.op;
      const args = m.args ?? {};
      if (typeof op !== 'string' || (op !== 'state' && !allowed.has(op))) return kill('op_denied', `facade op not allowed: ${String(op).slice(0, 40)}`);
      if (typeof args !== 'object' || args === null || Array.isArray(args) || Buffer.byteLength(JSON.stringify(args), 'utf8') > lim.call_args_bytes) {
        return kill('bridge_violation', 'facade args must be a bounded JSON object');
      }
      if (!alive()) return kill('custody_lost', 'session custody lost');
      state.nextId++; state.inflight = true; state.steps++;
      let reply;
      try {
        if (op === 'state') reply = { ok: true, value: session.helpers?.get(body)?.state ?? null };
        else {
          state.frames++;
          const receipt = { call: id, op, body, status: 'pending', id: null };
          dispatched.push(receipt);
          let response;
          try {
            response = await session.request(op, body, args, lim.call_deadline_s, { admit: () => !state.settled && alive() });
            receipt.id = response.id; receipt.status = 'received';
          } catch (error) { receipt.status = 'failed'; throw error; }
          // Retain late receipts even after done resolves; never resume the child.
          state.actions.push(response.id);
          if (state.settled) return;
          reply = { ok: true, value: response.result };
        }
      } catch (error) {
        if (state.settled) return;
        reply = { ok: false, message: String(error?.message ?? error).slice(0, 200) };
      }
      let json = JSON.stringify(reply.ok ? reply.value ?? null : null);
      if (Buffer.byteLength(json, 'utf8') > lim.call_result_bytes) reply = { ok: false, message: 'facade result too large' }, json = 'null';
      state.inflight = false;
      send({ t: 'reply', id, ok: reply.ok, json, message: reply.message });
    }

    function onLine(line) {
      let m;
      try { m = JSON.parse(line); } catch { return kill('bridge_violation', 'child wrote non-JSON'); }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return kill('bridge_violation', 'child message is not an object');
      if (m.t === 'hb') return;
      if (m.t === 'ready' && !state.ready) {
        if (m.env_keys !== 0) return kill('env_leak', `child environment has ${m.env_keys} keys`);
        if (m.hardened !== true && childSource === PROGRAM_CHILD_SOURCE) return kill('not_hardened', 'child did not drop require/getBuiltinModule');
        state.ready = { env_keys: 0, hardened: m.hardened === true };
        return send({ t: 'start', source, ops: [...allowed], limits: { calls: lim.facade_calls, log_lines: lim.log_lines,
          log_chars: lim.log_chars, returned_bytes: lim.returned_bytes } });
      }
      if (!state.ready) return kill('bridge_violation', 'child message before ready');
      if (m.t === 'call') { onCall(m); return; }
      if (m.t === 'done' && !state.finished) {
        if (state.inflight) return kill('unawaited_call', 'program ended with a facade call in flight');
        state.finished = m;
        state.settled = true;
        clearInterval(ticker); clearTimeout(deadline); signal?.removeEventListener('abort', onAbort);
        try { child.stdout.removeAllListeners('data'); child.stdin.destroy(); } catch { /* already gone */ }
        child.kill('SIGKILL');
        return;
      }
      kill('bridge_violation', `unexpected child message: ${String(m.t).slice(0, 20)}`);
    }

    child.stdout.on('data', (chunk) => {
      if (state.settled) return;
      state.lastSeen = Date.now();
      state.bytes += chunk.length;
      if (state.bytes > lim.stdout_bytes) return kill('output_exceeded', 'child output cap exceeded');
      state.buf += decoder.write(chunk);
      let nl;
      while (!state.settled && (nl = state.buf.indexOf('\n')) >= 0) {
        const line = state.buf.slice(0, nl); state.buf = state.buf.slice(nl + 1);
        if (Buffer.byteLength(line, 'utf8') > lim.line_bytes) return kill('output_exceeded', 'child line cap exceeded');
        if (line) onLine(line);
      }
      if (!state.settled && Buffer.byteLength(state.buf, 'utf8') > lim.line_bytes) kill('output_exceeded', 'child line cap exceeded');
    });
    child.on('error', (error) => { state.exit = { error: error.code }; if (!state.settled) kill('spawn_failed', String(error.message)); });
    child.on('close', async (code, sig) => {
      state.exit = { code, signal: sig };
      if (!state.settled) {
        const oom = /heap out of memory|Allocation failed|ineffective mark-compacts/i.test(state.stderr);
        state.reason = oom ? { code: 'heap_exceeded', message: `child exceeded ${lim.heap_mb} MB heap` } : { code: 'child_exit', message: `child exited (${code ?? sig}) without a result` };
        state.settled = true; clearInterval(ticker); clearTimeout(deadline); signal?.removeEventListener('abort', onAbort);
      }
      const base = { steps: state.steps, actions: state.actions, dispatched, child: { ...state.ready, exit: state.exit }, stop_sent: false };
      if (state.finished) {
        const d = state.finished;
        const log = Array.isArray(d.log) ? d.log.slice(0, lim.log_lines).map((s) => String(s).slice(0, lim.log_chars)) : [];
        let returned = null;
        try { returned = d.returned == null ? null : JSON.parse(d.returned); } catch { /* bounded by the child */ }
        return finish({ ok: d.ok === true, returned: d.ok === true ? returned : null, log, ...base,
          error: d.ok === true ? null : { code: String(d.code ?? 'program_error').slice(0, 40), message: String(d.message ?? '').slice(0, 200), line: Number.isInteger(d.line) ? d.line : null } });
      }
      // Killed or crashed: one mc.stop, only if a wire frame left (threat failures with no effect send nothing).
      if (state.frames > 0 && alive()) {
        try { await session.act('mc.stop', body, {}, 5, { admit: alive }); base.stop_sent = true; } catch { /* Stop is best effort; the adapter latches independently */ }
      }
      finish({ ok: false, returned: null, log: [], ...base, error: { ...state.reason, line: null } });
    });
    return { pid: child.pid, done, cancel: (reason) => kill('cancelled', reason || 'cancelled') };
  }

  return { enabled, limits: Object.freeze(lim), ops: [...allowed], start, run: (options) => start(options).done };
}
