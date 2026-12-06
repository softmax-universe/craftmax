// Authenticated, loopback-only transport. No world/task policy belongs here.
import { timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { checkedLimits, actionAdmission, capState } from '../driver/src/adapter-limits.mjs';
import { WebSocketServer, WebSocket } from '../driver/node_modules/ws/wrapper.mjs';
import { validateMessage, VERSION, codes } from '../driver/src/schema.mjs';

const FRAME = 64 * 1024;
const BUDGET_MS = 5000;
const hello = limits => ({ version: VERSION, server: 'craftmax-client', limits: {
  deadline_s_max: 60, scan_radius_max: 16, reply_chars: { minor: 120, adult: 300 }, ...limits,
} });
const errorTable = new Map(codes.jsonrpc_errors.map(e => [e.data_code, e]));
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
async function bounded(promise, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} exceeded cleanup budget`)), BUDGET_MS);
    })]);
  } finally { clearTimeout(timer); }
}

/**
 * createSession() must return { act(request), close(), announce?(emit) }.
 * act receives the validated JSON-RPC request and returns its result payload.
 * close must cancel work and resolve ONLY once body ownership is released.
 * afterResult?(request, result) runs after each response (including replay), so
 * sessions can publish fresh state in wire order through their saved emit.
 * announce runs after the hello response; emit(method, {body,data,at?}) validates
 * events, supplies timestamp/connection sequence, and returns false if revoked.
 * Creation/announcement/cleanup failures fence this endpoint until restarted.
 * Action rejection/invalid output closes that connection (no invented results).
 */
export async function startEndpoint({ token, host = '127.0.0.1', port = 0, createSession, limits: overrides = {} }) {
  const limits = checkedLimits(overrides);
  if (!['127.0.0.1', '::1'].includes(host)) throw new Error('endpoint must bind a literal loopback address');
  if (typeof token !== 'string' || !token.length || token.length > 512) throw new Error('token must be 1–512 characters');
  if (typeof createSession !== 'function') throw new Error('createSession is required');
  // UTF-16 code units preserve exact JS strings, including lone surrogates;
  // UTF-8 would alias them to the replacement character before comparison.
  const secret = Buffer.from(token, 'utf16le');
  let owner = null, stopped = false, fence = null, tail = Promise.resolve();
  const peers = new Set();
  const server = new WebSocketServer({ host, port, maxPayload: FRAME, perMessageDeflate: false });
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const enqueue = fn => {
    const p = tail.then(fn);
    tail = p.catch(error => { fence ??= error; });
    return p;
  };
  function send(peer, message, op) {
    if (peer.dead || peer.ws.readyState !== WebSocket.OPEN) return false;
    const validation = validateMessage('to_runtime', message, op ? { op } : {});
    if (!validation.ok) throw new Error(`invalid outbound message: ${validation.errors.join('; ')}`);
    const text = JSON.stringify(message);
    if (Buffer.byteLength(text) > FRAME || peer.ws.bufferedAmount > FRAME * 4) throw new Error('outbound transport limit exceeded');
    peer.ws.send(text);
    return true;
  }
  function protocol(peer, id, name) {
    const e = errorTable.get(name);
    send(peer, { jsonrpc: '2.0', id: validId(id) ? id : null,
      error: { code: e.code, message: name, data: { code: name } } });
    if (e.close) retire(peer, e.close, name);
  }
  function retire(peer, code = 1011, reason = 'session ended') {
    if (peer.dead) return;
    peer.dead = true;
    for (const state of peer.states.values()) clearTimeout(state.timer);
    peer.states.clear();
    peer.ws.close(code, reason);
    // A non-cooperating peer must not retain resources through the close timeout.
    peer.killTimer = setTimeout(() => peer.ws.terminate(), 1000);
    // Cancellation must not wait behind an announcement which itself needs
    // close() to resolve. Admission still waits on the cached teardown promise.
    if (peer.session) dispose(peer).catch(error => { fence ??= error; });
    enqueue(() => dispose(peer));
  }
  function dispose(peer) {
    if (!peer.session) return Promise.resolve();
    return peer.disposal ??= Promise.resolve().then(async () => {
      try {
        // Invoke close before waiting for callbacks: close is what cancels them.
        await bounded(Promise.all([Promise.resolve().then(() => peer.session.close()),
          ...(peer.announcement ? [peer.announcement.catch(() => {})] : []),
          ...[...peer.pending].map(p => p.catch(() => {}))]), 'session teardown');
      } catch (error) { fence ??= error; throw error; }
      finally { if (owner === peer) owner = null; }
    });
  }
  async function activate(peer, request) {
    if (peer.dead || stopped) return;
    if (fence) return retire(peer, 1011, 'endpoint fenced');
    if (owner) {
      const old = owner;
      retire(old, 4003, 'replaced');
      await dispose(old);
    }
    if (peer.dead || stopped || fence) return retire(peer);
    owner = peer;
    const creating = Promise.resolve().then(() => createSession());
    // A timed-out factory might still acquire a body later. Fence permanently
    // and dispose its eventual value; never admit another factory meanwhile.
    try { peer.session = await bounded(creating, 'session creation'); }
    catch (error) {
      fence ??= error;
      creating.then(s => s?.close()).catch(() => {});
      throw error;
    }
    if (!peer.session || typeof peer.session.act !== 'function' || typeof peer.session.close !== 'function') {
      fence ??= new Error('invalid session API');
      throw fence;
    }
    if (peer.dead || stopped) { await dispose(peer); return; }
    send(peer, { jsonrpc: '2.0', id: request.id, result: hello(limits) }, 'hello');
    const emit = (method, { body, data, at = Date.now() }) => {
      if (peer.dead || owner !== peer) return false;
      const event = () => ({ jsonrpc: '2.0', method, params: { seq: peer.seq + 1, at, body, data } });
      if (method === 'mc.state') {
        // This player endpoint supports the advertised 36-slot inventory profile.
        // 8 KiB minimum covers its worst-case mandatory wire fields, not just allays.
        if (data.inventory.length > 36) throw new Error('player inventory exceeds 36 stacks');
        // Validate even a coalesced picture; a producer must not hide invalid data.
        const snapshot = capState(event(), limits.state_bytes_max);
        const validation = validateMessage('to_runtime', snapshot);
        if (!validation.ok) throw new Error(`invalid outbound state: ${validation.errors.join('; ')}`);
        let state = peer.states.get(body);
        if (!state) {
          if (peer.states.size >= 4096) throw new Error('state body limit');
          state = { sentAt: -Infinity, timer: null, latest: null };
          peer.states.set(body, state);
        }
        state.latest = snapshot;
        const publish = () => {
          state.timer = null;
          if (peer.dead || owner !== peer || !state.latest) return false;
          const remaining = 1000 / limits.state_per_s_max - (performance.now() - state.sentAt);
          if (remaining > 0) { state.timer = setTimeout(() => { try { publish(); } catch { retire(peer); } }, Math.ceil(remaining)); return true; }
          const message = state.latest; state.latest = null;
          message.params.seq = peer.seq + 1;
          // Seq can grow while coalesced: remeasure the actual final envelope.
          const sent = send(peer, capState(message, limits.state_bytes_max));
          if (sent) { peer.seq++; state.sentAt = performance.now(); }
          return sent;
        };
        if (!state.timer) {
          const remaining = 1000 / limits.state_per_s_max - (performance.now() - state.sentAt);
          if (remaining <= 0) return publish();
          state.timer = setTimeout(() => { try { publish(); } catch { retire(peer); } }, Math.ceil(remaining));
        }
        return true; // Accepted for latest-only publication, not necessarily sent yet.
      }
      if (method === 'body.gone') {
        const state = peer.states.get(body);
        if (state) { clearTimeout(state.timer); peer.states.delete(body); }
      }
      const sent = send(peer, event());
      if (sent) peer.seq++;
      return sent;
    };
    if (peer.session.announce) {
      peer.announcement = Promise.resolve().then(() => peer.session.announce(emit));
      await bounded(peer.announcement, 'session announcement');
    }
    // No action can acquire input until initial publication succeeds.
    if (!peer.dead && !stopped && !fence) peer.ready = true;
  }
  function receive(peer, data, binary) {
    if (peer.dead) return;
    if (binary) return protocol(peer, null, 'bad_message');
    let request;
    try { request = JSON.parse(data.toString()); }
    catch { return protocol(peer, null, 'parse_error'); }
    const v = validateMessage('to_adapter', request);
    if (!v.ok) return protocol(peer, request?.id, v.code);
    if (v.kind === 'hello') {
      if (peer.handshaking || peer.ready) return protocol(peer, request.id, 'bad_message');
      const candidate = Buffer.from(request.params.token, 'utf16le');
      if (candidate.length !== secret.length || !timingSafeEqual(candidate, secret)) return protocol(peer, request.id, 'unauthorized');
      if (request.params.version !== VERSION) return protocol(peer, request.id, 'unsupported_version');
      peer.handshaking = true;
      enqueue(() => activate(peer, request)).catch(error => {
        fence ??= error;
        retire(peer);
      });
      return;
    }
    if (!peer.ready) return protocol(peer, request.id, 'bad_message');
    const stored = peer.results.get(request.id);
    if (stored) {
      if (stored.response) {
        if (peer.pending.size >= 64) return retire(peer, 1008, 'request limit');
        send(peer, stored.response, stored.op);
        const replay = Promise.resolve().then(() => {
          if (!peer.dead) return peer.session.afterResult?.(structuredClone(stored.request), structuredClone(stored.response.result));
        }).catch(error => {
          if (error?.code === 'cleanup_failed') fence ??= error;
          retire(peer);
        }).finally(() => peer.pending.delete(replay));
        peer.pending.add(replay);
      }
      return; // In-flight duplicates produce no additional response.
    }
    // Retention cannot evict idempotency keys. Close instead of unbounded growth.
    if (peer.results.size >= 4096 || peer.pending.size >= 64) return retire(peer, 1008, 'request limit');
    const refusal = peer.admit(request.params.body);
    const record = { op: request.method, request: structuredClone(request), response: null };
    peer.results.set(request.id, record);
    const p = Promise.resolve().then(() => {
      if (peer.dead) return;
      if (refusal) return refusal; // No executor call and no queued retry.
      return peer.session.act(structuredClone(request));
    }).then(async result => {
      if (peer.dead) return;
      const response = { jsonrpc: '2.0', id: request.id, result };
      send(peer, response, request.method);
      record.response = structuredClone(response);
      await peer.session.afterResult?.(structuredClone(record.request), structuredClone(response.result));
    }).catch(error => {
      if (error?.code === 'cleanup_failed') fence ??= error;
      retire(peer);
    }).finally(() => peer.pending.delete(p));
    peer.pending.add(p);
  }
  server.on('connection', ws => {
    if (stopped || fence || peers.size >= 32) {
      // Even denied upgrades can have buffered frames. Install an error listener
      // before terminating so an oversized frame cannot crash the whole process.
      ws.on('error', () => {});
      ws.terminate();
      return;
    }
    const peer = { ws, dead: false, ready: false, handshaking: false, seq: 0,
      lastPong: Date.now(), results: new Map(), pending: new Set(), states: new Map(), admit: actionAdmission(limits) };
    peers.add(peer);
    ws.on('pong', () => { peer.lastPong = Date.now(); });
    ws.on('message', (data, binary) => {
      try { receive(peer, data, binary); } catch { retire(peer); }
    });
    ws.on('error', () => retire(peer));
    ws.on('close', () => { clearTimeout(peer.killTimer); peers.delete(peer); retire(peer); clearTimeout(peer.killTimer); });
  });
  const heartbeat = setInterval(() => {
    for (const peer of peers) {
      if (Date.now() - peer.lastPong >= 30_000) retire(peer, 1001, 'ping timeout');
      else if (!peer.dead && peer.ws.readyState === WebSocket.OPEN) peer.ws.ping();
    }
  }, 10_000);
  heartbeat.unref();
  const address = server.address();
  let closing;
  return {
    url: `ws://${host === '::1' ? '[::1]' : host}:${address.port}`,
    close() {
      return closing ??= (async () => {
        stopped = true;
        clearInterval(heartbeat);
        for (const peer of peers) retire(peer, 1001, 'endpoint closed');
        await tail;
        await new Promise(resolve => server.close(resolve));
        if (fence) throw fence;
      })();
    },
  };
}
