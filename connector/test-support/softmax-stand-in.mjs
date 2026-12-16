// Private test fixture. Wire shapes are from aide-sdk's consuming protocol,
// not the unpublished Pomme-derived draft. See softmax-stand-in.README.md.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

export const TEST_TOKEN = 'fixture-only-credential';
const MAX_BODY = 64 * 1024;
const MAX_FRAME = 1024 * 1024;
const THREAD = 'fixture-thread';
const AT = '2026-01-01T00:00:00Z';

function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) {
    throw new TypeError(`${name} must be an integer in 0..10000`);
  }
  return value;
}

export async function startSoftmaxStandIn(options = {}) {
  const {
    token = TEST_TOKEN, account = 'fixture@example.invalid',
    workspace = { provisioning_id: 'ws_fixture', player_id: 'ply_fixture', status: 'running' },
    script = {}, captureLimit = 200, captureBytes = 4096, authTimeoutMs = 1000,
  } = options;
  count(captureLimit, 'captureLimit');
  count(captureBytes, 'captureBytes');
  if (captureBytes < 64 || !Number.isInteger(authTimeoutMs) || authTimeoutMs < 1 || authTimeoutMs > 10000) {
    throw new TypeError('invalid captureBytes or authTimeoutMs');
  }
  if (typeof token !== 'string' || token.length === 0) throw new TypeError('token required');
  const remaining = Object.fromEntries(['refusals', 'lost_sends', 'bad_gateways'].map(
    key => [key, count(script[key] ?? 0, key)]));
  const refuseAs = script.refuse_as ?? 'starting';
  if (!['starting', 'paused', 'gone', 'forbidden', 'unavailable'].includes(refuseAs)) {
    throw new TypeError('invalid refuse_as');
  }
  const replies = structuredClone(script.replies ?? []);
  if (!Array.isArray(replies) || replies.length > 200 || replies.some(
    text => typeof text !== 'string' || Buffer.byteLength(text) > MAX_BODY)) {
    throw new TypeError('replies must contain at most 200 bounded strings');
  }
  const refuseCredential = Boolean(script.refuse_credential);
  let current = structuredClone(workspace);
  const player = current?.player_id ?? 'ply_fixture';
  const workspaceId = current?.provisioning_id ?? 'ws_fixture';
  const relayPath = `/v2/workspaces/${encodeURIComponent(workspaceId)}/aide/2/frontend`;
  const records = [];
  const sockets = new Set();
  const timers = new Set();
  const history = [];
  const receipts = new Map();
  let sequence = 0;
  let messageSeq = 0;
  let dropped = 0;
  let stopping = false;
  let stopPromise;

  // Do not retain arbitrary request bodies/headers: authorization is represented
  // only by its presence, auth frames only by their kind. Replace the configured
  // credential even if a caller accidentally embeds it in ordinary JSON.
  function capture(kind, detail) {
    const safe = JSON.stringify(detail).split(token).join('[REDACTED]')
      .replace(/Bearer\s+[^\s"\\]+/gi, 'Bearer [REDACTED]');
    const clipped = Buffer.byteLength(safe) > captureBytes;
    const data = clipped ? { truncated: true, prefix: Buffer.from(safe).subarray(0, captureBytes).toString() }
      : JSON.parse(safe);
    const entry = { seq: ++sequence, kind, ...data };
    if (captureLimit && records.length === captureLimit) { records.shift(); dropped++; }
    if (captureLimit) records.push(entry);
    else dropped++;
  }
  function json(response, status, value) {
    response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
    response.end(JSON.stringify(value));
  }
  function recordRequest(request, kind) {
    // Never retain URL query values (credentials must not be sent there).
    capture(kind, { method: request.method, path: request.url.split('?')[0],
      authorization: request.headers.authorization ? '[REDACTED]' : null });
  }
  const server = http.createServer(async (request, response) => {
    recordRequest(request, 'http');
    let bytes = 0;
    const chunks = [];
    try {
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > MAX_BODY) { json(response, 413, { error: 'too_large' }); return; }
        chunks.push(chunk);
      }
      if (stopping) return;
      if (request.headers.authorization !== `Bearer ${token}` || refuseCredential) {
        json(response, 401, { error: 'unauthorized' }); return;
      }
      const path = request.url.split('?')[0];
      if (request.method === 'GET' && path === '/whoami') {
        json(response, 200, { subject_type: 'user', user_email: account });
      } else if (request.method === 'GET' && path === '/v2/hermes') {
        json(response, 200, current);
      } else if (request.method === 'GET' && path === '/players') {
        json(response, 200, [{ id: player, disabled_at: null, is_default: true }]);
      } else if (request.method === 'POST' && path === '/v2/cogents') {
        const body = JSON.parse(Buffer.concat(chunks).toString());
        json(response, body.player_id === player ? 200 : 400, {});
      } else if (request.method === 'PUT' && path === `/v2/cogents/${encodeURIComponent(player)}/hermes/lifecycle`) {
        const body = JSON.parse(Buffer.concat(chunks).toString());
        if (body.desired_state !== 'running') { json(response, 400, {}); return; }
        if (current) current.status = 'running';
        json(response, 200, current);
      } else if (request.method === 'PUT' && path === `/v2/cogents/${encodeURIComponent(player)}/hermes`) {
        current ??= { provisioning_id: workspaceId, player_id: player, status: 'running' };
        json(response, 200, current);
      } else json(response, 404, { error: 'not_found' });
    } catch {
      if (!response.headersSent && !response.destroyed) json(response, 400, { error: 'invalid_request' });
    }
  });
  server.requestTimeout = 2000;
  server.headersTimeout = 2000;
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME,
    handleProtocols: protocols => protocols.has('aide.2') && 'aide.2' });
  server.on('upgrade', (request, socket, head) => {
    recordRequest(request, 'upgrade');
    const reject = status => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    if (stopping || request.url !== relayPath || request.headers['sec-websocket-protocol'] !== 'aide.2'
      || request.headers.authorization || request.headers.cookie) { reject('400 Bad Request'); return; }
    if (remaining.bad_gateways > 0) { remaining.bad_gateways--; reject('502 Bad Gateway'); return; }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', ws => {
    ws.on('error', () => {});
    let authenticated = false;
    const timer = setTimeout(() => ws.close(1008, 'credential required'), authTimeoutMs);
    timers.add(timer);
    ws.once('close', () => { clearTimeout(timer); timers.delete(timer); });
    const send = value => { if (ws.readyState === 1) ws.send(JSON.stringify(value)); };
    const result = (id, value) => send({ jsonrpc: '2.0', id, result: value });
    const failure = (id, code) => send({ jsonrpc: '2.0', id,
      error: { code: -32000, message: 'Scripted refusal', data: { code, retry_after_ms: 1 } } });
    const notify = (method, params) => send({ jsonrpc: '2.0', id: randomUUID(), method, params });
    const append = (role, text) => {
      const message = { seq: ++messageSeq, role, text, at: AT };
      history.push(message);
      if (history.length > 200) history.shift();
      notify('chat.message', { thread: THREAD, message });
      return message.seq;
    };
    ws.on('message', (bytes, binary) => {
      if (binary) { ws.close(1003, 'text required'); return; }
      let frame;
      try { frame = JSON.parse(bytes.toString()); } catch {
        if (!authenticated) ws.close(1008, 'credential required');
        return;
      }
      if (!authenticated) {
        capture('auth', { credential: '[REDACTED]' });
        if (!frame || Array.isArray(frame) || Object.keys(frame).length !== 1
          || Object.keys(frame.auth ?? {}).length !== 1 || frame.auth?.token !== token || refuseCredential) {
          ws.close(1008, 'credential refused'); return;
        }
        authenticated = true;
        clearTimeout(timer); timers.delete(timer);
        send({ binding: { frontend_id: randomUUID(), version: '2', max_message_bytes: MAX_FRAME } });
        notify('aide.presence', { present: true });
        return;
      }
      if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return;
      // Auth-shaped frames after binding must never expose a supplied credential.
      if ('auth' in frame) { capture('auth', { credential: '[REDACTED]' }); return; }
      capture('frame', { frame });
      const { id, method, params = {} } = frame;
      if (id === undefined || !method) return;
      if (remaining.refusals > 0) { remaining.refusals--; failure(id, refuseAs); return; }
      if (method === 'hello') result(id, { chat: { thread: THREAD, last_seq: messageSeq, busy: false } });
      else if (method === 'chat.history') {
        const after = Number.isSafeInteger(params?.after_seq) ? params.after_seq : 0;
        const limit = Number.isSafeInteger(params?.limit) ? Math.max(0, Math.min(200, params.limit)) : 200;
        const messages = history.filter(m => m.seq > after);
        result(id, { thread: THREAD, messages: messages.slice(0, limit), more: messages.length > limit, busy: false });
      } else if (method === 'chat.cancel') result(id, { cancelled: true });
      else if (method === 'chat.send') {
        if (typeof params?.text !== 'string' || Buffer.byteLength(params.text) > MAX_BODY) {
          failure(id, 'invalid'); return;
        }
        if (!receipts.has(id)) {
          const seq = append('user', params.text);
          receipts.set(id, seq);
          if (receipts.size > 200) receipts.delete(receipts.keys().next().value);
          if (replies.length) append('cogent', replies.shift());
        }
        if (remaining.lost_sends > 0) { remaining.lost_sends--; ws.terminate(); return; }
        result(id, { thread: THREAD, seq: receipts.get(id) });
      } else if (method !== 'sense') failure(id, 'unsupported');
    });
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
    });
  } catch (error) { wss.close(); throw error; }
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl, relayUrl: baseUrl.replace('http:', 'ws:') + relayPath,
    requests: () => structuredClone(records),
    get droppedRequests() { return dropped; },
    close() {
      if (!stopPromise) {
        stopping = true;
        stopPromise = new Promise((resolve, reject) => {
          for (const timer of timers) clearTimeout(timer);
          timers.clear();
          for (const ws of wss.clients) ws.terminate();
          for (const socket of sockets) socket.destroy();
          wss.close(() => server.close(error => error ? reject(error) : resolve()));
        });
      }
      return stopPromise;
    },
  };
}
