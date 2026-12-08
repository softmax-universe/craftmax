// Disposable local AIDE transport adapter for the real harness policy, not a model backend.
// It forwards no external traffic and never executes an action itself.
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from '../../connector/node_modules/ws/wrapper.mjs';
import { registrationDigest } from '../../connector/aide2.mjs';

export async function localPolicyRelay() {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 1_048_576,
    handleProtocols: protocols => protocols.has('aide.2') ? 'aide.2' : false });
  await once(server, 'listening');
  const token = randomUUID(), workspaceId = randomUUID(), pending = new Map();
  const receivers = new Map(), passes = new Map(), actions = [];
  const stats = { connections: 0, registrations: 0, registrationChanges: 0, modelCalls: 0, builderWakes: 0, errors: [] };
  let backend, registration, digest, closed = false;
  const fail = error => { stats.errors.push(String(error.message ?? error)); };
  server.on('connection', (ws, req) => {
    stats.connections++;
    if (backend || req.url !== `/v2/workspaces/${workspaceId}/aide/2/frontend`) { ws.close(1008); return; }
    backend = ws;
    ws.once('message', data => {
      try {
        if (JSON.parse(data).auth?.token !== token) throw Error('relay auth refused');
        ws.send(JSON.stringify({ binding: { version: '2', max_message_bytes: 1_048_576 } }));
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: randomUUID(), method: 'aide.presence', params: { present: true } }));
        ws.on('message', data => {
          try {
            const m = JSON.parse(data);
            const answer = result => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
            if (m.method === 'hello') {
              const next = registrationDigest(m.params);
              if (digest && digest !== next) stats.registrationChanges++;
              digest = next; registration = m.params; stats.registrations++;
              answer({ chat: { thread: workspaceId, busy: false } });
            } else if (m.method === 'sense') receivers.get('subscribe')?.(m.params);
            else if (m.method === 'chat.send') {
              const id = randomUUID();
              answer({});
              const receiver = receivers.get('listen');
              if (!receiver) throw Error('chat arrived without live policy listener');
              receiver({ id, session: workspaceId, text: m.params.text, context: m.params.context });
            } else if (!m.method && pending.has(m.id)) {
              const held = pending.get(m.id); pending.delete(m.id); clearTimeout(held.timer);
              if (m.error) held.reject(Error(JSON.stringify(m.error))); else held.resolve(m.result);
            } else throw Error(`unexpected relay message: ${m.method}`);
          } catch (error) { fail(error); ws.terminate(); }
        });
      } catch (error) { fail(error); ws.terminate(); }
    });
    ws.on('error', fail);
    ws.on('close', () => { backend = null; if (!closed) fail(Error('bridge disconnected')); });
  });
  async function request(method, params) {
    if (!backend || backend.readyState !== 1) throw Error('bridge is offline');
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`${method} timed out; do not replay`)); }, 36_000);
      pending.set(id, { resolve, reject, timer });
      backend.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }
  const io = {
    async call(call) {
      if (call.command === 'pull') return (await request('pull', { sensor: call.name, args: call.args })).value;
      if (call.command === 'registry') return { apps: registration ? [{ ...registration, connected: backend?.readyState === 1 }] : [] };
      if (call.command === 'act') {
        const result = (await request('act', { actuator: call.name, args: call.args })).result;
        actions.push({ name: call.name, args: call.args, result });
        return result;
      }
      if (call.command === 'pass') { passes.set(call.id, call.text); return 'Passed.'; }
      if (call.command === 'prompt' && call.agent === 'builder') stats.builderWakes++;
      stats.modelCalls++;
      throw Error(`model/builder request forbidden in this benchmark: ${call.command}`);
    },
    async stream(call, receive, signal) {
      if (receivers.has(call.command)) throw Error('duplicate policy stream');
      receivers.set(call.command, receive);
      try {
        if (call.command === 'subscribe') await request('subscribe', { sensor: call.name, interval_ms: call.interval_ms });
        else if (call.command !== 'listen') throw Error('unsupported policy stream');
        await new Promise(resolve => {
          if (signal.aborted) resolve(); else signal.addEventListener('abort', resolve, { once: true });
        });
      } finally { receivers.delete(call.command); }
    },
  };
  return { io, request, stats, passes, actions, token, workspaceId,
    platformURL: `http://127.0.0.1:${server.address().port}`,
    listening: () => receivers.has('listen') && receivers.has('subscribe'),
    close: async () => {
      closed = true;
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(Error('relay closed')); }
      pending.clear();
      for (const ws of server.clients) ws.terminate();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
