// Local AIDE 2 backend peer. All adapter authority passes through Aide2Bridge.
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { Aide2Bridge } from '../../connector/aide2.mjs';

// Use Connector's declared dependency, not an undeclared repository-root install.
const require = createRequire(new URL('../../connector/package.json', import.meta.url));
const { WebSocketServer, WebSocket } = require('ws');
const PATH = '/v2/workspaces/cogent-demo/aide/2/frontend';
const TIMEOUT = 75_000;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const failure = (code, message = code) => Object.assign(new Error(message), { code });

/**
 * ready() waits for hello + restored mc_state subscription (not for a body sample).
 * IO matches Coglet's MinecraftRunner/AideCLI. Only the pinned body/app is allowed.
 * onOwnerRequest(text, context) is invoked in a later event-loop turn, after ACK.
 * renderChat(rawText) must return the text to send through Connector's text gate.
 * close() owns bridge/Connector shutdown; do not share this Connector with a bridge.
 */
export async function createLoopback({ connector, body, owner, onOwnerRequest, renderChat }) {
  if (!connector || typeof body !== 'string' || !body || typeof owner !== 'string' || !owner) throw failure('invalid', 'Connector, body and owner are required');
  if (onOwnerRequest !== undefined && typeof onOwnerRequest !== 'function') throw failure('invalid', 'onOwnerRequest must be a function');
  if (typeof renderChat !== 'function') throw failure('invalid', 'renderChat must be supplied by the host');
  const token = randomBytes(32).toString('hex');
  const thread = `cogent-demo-${randomUUID()}`;
  const registrations = [], acts = [], chats = [];
  const pending = new Map(), waiters = new Set(), listeners = new Set(), tasks = new Set(), hostWork = new Set();
  let socket, bridge, closed = false, fatal, registration, revision = 0, subscribed = -1;
  let latest = null, samples = 0, freshAfter = -1, freshSeq = -1, lastSenseSeq = 0, chatSeq = 0, ownerSeq = 0;
  let subscriptionWork, chatWork = Promise.resolve(), chatPoisoned = false, closing;
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, path: PATH,
    maxPayload: 1_048_576, perMessageDeflate: false,
    handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false });

  function wake() { for (const fn of [...waiters]) fn(); }
  function errorNow() { if (closed) throw failure('closed'); if (fatal) throw fatal; }
  function waitFor(test, label) {
    return new Promise((resolve, reject) => {
      const finish = (error, value) => { clearTimeout(timer); waiters.delete(check); error ? reject(error) : resolve(value); };
      const check = () => { try { errorNow(); const value = test(); if (value) finish(null, value); } catch (error) { finish(error); } };
      const timer = setTimeout(() => finish(failure('timeout', `${label} timeout`)), TIMEOUT);
      waiters.add(check); check();
    });
  }
  function report(error) {
    for (const listener of [...listeners]) {
      try { listener.onError?.(error); } catch { /* Host callback has no wire authority. */ }
    }
  }
  function fail(error) { fatal ??= error; wake(); report(error); }
  function send(frame, ws = socket) {
    errorNow();
    if (!ws || ws.readyState !== WebSocket.OPEN) throw failure('closed');
    ws.send(JSON.stringify(frame));
  }
  function reply(ws, message, result) { send({ jsonrpc: '2.0', id: message.id, result }, ws); }
  function request(method, params) {
    errorNow();
    const id = `loopback-${randomUUID()}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(failure('timeout', `${method} timeout; do not replay uncertain actions`)); }, TIMEOUT);
      pending.set(id, { resolve, reject, timer });
      try { send({ jsonrpc: '2.0', id, method, params }); }
      catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }
  function cancelPending(error) {
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(error); }
    pending.clear();
  }
  function defer(fn) {
    const handle = setImmediate(() => { tasks.delete(handle); if (!closed) fn(); });
    tasks.add(handle);
  }
  function projectedState(value) {
    const state = value?.bodies?.find(item => item.body === body);
    if (!state) return null;
    const { server: _server, play_profile: _profile, activity: _activity, ...event } = structuredClone(state);
    return event;
  }
  function publish(params) {
    if (params?.sensor !== 'mc_state') return;
    if (!Number.isSafeInteger(params.seq) || params.seq < 1 || !Array.isArray(params.value?.bodies)) throw failure('invalid', 'invalid state subscription');
    lastSenseSeq = params.seq;
    latest = projectedState(params.value);
    samples++;
    wake();
    if (!latest) return;
    const line = { sensor: 'mc_state', seq: params.seq, value: latest };
    // Host code is never executed inside the WebSocket message callback.
    defer(() => {
      for (const listener of [...listeners]) {
        try { listener.onState(structuredClone(line)); }
        catch (error) { try { listener.onError?.(error); } catch {} }
      }
    });
  }
  function receive(ws, message) {
    if (message.jsonrpc !== '2.0') throw failure('protocol');
    if (message.method === 'hello' && message.id !== undefined) {
      registration = structuredClone(message.params);
      registrations.push(structuredClone(message.params));
      revision++; subscribed = -1; latest = null;
      // A refreshed registration is a new subscription epoch (wire seq may reset).
      // Require a sample from that epoch, never an old cached body state.
      freshAfter = samples; freshSeq = -1;
      reply(ws, message, { chat: { thread, last_seq: chatSeq, busy: false } });
      wake();
      return;
    }
    if (message.method === 'chat.send' && message.id !== undefined) {
      const { text, context } = message.params ?? {};
      if (typeof text !== 'string' || context?.body !== body) throw failure('invalid', 'invalid pinned owner request');
      // ACK first. A long-running policy must never block the bridge's chat.send RPC.
      reply(ws, message, { seq: ++ownerSeq });
      const copy = structuredClone(context);
      defer(() => {
        const work = Promise.resolve().then(() => onOwnerRequest?.(text, copy)).catch(fail);
        hostWork.add(work);work.finally(() => hostWork.delete(work));
      });
      return;
    }
    if (message.method === 'sense') { publish(message.params); return; }
    if (message.method && message.id !== undefined) {
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } }, ws);
      return;
    }
    if (message.method) return;
    const held = pending.get(message.id);
    if (!held) return;
    clearTimeout(held.timer); pending.delete(message.id);
    if (message.error) held.reject(failure(message.error.data?.code ?? 'rpc_error', message.error.message ?? 'RPC failed'));
    else held.resolve(message.result);
  }
  wss.on('connection', (ws, req) => {
    if (closed || socket || req.url !== PATH || ws.protocol !== 'aide.2') { ws.terminate(); return; }
    socket = ws;
    let authenticated = false;
    const authTimer = setTimeout(() => ws.terminate(), 10_000);
    ws.on('message', (data, binary) => {
      try {
        if (binary) throw failure('protocol');
        const message = JSON.parse(data.toString());
        if (!object(message)) throw failure('protocol');
        if (!authenticated) {
          const offered = message.auth?.token;
          if (Object.keys(message).length !== 1 || typeof offered !== 'string' || Buffer.byteLength(offered) !== Buffer.byteLength(token) || !timingSafeEqual(Buffer.from(offered), Buffer.from(token))) throw failure('auth');
          authenticated = true; clearTimeout(authTimer);
          send({ binding: { frontend_id: 'cogent-demo-loopback', version: '2', max_message_bytes: 1_048_576 } }, ws);
          send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } }, ws);
          return;
        }
        receive(ws, message);
      } catch { fail(failure('protocol', 'loopback peer protocol failure')); ws.terminate(); }
    });
    ws.on('error', () => { if (!closed) fail(failure('socket', 'loopback socket error')); });
    ws.on('close', () => {
      clearTimeout(authTimer);
      if (socket !== ws) return;
      socket = null; latest = null; subscribed = -1;
      const error = failure('closed', 'loopback connection lost; uncertain work is not replayed');
      cancelPending(error);
      if (!closed) { fail(error); bridge.stop(); }
      wake();
    });
  });
  await new Promise((resolve, reject) => {
    wss.once('listening', resolve); wss.once('error', reject);
  });
  wss.on('error', () => fail(failure('socket', 'loopback listener error')));
  bridge = new Aide2Bridge({ connector, platformURL: `http://127.0.0.1:${wss.address().port}`,
    workspaceId: 'cogent-demo', token, chatBody: body, chatOwner: owner, timeoutMs: TIMEOUT });

  function ensureSubscription() {
    if (subscriptionWork) return subscriptionWork;
    subscriptionWork = (async () => {
      while (true) {
        await waitFor(() => bridge.ready && registration, 'bridge ready');
        const target = revision;
        if (subscribed === target) return;
        await request('subscribe', { sensor: 'mc_state', interval_ms: 50 });
        if (target === revision && bridge.ready) { subscribed = target; wake(); return; }
      }
    })().finally(() => { subscriptionWork = null; });
    return subscriptionWork;
  }
  async function ready() { errorNow(); await ensureSubscription(); }
  function onStatus(status) {
    wake();
    if (status.state === 'ready') defer(() => { ready().catch(fail); });
    if (['refused', 'registration-failed', 'chat-not-delivered'].includes(status.state)) fail(failure(status.code ?? status.state));
  }
  bridge.on('status', onStatus);
  function checkApp(app) {
    errorNow();
    if (app !== undefined && app !== registration?.app?.id) throw failure('not_found', 'wrong configured app');
  }
  function checkBody(payload) { if (payload?.body !== body) throw failure('invalid', 'wrong pinned body'); }
  function receipt(envelope) {
    if (envelope?.source !== 'adapter') throw failure('local_disposition', 'not an adapter receipt; do not replay');
    const result = envelope.result;
    if (!object(result) || !['done', 'rejected', 'failed', 'cancelled', 'timed_out'].includes(result.status) || typeof result.code !== 'string' || typeof result.note !== 'string' || !object(result.evidence)) throw failure('invalid_receipt', 'adapter did not return a terminal receipt');
    return structuredClone(result);
  }
  const io = {
    async registry(app) {
      await ready(); checkApp(app);
      const projected = structuredClone(registration);
      const sensor = projected.sensors.find(item => item.name === 'mc_state');
      if (!sensor) throw failure('not_found', 'mc_state not registered');
      sensor.pull = { args: { type: 'object', required: ['body'], additionalProperties: false, properties: { body: { const: body } } } };
      const item = sensor.value?.properties?.bodies?.items;
      if (item) {
        sensor.value = structuredClone(item);
        delete sensor.value.properties.server;
        sensor.value.required = sensor.value.required.filter(name => name !== 'server');
      }
      return { apps: [{ ...projected, connected: true }] };
    },
    async pull(sensor, args, app) {
      await ready(); checkApp(app); checkBody(args);
      if (sensor === 'mc_state') {
        if (Object.keys(args).length !== 1) throw failure('invalid', 'mc_state pull accepts only {body}');
        await waitFor(() => latest && samples > freshAfter && latest.seq > freshSeq, 'fresh mc_state');
        return structuredClone(latest);
      }
      await sleep(110);
      return receipt((await request('pull', { sensor, args })).value);
    },
    async act(actuator, args, app) {
      await ready(); checkApp(app); checkBody(args);
      const record = { actuator, args: structuredClone(args) };
      acts.push(record);
      try {
        await sleep(110);
        // Paper emits changed state, not a heartbeat. Capture the pre-dispatch
        // sample fence: a post-action state can legitimately precede its RPC reply.
        freshAfter = samples;
        freshSeq = latest?.seq ?? freshSeq;
        const answer = await request('act', { actuator, args });
        record.raw = structuredClone(answer.result);
        const result = receipt(answer.result);
        record.result = structuredClone(result);
        return result;
      } catch (error) { freshAfter = samples; freshSeq = latest?.seq ?? freshSeq; record.error = error.code ?? error.message; throw error; }
    },
    subscribe(sensor, app, onState, onError, _intervalMs = 250) {
      if (sensor !== 'mc_state' || typeof onState !== 'function') throw failure('invalid', 'only mc_state subscriptions are exposed');
      const listener = { onState, onError };
      listeners.add(listener);
      ready().then(() => {
        checkApp(app);
        if (latest && listeners.has(listener)) onState({ sensor, seq: lastSenseSeq, value: structuredClone(latest) });
      }).catch(error => { if (listeners.has(listener)) { try { onError?.(error); } catch {} } });
      return () => listeners.delete(listener); // Internal state subscription stays desired for pulls.
    },
    chat(text) {
      const work = chatWork.then(async () => {
        await ready();
        if (chatPoisoned) throw failure('outcome_unknown', 'prior chat failed; do not replay');
        if (typeof text !== 'string') throw failure('invalid', 'chat text must be a string');
        await sleep(110);
        const rendered = await renderChat(text);
        if (typeof rendered !== 'string') throw failure('invalid', 'renderChat must return a string');
        // chat-result fires just before Bridge clears chatBusy in its finally.
        await new Promise(resolve => setImmediate(resolve));
        errorNow();
        if (bridge.chatBusy) throw failure('busy', 'another bridge chat is in flight');
        const record = { raw: text, rendered };
        chats.push(record);
        const delivered = new Promise((resolve, reject) => {
          let timer;
          const cleanup = () => { clearTimeout(timer); bridge.off('chat-result', done); waiters.delete(check); };
          const done = envelope => { cleanup(); resolve(envelope); };
          const check = () => { try { errorNow(); } catch (error) { cleanup(); reject(error); } };
          timer = setTimeout(() => { cleanup(); reject(failure('timeout', 'chat-result timeout; do not replay')); }, TIMEOUT);
          bridge.on('chat-result', done); waiters.add(check);
          try { send({ jsonrpc: '2.0', method: 'chat.message', params: { thread, message: { role: 'cogent', seq: ++chatSeq, text: rendered } } }); }
          catch (error) { cleanup(); reject(error); }
        });
        try {
          const envelope = await delivered;
          record.receipt = structuredClone(envelope);
          const result = receipt(envelope);
          record.shown = result.evidence.shown;
          if (result.status !== 'done' || result.code !== 'shown' || record.shown !== rendered) throw failure('chat_mismatch', 'adapter shown text does not match host-rendered text');
          return result;
        } catch (error) { chatPoisoned = true; record.error = error.code ?? error.message; throw error; }
      });
      chatWork = work.catch(() => {});
      return work;
    },
  };

  async function close() {
    if (closing) return closing;
    closed = true; wake(); cancelPending(failure('closed'));
    for (const task of tasks) clearImmediate(task);
    tasks.clear(); listeners.clear();
    bridge.off('status', onStatus); bridge.stop();
    for (const ws of wss.clients) ws.terminate();
    closing = Promise.all([new Promise(resolve => wss.close(() => resolve())), ...hostWork]);
    await closing;
  }
  try { bridge.start(); }
  catch (error) { await close(); throw error; }
  return { io, bridge, close, ready, registrations, acts, chats };
}
