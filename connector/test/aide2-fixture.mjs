import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { WebSocketServer } from 'ws';
import { Connector } from '../index.mjs';
import { Aide2Bridge } from '../aide2.mjs';
import { validateMessage } from '../../driver/src/schema.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

// Loopback AIDE 2 relay/backend peer. Every frame traverses real WebSockets;
// Adapter endpoint below validates requests and emits spec-conforming receipts.
export async function relay(t, { holdHello = false } = {}) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: p => p.has('aide.2') ? 'aide.2' : false });
  await once(wss, 'listening');
  const r = { wss, messages: [], connections: 0, holdHello,
    platformURL: `http://127.0.0.1:${wss.address().port}` };
  r.notices = [];
  r.send = m => {
    if (['aide.presence', 'chat.message', 'chat.state'].includes(m.method)) {
      m = { id: randomUUID(), ...m }; r.notices.push(m);
    }
    r.ws.send(JSON.stringify(m));
  };
  r.reply = (m, result) => r.send({ jsonrpc: '2.0', id: m.id, result });
  r.hello = m => r.reply(m, { chat: { thread: r.thread ?? 'fixture-thread', busy: false } });
  r.request = async (method, params, id = `backend-${++r.nextId}`) => {
    const start = r.messages.length;
    r.send({ jsonrpc: '2.0', id, method, params });
    await until(() => r.messages.slice(start).some(m => m.id === id && !m.method));
    return r.messages.slice(start).find(m => m.id === id && !m.method);
  };
  r.nextId = 0;
  wss.on('connection', (ws, req) => {
    assert.equal(req.url, '/v2/workspaces/fixture/aide/2/frontend');
    assert.equal(ws.protocol, 'aide.2');
    r.ws = ws; r.connections++;
    ws.once('message', data => {
      assert.deepEqual(JSON.parse(data), { auth: { token: 'relay-fixture' } });
      r.send({ binding: { frontend_id: 'fixture-front', version: '2', max_message_bytes: 1048576 } });
      r.send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } });
      ws.on('message', data => {
        const m = JSON.parse(data); r.messages.push(m);
        if (m.method === 'hello' && !r.holdHello) r.hello(m);
        if (m.method === 'chat.send') r.reply(m, { seq: 1 });
        if (m.method === 'controller.job.ended' && !r.holdTerminal) r.reply(m, { thread: r.thread ?? 'fixture-thread', message_id: m.params.job_id });
      });
    });
  });
  t.after(async () => { for (const ws of wss.clients) ws.terminate(); await new Promise(resolve => wss.close(resolve)); });
  return r;
}
export const example = op => JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/event.${op}.json`, import.meta.url))).message;
export function event(e, op, mutate = () => {}) {
  const m = op === 'body.gone' ? { jsonrpc: '2.0', method: op, params: { data: { reason: 'removed' } } } : example(op);
  Object.assign(m.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
  mutate(m.params); e.latest.send(JSON.stringify(m));
  return m;
}
export async function setup(t, options = {}) {
  const e = await endpoint(t, { hold: true, ...options.endpoint });
  e.hold = false;
  e.respond = (ws, m) => {
    assert.equal(validateMessage('to_adapter', m).ok, true);
    const result = m.method === 'mc.query'
      ? { status: 'done', code: 'queried', note: '', evidence: { what: m.params.args.what, inventory: [] } }
      : m.method === 'mc.goto'
        ? { status: 'done', code: 'arrived', note: '', evidence: { pos: { x: 1, y: 78, z: 2 } } }
      : m.method === 'mc.reply'
        ? { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } }
        : { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
  };
  const r = await relay(t, options);
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0, ...options.connector });
  const b = new Aide2Bridge({ connector: c, platformURL: r.platformURL, workspaceId: 'fixture', token: 'relay-fixture', chatOwner:'p_19c2b04d', reconnectMs: 20, timeoutMs: 1000, ...options.bridge });
  t.after(() => b.stop()); b.start();
  await until(() => c.routes.size === 1 && (options.holdHello || b.ready));
  if (!options.holdHello) await until(() => r.messages.filter(m => m.method === 'hello').at(-1)?.params.actuators.length > 0 && b.ready);
  return { e, r, c, b };
}
