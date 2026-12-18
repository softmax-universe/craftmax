import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { setTimeout as sleep } from 'node:timers/promises';

const appeared = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;
const referenceLimits = JSON.parse(readFileSync(new URL('../../spec/v0.1/reference-limits.json', import.meta.url)));
export const bodyId = (n) => `h_${n.toString(16).padStart(8, '0')}`;
export async function until(pred, timeout = 5000) {
  const end = performance.now() + timeout;
  while (!pred()) {
    if (performance.now() > end) throw new Error('condition timed out');
    await sleep(5);
  }
}
export async function endpoint(t, { id = 'a', bodies = [bodyId(1)], hold = false, token = 'fixture-token', limits = {}, ops, session, serverHealth = false } = {}) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(wss, 'listening');
  const state = { id, wss, bodies, hold, limits, tokens: new Set([token]), messages: [], applications: [], connections: 0, latest: null,
    config: { id, url: `ws://127.0.0.1:${wss.address().port}`, token } };
  state.announce = (ws, body) => {
    const event = structuredClone(appeared);
    if (ops) event.params.data.capabilities.ops = ops;
    Object.assign(event.params, { body, seq: ++ws.seq, at: Date.now() });
    ws.send(JSON.stringify(event));
  };
  state.gone = (ws, body) => ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.gone',
    params: { body, seq: ++ws.seq, at: Date.now(), data: { reason: 'removed' } } }));
  state.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
    result: { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } } }));
  wss.on('connection', (ws) => {
    state.connections++;
    state.latest = ws;
    ws.seq = 0;
    ws.on('message', (data) => {
      const m = JSON.parse(data);
      state.messages.push(m);
      if (m.method === 'hello') {
        if (!state.tokens.has(m.params.token)) return ws.close(4001);
        if (!serverHealth && m.params.capabilities !== undefined) {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id,
            error: { code: -32602, message: 'unknown hello field', data: { code: 'bad_args' } } }));
          return;
        }
        const health = serverHealth && m.params.capabilities?.includes('server.health');
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { version: '0.1', server: id, ...(session && { session }),
          ...(health && { capabilities: ['server.health'] }),
          limits: { ...referenceLimits, deadline_s_max: 60, scan_radius_max: 16, reply_chars: { minor: 120, adult: 300 }, ...state.limits } } }));
        for (const body of bodies) state.announce(ws, body);
      } else {
        state.applications.push(m);
        if (!state.hold) state.respond(ws, m);
      }
    });
  });
  t.after(async () => { for (const ws of wss.clients) ws.terminate(); await new Promise((r) => wss.close(r)); });
  return state;
}
